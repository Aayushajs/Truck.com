"""Rules that must hold for any input, checked on generated ones (Hypothesis, the same cases every run).

`HYPOTHESIS_PROFILE=thorough` runs 5,000 cases per rule instead of 200.
"""

import math
import os
from datetime import UTC, datetime, timedelta, timezone

import pytest
from hypothesis import assume, given, settings
from hypothesis import strategies as st

from weather_routing.geography.coordinates import METERS_IN_MILE, METERS_PER_DEGREE_LATITUDE, short_distance_m
from weather_routing.geography.polyline import Polyline, simplified
from weather_routing.geography.proximity import ProximityIndex
from weather_routing.integrations.open_meteo.forecast_provider import _request_batches
from weather_routing.integrations.open_meteo.rate_limit import rate_limited
from weather_routing.places.city_suggestions import name_starts_with
from weather_routing.planning.heatmap_grid import Lattice
from weather_routing.planning.placed_checkpoints import checkpoint_offsets_m, covered_road_m
from weather_routing.risk.recommendation import RouteCandidate, recommend_route
from weather_routing.risk.route_exposure import measure_exposure
from weather_routing.risk.weather_risk import HazardLevel, rate_weather
from weather_routing.weather.forecast_hours import ForecastHours

settings.register_profile("default", max_examples=200, derandomize=True, deadline=None, database=None)
settings.register_profile("thorough", max_examples=5_000, derandomize=True, deadline=None, database=None)
settings.load_profile(os.environ.get("HYPOTHESIS_PROFILE", "default"))

wind = st.floats(0, 120) | st.sampled_from([24.999, 25.0, 34.6, 35.0, 45.0, 54.999, 55.0])
rain = st.floats(0, 3) | st.sampled_from([0.1, 0.25, 0.5, 1.0, 1.001])
snow = st.floats(0, 6) | st.sampled_from([0.5, 1.0, 2.0, 3.0, 3.001])
load = st.floats(0, 200_000) | st.sampled_from([30_000.0, 30_001.0, 40_000.0, 40_001.0])
levels = st.none() | st.sampled_from(HazardLevel)
lengths_m = st.just(0.0) | st.floats(0.001, 100_000)
points = st.tuples(st.floats(18, 60), st.floats(-125, -65))
moments = st.datetimes(datetime(2026, 1, 1), datetime(2027, 12, 31)).flatmap(
    lambda when: st.integers(-720, 840).map(lambda minutes: when.replace(tzinfo=timezone(timedelta(minutes=minutes))))
)


@st.composite
def roads(draw) -> list[tuple[float, float]]:
    """Up to 40 points, each within about 11 km of the one before."""
    road = [draw(points)]
    for north, east in draw(st.lists(st.tuples(st.floats(-0.1, 0.1), st.floats(-0.1, 0.1)), min_size=1, max_size=40)):
        road.append((road[-1][0] + north, road[-1][1] + east))
    return road


@given(wind, rain, snow, load, st.floats(0, 60), st.floats(0, 2), st.floats(0, 3), st.floats(0, 100_000))
def test_worse_weather_or_a_heavier_load_never_lowers_the_risk(
    wind, rain, snow, load, more_wind, more_rain, more_snow, more_load
):
    before = rate_weather(wind, rain, snow, load).level
    after = rate_weather(wind + more_wind, rain + more_rain, snow + more_snow, load + more_load).level
    assert before is not None and after is not None and after >= before


@given(wind, rain, snow, load, st.tuples(st.booleans(), st.booleans(), st.booleans()))
def test_a_missing_value_never_shows_as_a_lower_risk(wind, rain, snow, load, hidden):
    full = rate_weather(wind, rain, snow, load).level
    seen_wind, seen_rain, seen_snow = (None if hide else value for value, hide in zip((wind, rain, snow), hidden))
    assert rate_weather(seen_wind, seen_rain, seen_snow, load).level in (full, None)


@given(st.floats(0, 6_000_000), st.sampled_from([10, 25, 50]))
def test_checkpoints_cover_the_whole_route_without_gaps(road_length_m, checkpoint_spacing_miles):
    distances = checkpoint_offsets_m(road_length_m, checkpoint_spacing_miles)
    assert distances[0] == 0 and distances[-1] == road_length_m
    gaps = [b - a for a, b in zip(distances, distances[1:])]
    assert all(0 < gap <= (checkpoint_spacing_miles + 0.06) * METERS_IN_MILE for gap in gaps)
    assert math.isclose(sum(covered_road_m(distances)), road_length_m, rel_tol=1e-9, abs_tol=1e-6)


@given(st.lists(st.tuples(levels, lengths_m), min_size=1, max_size=30))
def test_an_average_risk_lies_between_the_levels_it_averages(stretches):
    exposure = measure_exposure(stretches)
    driven = [level for level, length in stretches if level is not None and length > 0]
    if exposure.mean_risk is None:
        assert sum(length for level, length in stretches if level is not None) == 0
    else:
        assert min(driven) - 0.005 <= exposure.mean_risk <= max(driven) + 0.005


@given(
    st.permutations("ABC"),
    st.lists(st.lists(st.tuples(levels, lengths_m), min_size=1, max_size=5), min_size=3, max_size=3),
)
def test_the_recommendation_does_not_depend_on_the_order_of_the_routes(order, routes):
    candidates = [
        RouteCandidate(route_letter, measure_exposure(route), 3_600.0) for route_letter, route in zip("ABC", routes)
    ]
    shuffled = [candidates["ABC".index(route_letter)] for route_letter in order]
    assert recommend_route(candidates) == recommend_route(shuffled)


@given(moments)
def test_a_moment_is_rated_on_the_hours_around_it(moment):
    hours = ForecastHours.for_moment(moment)
    assert abs(hours.sustained_wind_hour - moment) <= timedelta(minutes=30)
    assert timedelta(0) < hours.hourly_totals_hour - moment <= timedelta(hours=1)
    assert all(
        hour.tzinfo is UTC and hour.minute == hour.second == 0
        for hour in (hours.sustained_wind_hour, hours.hourly_totals_hour)
    )


@given(roads(), st.floats(200, 5_000))
def test_samples_run_from_end_to_end_and_never_farther_apart_than_asked(road, spacing_m):
    line = Polyline(road)
    samples = line.sampled_every(spacing_m)
    assert samples[0] == road[0]
    assert short_distance_m(samples[-1], road[-1]) < 0.01
    assert all(short_distance_m(a, b) <= spacing_m * 1.01 for a, b in zip(samples, samples[1:]))


@given(roads(), st.floats(1, 3_000))
def test_a_simplified_line_keeps_its_ends_and_stays_within_the_tolerance(road, tolerance_m):
    kept = simplified(road, tolerance_m)
    assert kept[0] == road[0] and kept[-1] == road[-1]
    scale = METERS_PER_DEGREE_LATITUDE * max(math.cos(math.radians(p[0])) for p in road)
    xy = [(p[1] * scale, p[0] * METERS_PER_DEGREE_LATITUDE) for p in kept]
    for lat, lon in road:
        x, y = lon * scale, lat * METERS_PER_DEGREE_LATITUDE
        assert min(distance_to_segment(x, y, a, b) for a, b in zip(xy, xy[1:])) <= tolerance_m + 1e-3


def distance_to_segment(x: float, y: float, a: tuple[float, float], b: tuple[float, float]) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    length_sq = dx * dx + dy * dy
    along = 0.0 if length_sq == 0 else max(0.0, min(1.0, ((x - a[0]) * dx + (y - a[1]) * dy) / length_sq))
    return math.hypot(x - a[0] - along * dx, y - a[1] - along * dy)


@given(points, st.lists(st.tuples(st.floats(-0.03, 0.03), st.floats(-0.06, 0.06)), max_size=30), st.floats(100, 3_000))
def test_the_proximity_index_finds_what_comparing_every_point_finds(center, offsets, reach_m):
    others = [(center[0] + north, center[1] + east) for north, east in offsets]
    index = ProximityIndex(reach_m)
    for number, point in enumerate(others):
        index.insert(point, number)
    distances = [short_distance_m(center, point) for point in others]
    assume(all(abs(distance - reach_m) > 1e-6 for distance in distances))
    near = [(distance, number) for number, distance in enumerate(distances) if distance <= reach_m]
    assert index.has_point_near(center) is bool(near)
    assert index.nearest_number(center) == (min(near)[1] if near else None)


@given(roads(), st.sampled_from([0.25, 0.5, 1.0, 2.0]), st.sampled_from([0.0, 48_280.32]))
def test_every_sample_of_a_route_lies_in_a_kept_cell(road, cell_size_deg, band_width_m):
    samples = Polyline(road).sampled_every(3_218.688)
    grid_cells = Lattice(cell_size_deg).cells_along([samples], band_width_m)
    assert grid_cells is not None
    assert all((math.floor(lat / cell_size_deg), math.floor(lon / cell_size_deg)) in grid_cells for lat, lon in samples)


CITY_NAMES = [
    "Saint Louis, MO",
    "Denver City, TX",
    "Montréal, QC, Canada",
    "O'Fallon, MO",
    "Fort Worth, TX",
    "Washington, DC",
]


@given(st.sampled_from(CITY_NAMES).flatmap(lambda name: st.tuples(st.just(name), st.integers(1, len(name)))))
def test_every_beginning_of_a_name_finds_it(typed_so_far):
    name, length = typed_so_far
    assert name_starts_with(name, name[:length])
    assert name_starts_with(name, name[:length].upper())


@given(st.sampled_from(CITY_NAMES), st.text(max_size=40))
def test_any_typed_text_is_matched_without_failing(name, typed_text):
    assert name_starts_with(name, typed_text) in (True, False)


@pytest.mark.parametrize("reason", ["Minutely", "Hourly", "Daily", "Too many concurrent requests", ""])
@given(moment=moments)
def test_a_rate_limit_always_says_when_to_try_again(reason, moment):
    limit = rate_limited(reason, moment)
    assert 2 < limit.wait_s <= 86_402
    assert not limit.resets_soon or limit.wait_s <= 17


@given(st.integers(0, 5_000))
def test_batches_hold_every_location_once_and_start_with_the_smallest(count):
    forecast_spots = [(float(n), 0.0) for n in range(count)]
    batches = _request_batches(forecast_spots)
    assert [location for batch in batches for location in batch] == forecast_spots
    assert all(0 < len(batch) <= 1_000 for batch in batches)
    assert [len(batch) for batch in batches] == sorted(len(batch) for batch in batches)
