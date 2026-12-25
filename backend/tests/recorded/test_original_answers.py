"""5,000 generated inputs, each a test of its own, with the answers the original backend gave them.

verification/record_original_answers.py recorded the answers by asking the original code only. They are
compared exactly, floating point included: this is what "the same behaviour" means here.
"""

import json
from dataclasses import astuple
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

from weather_routing.geography.polyline import Polyline, simplified
from weather_routing.places.city_suggestions import name_starts_with
from weather_routing.planning.heatmap_grid import finest_affordable_grid
from weather_routing.planning.placed_checkpoints import place_checkpoints
from weather_routing.risk.recommendation import RouteCandidate, recommend_route
from weather_routing.risk.route_exposure import measure_exposure
from weather_routing.risk.weather_risk import HazardLevel, rate_weather, total_rain_in_hr
from weather_routing.routing.backtracking import longest_backtrack_m
from weather_routing.routing.detour_areas import detour_areas
from weather_routing.routing.route_overlap import RouteFootprint
from weather_routing.routing.truck_route import TimedPath, TimingMark
from weather_routing.weather.forecast_hours import ForecastHours
from weather_routing.web.trip_plan_json import utc_timestamp

ANSWERS = Path(__file__).parent / "answers"


def recorded(name: str) -> pytest.MarkDecorator:
    cases = json.loads((ANSWERS / f"{name}.json").read_text(encoding="utf-8"))
    return pytest.mark.parametrize(("inputs", "answer"), cases, ids=range(len(cases)))


def as_points(pairs: list[list[float]]) -> list[tuple[float, float]]:
    return [(latitude, longitude) for latitude, longitude in pairs]


def as_json(value: Any) -> Any:
    """Tuples as lists and levels as numbers, as in the recorded answers."""
    return json.loads(json.dumps(value))


@recorded("weather_risk")
def test_weather_risk(inputs, answer):
    risk = rate_weather(*inputs)
    assert [risk.wind, risk.rain, risk.snow, risk.raised_by_load, risk.level] == answer


@recorded("rain_total")
def test_rain_total(inputs, answer):
    assert total_rain_in_hr(*inputs) == answer


