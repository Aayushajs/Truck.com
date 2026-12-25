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


def test_border_crossings_are_allowed_when_the_trip_crosses_a_border():
    stub = StubRoutes([DIRECT, NORTH], detour=lambda _: SOUTH)
    search(stub, trip_destination=place("Monterrey, NL", DENVER, country="MX"))
    assert not stub.detour_calls[0][0].avoid_border_crossings


def test_detours_that_copy_an_existing_route_are_not_used():
    stub = StubRoutes([DIRECT, NORTH], detour=lambda _: NORTH)
    result = search(stub)
    assert len(result.options) == 2
    assert result.cautions == ["Only 2 distinct routes could be found."]
    areas = detour_areas(DIRECT.line, [DIRECT.line, NORTH.line])
    assert 0 < len(stub.detour_calls) == len(areas)  # every detour area was tried


def test_failed_detour_requests_only_drop_that_detour():
    answers = iter([ProviderError("no route"), AttributeError("unexpected"), SOUTH])

    def detour(_):
        answer = next(answers, SOUTH)
        if isinstance(answer, Exception):
            raise answer
        return answer

    result = search(StubRoutes([DIRECT, NORTH], detour=detour))
    assert [o.route_letter for o in result.options] == ["A", "B", "C"]


def test_detours_that_double_back_are_not_used():
    middle = ((DALLAS[0] + DENVER[0]) / 2 - 0.9, (DALLAS[1] + DENVER[1]) / 2 + 0.9)
    with_detour = truck_route(road(DALLAS, middle, km_north(middle, 20), middle, DENVER))
    result = search(StubRoutes([DIRECT, NORTH], detour=lambda _: with_detour))
    assert len(result.options) == 2


def test_a_slow_detour_is_used_only_when_nothing_quicker_is_found():
    slow_south = truck_route(SOUTH.line.points, speed_mps=10.0)  # more than 1.5 times the fastest route's time
    result = search(StubRoutes([DIRECT, NORTH], detour=lambda _: slow_south))
    assert [o.route_letter for o in result.options] == ["A", "B", "C"]
    ratio = slow_south.duration_s / DIRECT.duration_s
    assert result.cautions == [
        f"Route C takes {ratio:.1f} times as long as the fastest route; no quicker distinct route was found."
    ]


def test_the_detour_search_stops_at_the_time_limit():
    clock = FakeClock()
    stub = StubRoutes([DIRECT, NORTH], detour=lambda _: NORTH, clock=clock, seconds_per_call=5.0)
    result = search(stub, clock)
    # TomTom answered after 5 s, so the search may run until 12 s later. Its first round only found a
    # copy, and the 2 s left are too few for another.
    assert len(result.options) == 2
    assert [time_limit_s for _, time_limit_s in stub.detour_calls] == [11.0, 11.0]
    assert result.cautions == ["Only 2 distinct routes could be found within the time limit."]


