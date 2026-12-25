"""Routes that drive back over their own road (README 13)."""

import math

import pytest

from weather_routing.geography.coordinates import METERS_PER_DEGREE_LATITUDE
from weather_routing.geography.polyline import Polyline
from weather_routing.routing.backtracking import backtracks, longest_backtrack_m

from .road_shapes import EAST_600, MIDDLE, ORIGIN, chain, km_east, km_north, line

JUNCTION_SHIFTS_M = (0, 30, 60, 90)  # move the junction so the 100 m samples fall differently


def goes_back(points) -> bool:
    return backtracks(Polyline(points))


def winding_xy(road_length_m, reach_m, turn_deg, straight_m, step_m=10.0):
    """A road heading north from (0, 0): straights and alternating circular bends, in metres (x east)."""
    x, y, heading, sign = 0.0, 0.0, math.pi / 2, 1
    points = [(x, y)]

    def advance(turn_per_m):
        nonlocal x, y, heading
        heading += turn_per_m * step_m
        x, y = x + step_m * math.cos(heading), y + step_m * math.sin(heading)
        points.append((x, y))

    while (len(points) - 1) * step_m < road_length_m:
        for _ in range(round(straight_m / step_m)):
            advance(0.0)
        for _ in range(round(reach_m * math.radians(turn_deg) / step_m)):
            advance(sign / reach_m)
        sign = -sign
    return points[: round(road_length_m / step_m) + 1]


def switchbacks_xy(legs, leg_m, gap_m):
    """A dead-end road climbing north by hairpins: legs alternate east and west, gap_m apart."""
    points = [(0.0, 0.0)]
    for i in range(legs):
        x_end = leg_m if i % 2 == 0 else 0.0
        y = i * gap_m
        points += [(points[-1][0] + (x_end - points[-1][0]) * k / 50, y) for k in range(1, 51)]
        points += [(x_end, y + gap_m * k / 5) for k in range(1, 6)]
    return points


def offset_xy(points, d):
    """The road shifted d metres to its right (the other carriageway)."""
    out = []
    for i, (x, y) in enumerate(points):
        (ax, ay), (bx, by) = points[max(i - 1, 0)], points[min(i + 1, len(points) - 1)]
        n = math.hypot(bx - ax, by - ay) or 1.0
        out.append((x + (by - ay) / n * d, y - (bx - ax) / n * d))
    return out


def out_and_back(road_xy, carriageway_gap_m=0.0, shift_m=0):
    """Approach from the west, drive the road out, drive it back, and leave to the east."""
    approach = [(-20_000.0 - shift_m + 100.0 * i, 0.0) for i in range(201)] + [(0.0, 0.0)]
    back = list(reversed(offset_xy(road_xy, carriageway_gap_m) if carriageway_gap_m else road_xy))
    leave = [(100.0 * i, 0.0) for i in range(1, 201)]
    kx = METERS_PER_DEGREE_LATITUDE * math.cos(math.radians(ORIGIN[0]))
    return [
        (ORIGIN[0] + y / METERS_PER_DEGREE_LATITUDE, ORIGIN[1] + x / kx) for x, y in approach + road_xy + back + leave
    ]


@pytest.mark.parametrize(("spur_km", "flagged"), [(4.0, False), (4.5, False), (5.5, True), (6.0, True), (20.0, True)])
def test_driving_back_over_about_5_km_of_the_same_road_is_backtracking(spur_km, flagged):
    road = [(0.0, 100.0 * i) for i in range(round(spur_km * 10) + 1)]
    for shift in JUNCTION_SHIFTS_M:
        assert goes_back(out_and_back(road, shift_m=shift)) is flagged


def test_backtracking_on_the_other_carriageway_of_a_divided_highway_counts():
    road = [(0.0, 100.0 * i) for i in range(61)]
    for shift in JUNCTION_SHIFTS_M:
        assert goes_back(out_and_back(road, carriageway_gap_m=60.0, shift_m=shift))


@pytest.mark.parametrize(
    ("reach_m", "turn_deg", "straight_m", "carriageway_gap_m"),
    [(80, 90, 150, 0.0), (300, 60, 300, 0.0), (600, 45, 500, 100.0), (1000, 30, 1000, 60.0)],
)
def test_backtracking_on_winding_roads_is_found(reach_m, turn_deg, straight_m, carriageway_gap_m):
    road = winding_xy(8_000, reach_m, turn_deg, straight_m)
    for shift in JUNCTION_SHIFTS_M:
        assert goes_back(out_and_back(road, carriageway_gap_m, shift))


def test_driving_up_and_back_down_a_dead_end_switchback_road_is_backtracking():
    road = switchbacks_xy(legs=10, leg_m=500, gap_m=100)  # about 6 km of road
    for shift in JUNCTION_SHIFTS_M:
        assert goes_back(out_and_back(road, shift_m=shift))


def test_switchbacks_loops_and_a_road_on_the_other_river_bank_are_not_backtracking():
    assert not goes_back(line(ORIGIN, EAST_600))
    # 20 switchback legs of 1 km, 100 m apart.
    zigzag = [ORIGIN, MIDDLE]
    for i in range(20):
        top = 1.0 if i % 2 == 0 else 0.0
        zigzag += [km_north(km_east(MIDDLE, 0.1 * i), top), km_north(km_east(MIDDLE, 0.1 * (i + 1)), top)]
    assert not goes_back(chain(*zigzag, km_east(MIDDLE, 2.0), EAST_600, step_km=0.02))
    # Up one bank of a 300 m wide river to a bridge 10 km away, and down the other bank.
    river = chain(
        ORIGIN, MIDDLE, km_north(MIDDLE, 10), km_north(km_east(MIDDLE, 0.3), 10), km_east(MIDDLE, 0.3), EAST_600
    )
    assert not goes_back(river)
    # A 270-degree loop ramp at an interchange.
    ramp = [km_north(km_east(MIDDLE, 0.15 * math.sin(t / 20)), 0.15 * (1 - math.cos(t / 20))) for t in range(95)]
    assert not goes_back(chain(ORIGIN, MIDDLE) + ramp + chain(km_east(km_north(MIDDLE, 0.15), -0.15), EAST_600))


def test_driving_straight_back_beside_a_winding_road_counts():
    # The way out zigzags 80 m to either side, 2.4 times as long as the straight way back, so each
    # 100 m driven back moves the match along by about 240 m of the way out.
    metre = 1 / METERS_PER_DEGREE_LATITUDE
    way_out = [((80 if step % 2 else -80) * metre, step * 73 * metre) for step in range(200)]
    way_back = [(0.0, way_out[-1][1]), (0.0, 0.0)]
    assert longest_backtrack_m(Polyline([*way_out, *way_back])) == 24_750.0  # what the original code measures
