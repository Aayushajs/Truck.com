"""Whether two routes count as different roads (README 13)."""

import pytest

from weather_routing.geography.polyline import Polyline
from weather_routing.routing.route_overlap import RouteFootprint

from .road_shapes import EAST_600, MIDDLE, ORIGIN, chain, detour_north, km_north, line


def footprint(points) -> RouteFootprint:
    return RouteFootprint(Polyline(points))


def test_a_route_is_not_distinct_from_itself_even_with_sparse_vertices():
    dense = line(ORIGIN, EAST_600, steps=600)
    sparse = [ORIGIN, MIDDLE, EAST_600]
    assert not footprint(dense).is_distinct_from([footprint(sparse)])
    assert not footprint(sparse).is_distinct_from([footprint(dense)])


@pytest.mark.parametrize(("gap_km", "distinct"), [(0.8, False), (1.5, True), (20.0, True)])
def test_a_parallel_road_counts_as_shared_within_1_km(gap_km, distinct):
    main = line(ORIGIN, EAST_600)
    parallel = detour_north(0, 600, gap_km)
    assert footprint(parallel).is_distinct_from([footprint(main)]) is distinct


@pytest.mark.parametrize(("replaced_km", "distinct"), [(30, False), (90, True)])
def test_routes_sharing_90_percent_or_more_are_the_same(replaced_km, distinct):
    # Replacing 30 km of a 600 km route with a road 10 km away leaves about 92 % shared; 90 km, about 82 %.
    main = line(ORIGIN, EAST_600)
    variant = detour_north(250, 250 + replaced_km, 10)
    assert footprint(variant).is_distinct_from([footprint(main)]) is distinct


def test_a_route_that_contains_another_plus_a_detour_is_not_distinct():
    main = line(ORIGIN, EAST_600)
    spur_end = km_north(MIDDLE, 150)
    with_spur = chain(ORIGIN, MIDDLE, spur_end, MIDDLE, EAST_600, step_km=2)
    # Under 90 % of the new route is on the main route, but all of the main route is on the new one.
    assert not footprint(with_spur).is_distinct_from([footprint(main)])


def test_a_candidate_must_be_distinct_from_every_accepted_route():
    main = line(ORIGIN, EAST_600)
    north = detour_north(0, 600, 30)
    assert footprint(list(north)).is_distinct_from([footprint(main)])
    assert not footprint(list(north)).is_distinct_from([footprint(main), footprint(north)])


def test_empty_routes_are_refused():
    with pytest.raises(ValueError):
        footprint([])
