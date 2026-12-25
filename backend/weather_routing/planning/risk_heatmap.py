"""The heatmap: every grid cell's risk level at each of the slider's 49 hours (0 to 48 hours after
departure), rated with the same rules, load and forecast hours as the checkpoints. A square and a dot
at the same moment so read the same forecast."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from weather_routing.risk.weather_risk import HazardLevel, rate_weather
from weather_routing.weather.forecast_hours import ForecastHours, closest_hour
from weather_routing.weather.hourly_forecast import HourlyForecast

from .heatmap_grid import HeatmapGrid

SLIDER_POSITIONS = 49  # 0..48 hours after departure


@dataclass(frozen=True, slots=True)
class Heatmap:
    grid: HeatmapGrid
    hours: list[datetime]  # the forecast hour shown at each slider position
    levels: list[list[HazardLevel | None]]  # [hour][cell]; None means "No data"


def slider_hours(departs_at: datetime) -> list[datetime]:
    """For each slider position, the forecast hour (UTC) nearest to that many hours after departure."""
    first_shown = closest_hour(departs_at)
    return [first_shown + timedelta(hours=hours_later) for hours_later in range(SLIDER_POSITIONS)]


def rate_cells(
    cell_forecasts: Sequence[HourlyForecast], hours: Sequence[datetime], load_weight_lb: float
) -> list[list[HazardLevel | None]]:
    """The risk level of every cell at every hour, indexed [hour][cell]."""
    hazards_by_hour = []
    for shown_hour in hours:
        forecast_hours = ForecastHours.for_moment(shown_hour)
        conditions = [forecast.conditions_during(forecast_hours) for forecast in cell_forecasts]
        hazards_by_hour.append(
            [
                rate_weather(met.sustained_wind_mph, met.rain_rate_in_hr, met.snow_rate_in_hr, load_weight_lb).level
                for met in conditions
            ]
        )
    return hazards_by_hour
