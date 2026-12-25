"""Finding three distinct routes: TomTom's own, then via points within the time budget."""

import pytest

from tests.fakes import (
    DALLAS,
    DENVER,
    DEPARTURE,
    FakeClock,
    StubRoutes,
    km_north,
    place,
    road,
    three_roads,
    truck_route,
)
from weather_routing.failures import ProviderError, ProviderTimeout
from weather_routing.geography.coordinates import great_circle_distance_m
from weather_routing.routing.detour_areas import detour_areas
from weather_routing.routing.distinct_routes import ALTERNATIVES_TIMEOUT_S, DistinctRoutes, DistinctRouteSearch

DIRECT, NORTH, SOUTH = (truck_route(points) for points in three_roads())
ORIGIN, DESTINATION = place("Dallas, TX", DALLAS), place("Denver, CO", DENVER)


def search(
    stub: StubRoutes, clock: FakeClock | None = None, trip_origin=ORIGIN, trip_destination=DESTINATION
) -> DistinctRoutes:
    clock = clock if clock is not None else FakeClock()
    return DistinctRouteSearch(
        stub, trip_origin, trip_destination, DEPARTURE, started_at=clock(), read_clock=clock
    ).run()


def test_three_distinct_truck_routes_need_no_detours():
    stub = StubRoutes([DIRECT, NORTH, SOUTH])
    result = search(stub)
    assert [(o.route_letter, o.found_by) for o in result.options] == [("A", "tomtom"), ("B", "tomtom"), ("C", "tomtom")]
    assert [query.alternatives_wanted for query, _ in stub.calls] == [2]  # one request
    assert result.cautions == []


def test_a_missing_route_is_added_through_a_detour_area():
    stub = StubRoutes([DIRECT, DIRECT, NORTH], detour=lambda _: SOUTH)
    result = search(stub)
    assert [(o.route_letter, o.found_by) for o in result.options] == [
        ("A", "tomtom"),
        ("B", "tomtom"),
        ("C", "via_point"),
    ]
    assert result.options[2].route is SOUTH
    query, _ = stub.detour_calls[0]
    assert query.alternatives_wanted == 0
    assert query.avoid_border_crossings  # both ends are in the US
    assert result.cautions == []


