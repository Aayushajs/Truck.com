"""Lines on the map: positions along them, evenly spaced samples, and simplification."""

import math
from bisect import bisect_right
from collections.abc import Sequence
from functools import cached_property

from .coordinates import MEAN_EARTH_RADIUS_M, METERS_PER_DEGREE_LATITUDE, GeoPoint


class Polyline:
    """A line through points. Its distances are measured once and shared by everything that samples it
    (comparing routes, placing detours and drawing the heatmap all do; long routes have 40,000+ points)."""

    def __init__(self, geo_points: Sequence[GeoPoint]) -> None:
        if not geo_points:
            raise ValueError("a line needs at least one point")
        self.points = list(geo_points)

    @cached_property
    def offsets_m(self) -> list[float]:
        """How far along the line each point is, in metres."""
        return distances_along_m(self.points)

    @property
    def road_length_m(self) -> float:
        return self.offsets_m[-1]

    def point_at(self, along_m: float) -> GeoPoint:
        return position_along(self.points, self.offsets_m, along_m)

    def sampled_every(self, spacing_m: float) -> list[GeoPoint]:
        """Points every `spacing_m` along the line, starting at its first point and ending at its last."""
        if len(self.points) < 2:
            return list(self.points)
        whole_steps = int(self.road_length_m // spacing_m)
        sampled_points = [self.point_at(step * spacing_m) for step in range(whole_steps + 1)]
        if self.road_length_m - whole_steps * spacing_m > 1e-6:
            sampled_points.append(self.points[-1])
        return sampled_points


def distances_along_m(geo_points: Sequence[GeoPoint]) -> list[float]:
    """great_circle_distance_m summed along the points, with each point's trigonometry done only once."""
    running_total_m = [0.0]
    total_m = 0.0
    previous_lat, previous_lon = math.radians(geo_points[0][0]), math.radians(geo_points[0][1])
    previous_cos = math.cos(previous_lat)
    for latitude, longitude in geo_points[1:]:
        latitude_rad, longitude_rad = math.radians(latitude), math.radians(longitude)
        cos = math.cos(latitude_rad)
        haversine = (
            math.sin((latitude_rad - previous_lat) / 2) ** 2
            + previous_cos * cos * math.sin((longitude_rad - previous_lon) / 2) ** 2
        )
        total_m += 2 * MEAN_EARTH_RADIUS_M * math.asin(math.sqrt(haversine if haversine < 1.0 else 1.0))
        running_total_m.append(total_m)
        previous_lat, previous_lon, previous_cos = latitude_rad, longitude_rad, cos
    return running_total_m


def position_along(geo_points: Sequence[GeoPoint], offsets_m: Sequence[float], along_m: float) -> GeoPoint:
    """The point `along_m` along a line (clamped to its ends), given each point's distance along it."""
    if along_m <= offsets_m[0]:
        return geo_points[0]
    if along_m >= offsets_m[-1]:
        return geo_points[-1]
    index = bisect_right(offsets_m, along_m) - 1  # offsets_m[index] <= along_m < offsets_m[index + 1]
    share_of_segment = (along_m - offsets_m[index]) / (offsets_m[index + 1] - offsets_m[index])
    (latitude_before, longitude_before), (latitude_after, longitude_after) = geo_points[index], geo_points[index + 1]
    return (
        latitude_before + share_of_segment * (latitude_after - latitude_before),
        longitude_before + share_of_segment * (longitude_after - longitude_before),
    )


def simplified(geo_points: Sequence[GeoPoint], max_error_m: float) -> list[GeoPoint]:
    """Douglas-Peucker simplification: every dropped point lies within `max_error_m` of the result."""
    if len(geo_points) < 3:
        return list(geo_points)
    # Flatten the map once, using the longest degree of longitude on the line. No distance comes out too
    # short that way, so the limit holds everywhere, at the price of a few extra points further north.
    meters_per_degree_longitude = METERS_PER_DEGREE_LATITUDE * max(
        math.cos(math.radians(vertex[0])) for vertex in geo_points
    )
    eastings = [vertex[1] * meters_per_degree_longitude for vertex in geo_points]
    northings = [vertex[0] * METERS_PER_DEGREE_LATITUDE for vertex in geo_points]

    is_kept = [False] * len(geo_points)
    is_kept[0] = is_kept[-1] = True
    spans = [(0, len(geo_points) - 1)]
    max_error_sq = max_error_m * max_error_m
    while spans:
        first_index, last_index = spans.pop()
        farthest_index, farthest_sq = _farthest_from_segment(eastings, northings, first_index, last_index)
        if farthest_sq > max_error_sq:
            is_kept[farthest_index] = True
            spans.append((first_index, farthest_index))
            spans.append((farthest_index, last_index))
    return [geo_point for geo_point, stays in zip(geo_points, is_kept) if stays]


def _farthest_from_segment(
    eastings: list[float], northings: list[float], first_index: int, last_index: int
) -> tuple[int, float]:
    """The point between `first_index` and `last_index` farthest from the segment joining them, and its squared
    distance. This is the planner's hottest loop, so it clamps with comparisons, not min() and max()."""
    start_x, start_y = eastings[first_index], northings[first_index]
    span_x, span_y = eastings[last_index] - start_x, northings[last_index] - start_y
    segment_sq = span_x * span_x + span_y * span_y
    farthest_index, farthest_sq = -1, -1.0
    if segment_sq == 0.0:  # the line returns to where it started
        for index in range(first_index + 1, last_index):
            offset_x, offset_y = eastings[index] - start_x, northings[index] - start_y
            distance_sq = offset_x * offset_x + offset_y * offset_y
            if distance_sq > farthest_sq:
                farthest_index, farthest_sq = index, distance_sq
        return farthest_index, farthest_sq
    for index in range(first_index + 1, last_index):
        offset_x, offset_y = eastings[index] - start_x, northings[index] - start_y
        along = (offset_x * span_x + offset_y * span_y) / segment_sq
        if along > 0.0:  # else the segment's start is nearest
            if along > 1.0:
                along = 1.0
            offset_x -= along * span_x
            offset_y -= along * span_y
        distance_sq = offset_x * offset_x + offset_y * offset_y
        if distance_sq > farthest_sq:
            farthest_index, farthest_sq = index, distance_sq
    return farthest_index, farthest_sq
