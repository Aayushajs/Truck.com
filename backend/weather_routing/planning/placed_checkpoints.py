"""Checkpoints along a route: where they are, how much road each one stands for, and when the truck
gets there."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import pairwise

from weather_routing.geography.coordinates import METERS_IN_MILE, GeoPoint
from weather_routing.routing.truck_route import TimedPath
from weather_routing.weather.forecast_hours import in_utc

# Miles are shown to 0.1 mi. A destination this close after an interval mark would show the same mile as
# the mark, so it takes the mark's place.
SAME_MILE_TOLERANCE_M = 0.05 * METERS_IN_MILE  # about 80 m


@dataclass(frozen=True, slots=True)
class RouteCheckpoint:
    along_m: float
    position: GeoPoint
    arrives_at: datetime  # UTC
    covered_m: float  # road this checkpoint stands for: halfway to each neighbour


def place_checkpoints(path: TimedPath, departs_at: datetime, checkpoint_spacing_miles: float) -> list[RouteCheckpoint]:
    departs_at = in_utc(departs_at)
    offsets = checkpoint_offsets_m(path.road_length_m, checkpoint_spacing_miles)
    return [
        RouteCheckpoint(
            along_m=offset,
            position=path.point_at(offset),
            arrives_at=departs_at + timedelta(seconds=path.elapsed_s_at(offset)),
            covered_m=covered_m_each,
        )
        for offset, covered_m_each in zip(offsets, covered_road_m(offsets))
    ]


def checkpoint_offsets_m(road_length_m: float, checkpoint_spacing_miles: float) -> list[float]:
    """The start, then a checkpoint after every interval, then the destination."""
    if checkpoint_spacing_miles <= 0:
        raise ValueError("checkpoints need some distance between them")
    if road_length_m <= 0:
        return [0.0]
    spacing_m = checkpoint_spacing_miles * METERS_IN_MILE
    full_intervals = int(road_length_m // spacing_m)
    marks = [number * spacing_m for number in range(full_intervals + 1)]
    if full_intervals > 0 and road_length_m - marks[-1] <= SAME_MILE_TOLERANCE_M:
        marks.pop()  # the destination takes its place
    return [*marks, road_length_m]


def covered_road_m(offsets: Sequence[float]) -> list[float]:
    """How much road each checkpoint speaks for: up to the midpoints between it and its neighbours, and at
    the first and last one up to the end of the route. The parts add up to the whole route."""
    midpoints = ((nearer + farther) / 2 for nearer, farther in pairwise(offsets))
    borders = [offsets[0], *midpoints, offsets[-1]]
    return [far_border - near_border for near_border, far_border in pairwise(borders)]
