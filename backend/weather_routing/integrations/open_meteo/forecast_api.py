"""One request to Open-Meteo's forecast API, for many locations at once."""

import logging
from collections.abc import Callable, Iterable, Sequence
from datetime import UTC, date, datetime, timedelta

import requests

from weather_routing.failures import ProviderError
from weather_routing.geography.coordinates import GeoPoint

from .rate_limit import rate_limited

log = logging.getLogger(__name__)

FORECAST_ENDPOINT = "https://api.open-meteo.com/v1/forecast"
UNIT_BY_VARIABLE = {
    "wind_speed_10m": "mp/h",
    "wind_gusts_10m": "mp/h",
    "rain": "inch",
    "showers": "inch",
    "snowfall": "inch",
}
FORECAST_TIMEOUT_S = 10.0
RESPONSE_FORMAT = dict(  # "inch" covers snowfall too
    wind_speed_unit="mph", precipitation_unit="inch", timezone="GMT", timeformat="unixtime"
)
SECONDS_PER_DAY = 86_400
EPOCH = date(1970, 1, 1)

# One UTC day of one location's forecast: times, wind, gusts, rain, showers, snowfall.
ForecastDayColumns = tuple[tuple, tuple, tuple, tuple, tuple, tuple]
NO_FORECAST: ForecastDayColumns = ((), (), (), (), (), ())


class OpenMeteoForecastApi:
    def __init__(
        self, session: requests.Session | None = None, current_time: Callable[[], datetime] = lambda: datetime.now(UTC)
    ) -> None:
        self._http_session = session or requests.Session()
        self._read_time = current_time

    def fetch(
        self, forecast_spots: Sequence[GeoPoint], utc_days: Sequence[date]
    ) -> dict[GeoPoint, dict[date, ForecastDayColumns]]:
        """Every requested day of every location; a day the answer leaves out is empty ("No data")."""
        reply = self._post(_query_form(forecast_spots, utc_days))
        try:
            payload = reply.json()
            answers = payload if isinstance(payload, list) else [payload]  # one location is answered without a list
            if len(answers) != len(forecast_spots):
                raise ValueError(f"{len(answers)} results for {len(forecast_spots)} places")
            answered = [_forecast_by_day(answer) for answer in answers]
        except (AttributeError, KeyError, TypeError, ValueError) as failure:
            log.error("Unusable Open-Meteo response: %s", failure)
            raise ProviderError("The weather service returned an unusable forecast.") from failure
        return {
            forecast_spot: {utc_day: columns_by_day.get(utc_day, NO_FORECAST) for utc_day in utc_days}
            for forecast_spot, columns_by_day in zip(forecast_spots, answered)
        }

    def _post(self, query_form: dict[str, str]) -> requests.Response:
        try:
            reply = self._http_session.post(FORECAST_ENDPOINT, data=query_form, timeout=FORECAST_TIMEOUT_S)
        except requests.Timeout as failure:
            raise ProviderError("The weather service did not answer in time. Please try again.") from failure
        except requests.RequestException as failure:
            raise ProviderError("The weather service could not be reached. Please try again.") from failure
        if reply.status_code == 429:
            stated_reason = _refusal_reason(reply)
            log.warning("Open-Meteo rate limit: %s", stated_reason)
            raise rate_limited(stated_reason, self._read_time())
        if reply.status_code != 200:
            log.warning("Open-Meteo failed: HTTP %s %s", reply.status_code, reply.text[:300])
            raise ProviderError(f"The weather service failed (HTTP {reply.status_code}). Please try again.")
        return reply


def _query_form(forecast_spots: Sequence[GeoPoint], utc_days: Sequence[date]) -> dict[str, str]:
    latitudes, longitudes = zip(*forecast_spots)
    return dict(
        latitude=_comma_separated(latitudes),
        longitude=_comma_separated(longitudes),
        hourly=",".join(UNIT_BY_VARIABLE),
        **RESPONSE_FORMAT,
        start_date=utc_days[0].isoformat(),
        end_date=utc_days[-1].isoformat(),
    )


def _comma_separated(degrees: Iterable[float]) -> str:
    return ",".join(f"{value:.2f}" for value in degrees)


def _refusal_reason(reply: requests.Response) -> str:
    try:
        return str(reply.json().get("reason", ""))
    except (ValueError, AttributeError):  # not JSON, or not an object
        return ""


def _forecast_by_day(answer: object) -> dict[date, ForecastDayColumns]:
    """One location's answer, split into UTC days."""
    if not isinstance(answer, dict):
        raise ValueError("expected an object per place")
    _check_units(answer.get("hourly_units"))
    hourly_columns = answer["hourly"]
    rows_by_day: dict[int, list[tuple]] = {}
    for hour_row in zip(
        hourly_columns["time"],
        *(hourly_columns[weather_variable] for weather_variable in UNIT_BY_VARIABLE),
        strict=True,
    ):
        rows_by_day.setdefault(hour_row[0] // SECONDS_PER_DAY, []).append(hour_row)
    forecast: dict[date, ForecastDayColumns] = {}
    for utc_day, day_rows in rows_by_day.items():
        time_column, wind_column, gust_column, rain_column, shower_column, snow_column = zip(*day_rows)
        forecast[EPOCH + timedelta(days=utc_day)] = (
            time_column,
            wind_column,
            gust_column,
            rain_column,
            shower_column,
            snow_column,
        )
    return forecast


def _check_units(stated_units: object) -> None:
    if not isinstance(stated_units, dict):
        raise ValueError("the units are missing")
    for weather_variable, expected_unit in UNIT_BY_VARIABLE.items():
        if stated_units.get(weather_variable) != expected_unit:
            raise ValueError(
                f"{weather_variable} in {stated_units.get(weather_variable)!r}, expected {expected_unit!r}"
            )
