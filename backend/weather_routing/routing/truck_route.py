"""A truck route: its line on the map and when the truck reaches each point of it."""

from bisect import bisect_right
from collections.abc import Sequence
from dataclasses import dataclass

from weather_routing.geography.coordinates import GeoPoint
from weather_routing.geography.polyline import Polyline, position_along


@dataclass(frozen=True, slots=True)
class TimingMark:
    """A point of the route where the routing service states the distance driven and the time taken."""

    point_index: int  # index into the route's points
    along_m: float  # from the start of the route
    elapsed_s: float  # travel time from the start of the route


class TimedPath:
    """A route's line with its timing marks. Between two marks, time is interpolated linearly by
    distance, as TomTom documents."""

    def __init__(self, geo_points: Sequence[GeoPoint], marks: Sequence[TimingMark]) -> None:
        if len(geo_points) < 2:
            raise ValueError("a route has a start and an end")
        if not marks or marks[0].point_index != 0 or marks[-1].point_index != len(geo_points) - 1:
            raise ValueError("timing marks must include the first and last points of the route")
        for earlier, later in zip(marks, marks[1:]):
            if (
                later.point_index <= earlier.point_index
                or later.along_m < earlier.along_m
                or later.elapsed_s < earlier.elapsed_s
            ):
                raise ValueError("timing marks must be increasing along the route")
        self.line = Polyline(geo_points)
        self.marks = list(marks)
        self._mark_distances_m = [mark.along_m for mark in self.marks]
        self._driven_distances_m = self._distances_matching_marks()

    @property
    def road_length_m(self) -> float:
        return self.marks[-1].along_m

    @property
    def duration_s(self) -> float:
        return self.marks[-1].elapsed_s

    def point_at(self, along_m: float) -> GeoPoint:
        return position_along(self.line.points, self._driven_distances_m, along_m)

    def elapsed_s_at(self, along_m: float) -> float:
        """Travel time from the start to `along_m` along the route (clamped to the route)."""
        if along_m <= self.marks[0].along_m:
            return self.marks[0].elapsed_s
        index = bisect_right(self._mark_distances_m, along_m)
        if index == len(self.marks):
            return self.marks[-1].elapsed_s
        earlier, later = self.marks[index - 1], self.marks[index]
        return earlier.elapsed_s + (later.elapsed_s - earlier.elapsed_s) * (along_m - earlier.along_m) / (
            later.along_m - earlier.along_m
        )

    def _distances_matching_marks(self) -> list[float]:
        """Each point's distance along the route, matching the service's distance at every mark and
        spread between marks in proportion to straight-line distance."""
        measured_m = self.line.offsets_m
        matched = [0.0] * len(measured_m)
        for earlier, later in zip(self.marks, self.marks[1:]):
            start = measured_m[earlier.point_index]
            measured_span = measured_m[later.point_index] - start
            stated_span = later.along_m - earlier.along_m
            for index in range(earlier.point_index, later.point_index + 1):
                share_of_stretch = (measured_m[index] - start) / measured_span if measured_span > 0 else 0.0
                matched[index] = earlier.along_m + share_of_stretch * stated_span
        return matched


@dataclass(frozen=True, slots=True)
class TruckRoute:
    path: TimedPath
    road_length_m: float  # the service's own totals for the whole route
    duration_s: float

    @property
    def line(self) -> Polyline:
        return self.path.line
