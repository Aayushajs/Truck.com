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


