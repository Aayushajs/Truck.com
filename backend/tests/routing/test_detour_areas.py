"""The areas beside the fastest route used to add missing routes (README 14)."""

import pytest

from weather_routing.geography.coordinates import great_circle_distance_m, short_distance_m
from weather_routing.geography.polyline import Polyline
from weather_routing.routing.detour_areas import detour_areas, detour_offset_m

from .road_shapes import EAST_600, MIDDLE, ORIGIN, chain, detour_north, km_east, km_north, line


def areas_beside(fastest, existing):
    return detour_areas(Polyline(fastest), [Polyline(points) for points in existing])


def is_north(area) -> bool:
    return area.center[0] > ORIGIN[0]


def km_along(area) -> float:
    """How far east of ORIGIN the area lies."""
    return short_distance_m(ORIGIN, (ORIGIN[0], area.center[1])) / 1000


@pytest.mark.parametrize(
    ("route_km", "offset_km"),
    [(20, 6), (100, 25), (120, 25), (500, 75), (1000, 150), (2000, 150)],
)
def test_the_offset_is_15_percent_of_the_route_between_25_and_150_km(route_km, offset_km):
    # Short routes use 30 % of their length instead of the 25 km minimum.
    assert detour_offset_m(route_km * 1000) == pytest.approx(offset_km * 1000)


def test_areas_sit_beside_the_route_on_both_sides():
    main = line(ORIGIN, EAST_600)
    areas = areas_beside(main, [main])
    assert len(areas) == 6  # 3 places along the route x 2 sides
    for north in (True, False):
        along = sorted(km_along(area) for area in areas if is_north(area) is north)
        assert along == pytest.approx([600 * 0.35, 600 * 0.5, 600 * 0.65], rel=0.01)
    for area in areas:
        assert area.reach_m == 30_000  # a third of the offset
        # 15 % of 600 km from the route
        assert short_distance_m(area.center, (ORIGIN[0], area.center[1])) == pytest.approx(90_000, rel=0.01)


def test_areas_are_ordered_by_detour():
    main = line(ORIGIN, EAST_600)
    areas = areas_beside(main, [main])
    via = [great_circle_distance_m(ORIGIN, a.center) + great_circle_distance_m(a.center, EAST_600) for a in areas]
    assert via == sorted(via)
    # On each side, the area beside the middle of the route is the smallest detour. (The two
    # sides differ: between two points at the same latitude the shortest path bows north.)
    for north in (True, False):
        nearest = next(area for area in areas if is_north(area) is north)
        assert km_along(nearest) == pytest.approx(300, rel=0.01)


def test_areas_near_any_existing_route_are_dropped():
    # An L-shaped route (east, then north): a point left of its midpoint lands close to its own
    # northbound leg, so it would just reproduce the same route.
    l_shape = line(ORIGIN, MIDDLE) + line(MIDDLE, km_north(MIDDLE, 300))[1:]
    areas = areas_beside(l_shape, [l_shape])
    offset = min(0.15 * Polyline(l_shape).road_length_m, 150_000)
    for area in areas:
        assert min(short_distance_m(area.center, p) for p in l_shape) >= 0.8 * offset
    assert len(areas) < 6


def test_areas_also_avoid_other_existing_routes():
    main = line(ORIGIN, EAST_600)
    areas = areas_beside(main, [main, detour_north(0, 600, 90)])
    assert areas and not any(is_north(area) for area in areas)


def test_clearance_is_measured_precisely_on_short_trips():
    # A 3 km trip: areas sit 0.9 km away. A road passing 100 m from one must rule it out.
    end = km_east(ORIGIN, 3)
    main = chain(ORIGIN, end, step_km=0.05)
    beside = km_north(km_east(ORIGIN, 1.5), 0.8)  # 100 m short of the area north of the middle
    other = chain(ORIGIN, km_north(ORIGIN, 0.8), km_east(km_north(ORIGIN, 0.8), 1.5), beside, km_north(end, 0.8), end)
    areas = areas_beside(main, [main, other])
    assert not any(is_north(area) and km_along(area) == pytest.approx(1.5, rel=0.01) for area in areas)


def test_areas_work_without_existing_routes():
    assert len(areas_beside(line(ORIGIN, EAST_600), [])) == 6


def test_a_route_of_zero_length_has_no_areas():
    assert areas_beside([ORIGIN, ORIGIN], [[ORIGIN, ORIGIN]]) == []
