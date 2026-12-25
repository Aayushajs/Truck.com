"""Hourly forecasts for one location. The hourly rain and snow amounts are the rates the risk rules
use (inches in one hour = in/hr)."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from weather_routing.geography.coordinates import GeoPoint
from weather_routing.risk.weather_risk import total_rain_in_hr

from .forecast_hours import ForecastHours, unix_time

FORECAST_SNAP_DEG = 0.02  # about 2 km; nearby checkpoints share one forecast

ForecastColumn = Sequence[float | None]  # one value an hour; None where the service has none


@dataclass(frozen=True, slots=True)
class WeatherConditions:
    sustained_wind_mph: float | None
    peak_gust_mph: float | None  # for information only; the risk rules use sustained wind
    rain_rate_in_hr: float | None  # rain plus showers
    snow_rate_in_hr: float | None


UNKNOWN_CONDITIONS = WeatherConditions(
    sustained_wind_mph=None, peak_gust_mph=None, rain_rate_in_hr=None, snow_rate_in_hr=None
)


class HourlyForecast:
    """One location's forecast, keyed by each hour's Unix time in seconds."""

    def __init__(self, conditions_by_hour: dict[int, WeatherConditions]) -> None:
        self._conditions_by_hour = conditions_by_hour

    @classmethod
    def from_columns(
        cls,
        unix_times: Sequence[int],
        sustained_wind_mph: ForecastColumn,
        peak_gust_mph: ForecastColumn,
        rain_in: ForecastColumn,
        showers_in: ForecastColumn,
        snow_in: ForecastColumn,
    ) -> "HourlyForecast":
        return cls(
            {
                int(time): WeatherConditions(wind, gust, total_rain_in_hr(rain, shower_columns), snow)
                for time, wind, gust, rain, shower_columns, snow in zip(
                    unix_times, sustained_wind_mph, peak_gust_mph, rain_in, showers_in, snow_in, strict=True
                )
            }
        )

    def stamped(self, exact_hour: datetime) -> WeatherConditions | None:
        """What the forecast stamps with this exact hour, or None if it does not cover it."""
        return self._conditions_by_hour.get(unix_time(exact_hour))

    def conditions_during(self, hours: ForecastHours) -> WeatherConditions:
        """The weather a truck meets at the moment `hours` describes; what the forecast doesn't cover is None."""
        wind = self._conditions_by_hour.get(hours.wind_unix_time) or UNKNOWN_CONDITIONS
        totals = self._conditions_by_hour.get(hours.totals_unix_time) or UNKNOWN_CONDITIONS
        return WeatherConditions(
            wind.sustained_wind_mph, totals.peak_gust_mph, totals.rain_rate_in_hr, totals.snow_rate_in_hr
        )


def forecast_location(geo_point: GeoPoint) -> GeoPoint:
    """Where the forecast for a point is taken: the nearest point of a 0.02-degree grid. Nearby
    checkpoints then share a forecast and a cache entry."""
    return (_snapped(geo_point[0]), _snapped(geo_point[1]))


def _snapped(degrees: float) -> float:
    return round(round(degrees / FORECAST_SNAP_DEG) * FORECAST_SNAP_DEG, 2) + 0.0  # + 0.0 turns -0.0 into 0.0
