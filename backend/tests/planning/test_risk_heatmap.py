"""Heatmap grid around the routes, its weather-location budget, and the 49 hourly frames."""

import math
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from weather_routing.geography.coordinates import METERS_IN_MILE, METERS_PER_DEGREE_LATITUDE, short_distance_m
from weather_routing.geography.polyline import Polyline
from weather_routing.planning.heatmap_grid import (
    FORECAST_LOCATION_TARGET,
    GRID_OPTIONS,
    GRID_SAMPLE_SPACING_M,
    MIN_CELL_BUDGET,
    Lattice,
    cell_budget,
    finest_affordable_grid,
)
from weather_routing.planning.placed_checkpoints import checkpoint_offsets_m
from weather_routing.planning.risk_heatmap import rate_cells, slider_hours
from weather_routing.risk.weather_risk import rate_weather
from weather_routing.weather.forecast_hours import ForecastHours
from weather_routing.weather.hourly_forecast import HourlyForecast, forecast_location

MI = METERS_IN_MILE
UNFORECAST = HourlyForecast({})


def east_west_route(miles_long: float, lat: float = 36.0, wiggle_mi: float = 0.0) -> list[tuple[float, float]]:
    deg = miles_long * MI / (METERS_PER_DEGREE_LATITUDE * math.cos(math.radians(lat)))
    wiggle_deg = wiggle_mi * MI / METERS_PER_DEGREE_LATITUDE
    return [(lat + wiggle_deg * math.sin(i / 20), -100.0 + deg * i / 400) for i in range(401)]


def samples(line):
    return Polyline(line).sampled_every(GRID_SAMPLE_SPACING_M)


def center(cell):
    return ((cell.south + cell.north) / 2, (cell.west + cell.east) / 2)


def test_budget_keeps_a_default_plan_near_300_weather_locations():
    assert FORECAST_LOCATION_TARGET == 300
    assert cell_budget(110) == 190
    assert cell_budget(299) == MIN_CELL_BUDGET  # the heatmap may always use this many
    assert cell_budget(1000) == MIN_CELL_BUDGET


