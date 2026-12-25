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


@recorded("forecast_hours")
def test_forecast_hours(inputs, answer):
    moment = datetime.fromisoformat(inputs[0])
    hours = ForecastHours.for_moment(moment)
    assert [utc_timestamp(when) for when in (moment, hours.sustained_wind_hour, hours.hourly_totals_hour)] == answer


@recorded("city_match")
def test_city_match(inputs, answer):
    assert name_starts_with(*inputs) is answer


@recorded("recommendation")
def test_recommendation(inputs, answer):
    candidates = []
    for route_letter, levels, metres, duration_s in inputs:
        hazards = (None if level is None else HazardLevel(level) for level in levels)
        candidates.append(RouteCandidate(route_letter, measure_exposure(zip(hazards, metres)), duration_s))
    recommendation = recommend_route(candidates)
    exposures = [list(astuple(candidate.exposure)) for candidate in candidates]
    assert [list(recommendation.route_letters_by_rank), list(recommendation.cautions), exposures] == answer


@recorded("checkpoints")
def test_checkpoints(inputs, answer):
    points, marks, departs_at, spacing_miles = inputs
    path = TimedPath(as_points(points), [TimingMark(*mark) for mark in marks])
    placed = place_checkpoints(path, datetime.fromisoformat(departs_at), spacing_miles)
    assert [[c.along_m, *c.position, c.arrives_at.isoformat(), c.covered_m] for c in placed] == answer


@recorded("line")
def test_line(inputs, answer):
    points, spacing_m, max_error_m = inputs
    line = Polyline(as_points(points))
    assert as_json([line.road_length_m, line.sampled_every(spacing_m), simplified(line.points, max_error_m)]) == answer


@recorded("route_comparison")
def test_route_comparison(inputs, answer):
    first, second = (Polyline(as_points(points)) for points in inputs[0])
    is_distinct = RouteFootprint(second).is_distinct_from([RouteFootprint(first)])
    areas = [[*area.center, area.reach_m] for area in detour_areas(first, [first, second])]
    assert [is_distinct, longest_backtrack_m(first), areas] == answer


@recorded("heatmap_grid")
def test_heatmap_grid(inputs, answer):
    routes, max_cells = inputs
    grid = finest_affordable_grid([Polyline(as_points(points)) for points in routes], max_cells)
    cells = [[cell.west, cell.south, cell.east, cell.north, *cell.forecast_point] for cell in grid.grid_cells]
    assert [grid.cell_size_deg, grid.band_width_miles, cells] == answer
