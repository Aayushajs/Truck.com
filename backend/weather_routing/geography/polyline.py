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


