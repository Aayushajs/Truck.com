"""Distances, lines and the proximity index."""

import math

import pytest

from weather_routing.geography.coordinates import METERS_PER_DEGREE_LATITUDE, great_circle_distance_m, short_distance_m
from weather_routing.geography.polyline import Polyline, distances_along_m, position_along, simplified
from weather_routing.geography.proximity import ProximityIndex


def sampled(points, spacing_m):
    return Polyline(points).sampled_every(spacing_m)


def test_one_degree_of_latitude_is_about_111_km():
    assert great_circle_distance_m((0.0, 0.0), (1.0, 0.0)) == pytest.approx(111_195, rel=1e-4)
    assert METERS_PER_DEGREE_LATITUDE == pytest.approx(111_195, rel=1e-4)


def test_one_degree_of_longitude_shrinks_with_latitude():
    assert great_circle_distance_m((60.0, 0.0), (60.0, 1.0)) == pytest.approx(111_195 * 0.5, rel=1e-3)


def test_short_distance_matches_haversine_over_short_distances():
    a = (45.0, -100.0)
    for b in [(45.05, -100.0), (45.0, -100.1), (44.97, -99.93)]:
        assert short_distance_m(a, b) == pytest.approx(great_circle_distance_m(a, b), rel=1e-3)


def test_cumulative_distances_start_at_zero_and_add_up():
    points = [(0.0, 0.0), (0.0, 1.0), (0.0, 3.0)]
    cumulative = distances_along_m(points)
    assert cumulative[0] == 0.0
    assert cumulative[1] == pytest.approx(great_circle_distance_m(points[0], points[1]))
    assert cumulative[2] == pytest.approx(3 * cumulative[1], rel=1e-9)


def test_interpolate_returns_the_point_at_a_distance_and_clamps_to_the_ends():
    points = [(0.0, 0.0), (0.0, 2.0)]
    cumulative = distances_along_m(points)
    lat, lon = position_along(points, cumulative, cumulative[-1] / 2)
    assert lat == pytest.approx(0.0)
    assert lon == pytest.approx(1.0)
    assert position_along(points, cumulative, -5.0) == points[0]
    assert position_along(points, cumulative, cumulative[-1] + 5.0) == points[-1]


def test_interpolate_handles_repeated_points():
    points = [(0.0, 0.0), (0.0, 1.0), (0.0, 1.0), (0.0, 2.0)]
    cumulative = distances_along_m(points)
    assert position_along(points, cumulative, cumulative[1]) == pytest.approx((0.0, 1.0))
    assert position_along(points, cumulative, cumulative[-1] * 0.75) == pytest.approx((0.0, 1.5))


def test_sampling_spaces_points_evenly_and_keeps_the_end():
    points = [(0.0, 0.0), (0.0, 0.1)]  # about 11.1 km
    length = great_circle_distance_m(*points)
    samples = sampled(points, 3000.0)
    assert len(samples) == math.floor(length / 3000.0) + 2  # 0, 3, 6, 9 km and the end
    assert samples[0] == points[0]
    assert samples[-1] == points[-1]
    gaps = [great_circle_distance_m(samples[i], samples[i + 1]) for i in range(len(samples) - 2)]
    assert gaps == pytest.approx([3000.0] * len(gaps), rel=1e-6)


