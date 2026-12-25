"""What planning needs from a weather service."""

from collections.abc import Iterable
from datetime import datetime
from typing import Protocol

from weather_routing.geography.coordinates import GeoPoint

from .hourly_forecast import HourlyForecast


class ForecastProvider(Protocol):
    def last_forecast_hour(self, current_time: datetime) -> datetime:
        """The last hour the service forecasts, as of `current_time` (UTC)."""
        ...

    def hourly_forecasts(
        self, forecast_spots: Iterable[GeoPoint], first_hour: datetime, last_hour: datetime
    ) -> dict[GeoPoint, HourlyForecast]:
        """A forecast per location. Hours the service doesn't cover are missing from it ("No data")."""
        ...
