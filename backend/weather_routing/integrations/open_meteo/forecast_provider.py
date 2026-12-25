"""Open-Meteo forecasts, cached per location and UTC day so trips spend as little of the free limits as possible.

Only locations that are not cached are fetched. When a limit is hit the trip fails with a message
saying when to try again, unless the limit resets within 15 seconds: it is then waited out once.
"""

import logging
import threading
import time
from collections.abc import Callable, Iterable, Sequence
from datetime import UTC, date, datetime, timedelta

from django.core.cache import cache

from weather_routing.failures import ProviderBusy
from weather_routing.geography.coordinates import GeoPoint
from weather_routing.weather.hourly_forecast import HourlyForecast

from .forecast_api import ForecastDayColumns, OpenMeteoForecastApi
from .rate_limit import RateLimited

log = logging.getLogger(__name__)

LOCATIONS_PER_REQUEST_LIMIT = 1000
FORECAST_WINDOW_DAYS = 16  # today and the next 15 days (UTC)
FORECAST_LIFETIME_S = 3600
FETCH_TURN_WAIT_S = 10.0  # how long a trip waits for another trip's fetch before giving up


class OpenMeteoForecastProvider:
    """Create one per process and share it: its lock lets one trip fetch at a time. Concurrent trips for
    the same area then share the result instead of each spending the rate limit on it, and Open-Meteo
    serves one request per IP address at a time. Trips whose forecasts are all cached never wait."""

    def __init__(
        self,
        api: OpenMeteoForecastApi | None = None,
        current_time: Callable[[], datetime] = lambda: datetime.now(UTC),
        pause: Callable[[float], object] = time.sleep,
        fetch_turn_wait_s: float = FETCH_TURN_WAIT_S,
    ) -> None:
        self._api = api or OpenMeteoForecastApi()
        self._read_time = current_time
        self._pause = pause
        self._fetch_turn = threading.Lock()
        self._fetch_turn_wait_s = fetch_turn_wait_s

    def last_forecast_hour(self, current_time: datetime) -> datetime:
        """23:00 UTC of the last forecast day."""
        final_day = _last_forecast_day(current_time)
        return datetime(final_day.year, final_day.month, final_day.day, 23, tzinfo=UTC)

    def hourly_forecasts(
        self, forecast_spots: Iterable[GeoPoint], first_hour: datetime, last_hour: datetime
    ) -> dict[GeoPoint, HourlyForecast]:
        forecast_spots = list(dict.fromkeys(forecast_spots))
        utc_days = self._forecast_days(first_hour, last_hour)
        if not utc_days:
            return {forecast_spot: HourlyForecast({}) for forecast_spot in forecast_spots}
        cached = _read_cache(forecast_spots, utc_days)
        uncached = _missing(forecast_spots, utc_days, cached)
        if uncached:
            cached |= self._fetch_in_turn(uncached, utc_days)
        return {
            forecast_spot: _joined([cached[_cache_key(forecast_spot, utc_day)] for utc_day in utc_days])
            for forecast_spot in forecast_spots
        }

    def _forecast_days(self, first_hour: datetime, last_hour: datetime) -> list[date]:
        """UTC days from the first to the last hour, cut to the days Open-Meteo forecasts."""
        current_time = self._read_time()
        yesterday = current_time.astimezone(UTC).date() - timedelta(days=1)
        first_day = max(first_hour.astimezone(UTC).date(), yesterday)
        last_available_day = min(last_hour.astimezone(UTC).date(), _last_forecast_day(current_time))
        return [
            first_day + timedelta(days=day_number) for day_number in range((last_available_day - first_day).days + 1)
        ]

    def _fetch_in_turn(
        self, forecast_spots: Sequence[GeoPoint], utc_days: Sequence[date]
    ) -> dict[str, ForecastDayColumns]:
        """Forecasts for locations that were not cached, fetched one trip at a time. Locations another
        trip fetched while this one waited come from the cache."""
        if not self._fetch_turn.acquire(timeout=self._fetch_turn_wait_s):
            raise ProviderBusy(
                "The weather service is busy with other plans. Please try again in a few seconds.", retry_in_s=5
            )
        try:
            forecasts = _read_cache(forecast_spots, utc_days)
            for location_batch in _request_batches(_missing(forecast_spots, utc_days, forecasts)):
                fetched = {
                    _cache_key(forecast_spot, utc_day): forecast
                    for forecast_spot, columns_by_day in self._fetch_waiting_once(location_batch, utc_days).items()
                    for utc_day, forecast in columns_by_day.items()
                }
                cache.set_many(
                    fetched, timeout=FORECAST_LIFETIME_S
                )  # stored per batch, so a retry only fetches the rest
                forecasts |= fetched
            return forecasts
        finally:
            self._fetch_turn.release()

    def _fetch_waiting_once(
        self, forecast_spots: Sequence[GeoPoint], utc_days: Sequence[date]
    ) -> dict[GeoPoint, dict[date, ForecastDayColumns]]:
        try:
            return self._api.fetch(forecast_spots, utc_days)
        except RateLimited as refusal:
            if not refusal.resets_soon:
                raise
            log.info("Open-Meteo limit resets in %s s; waiting once", refusal.wait_s)
            self._pause(refusal.wait_s)
            return self._api.fetch(forecast_spots, utc_days)


def _last_forecast_day(current_time: datetime) -> date:
    return current_time.astimezone(UTC).date() + timedelta(days=FORECAST_WINDOW_DAYS - 1)


def _request_batches(forecast_spots: Sequence[GeoPoint]) -> list[Sequence[GeoPoint]]:
    """Batches of at most 1,000 locations, the smallest first. Open-Meteo refuses a request only once
    600 locations were used in the current minute, so in a fresh minute 1,001 to 1,599 locations all
    get through when the small batch goes first."""
    batch_size = LOCATIONS_PER_REQUEST_LIMIT
    first_day = len(forecast_spots) % batch_size
    full_batches = [
        forecast_spots[start_index : start_index + batch_size]
        for start_index in range(first_day, len(forecast_spots), batch_size)
    ]
    return [forecast_spots[:first_day], *full_batches] if first_day else full_batches


def _read_cache(forecast_spots: Sequence[GeoPoint], utc_days: Sequence[date]) -> dict[str, ForecastDayColumns]:
    return cache.get_many(
        [_cache_key(forecast_spot, utc_day) for forecast_spot in forecast_spots for utc_day in utc_days]
    )


def _missing(
    forecast_spots: Sequence[GeoPoint], utc_days: Sequence[date], cached: dict[str, ForecastDayColumns]
) -> list[GeoPoint]:
    return [
        forecast_spot
        for forecast_spot in forecast_spots
        if any(_cache_key(forecast_spot, utc_day) not in cached for utc_day in utc_days)
    ]


def _cache_key(forecast_spot: GeoPoint, utc_day: date) -> str:
    return f"open-meteo:{forecast_spot[0]:.2f},{forecast_spot[1]:.2f}:{utc_day.isoformat()}"


def _joined(utc_days: Sequence[ForecastDayColumns]) -> HourlyForecast:
    """The days of one location's forecast as one forecast."""
    times, wind, gusts, rain, shower_columns, snow = (
        [hour_value for utc_day in utc_days for hour_value in utc_day[start_index]] for start_index in range(6)
    )
    return HourlyForecast.from_columns(times, wind, gusts, rain, shower_columns, snow)
