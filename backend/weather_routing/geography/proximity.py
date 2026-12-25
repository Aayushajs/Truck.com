"""Finding points near a point without comparing against all of them."""

import math
from collections import defaultdict
from collections.abc import Iterator

from .coordinates import METERS_PER_DEGREE_LATITUDE, GeoPoint, longitude_scale, short_distance_m


class ProximityIndex:
    """Points in a grid of cells `reach_m` tall. Each point carries a number (its place along a route)."""

    def __init__(self, reach_m: float) -> None:
        self.reach_m = reach_m
        self._cell_size_deg = reach_m / METERS_PER_DEGREE_LATITUDE
        self._numbered_points: dict[tuple[int, int], list[tuple[GeoPoint, int]]] = defaultdict(list)

    def insert(self, geo_point: GeoPoint, number: int = 0) -> None:
        self._numbered_points[self._cell_containing(geo_point)].append((geo_point, number))

    def has_point_near(self, geo_point: GeoPoint) -> bool:
        return any(True for _ in self._points_within_radius(geo_point))

    def nearest_number(self, geo_point: GeoPoint) -> int | None:
        """The number of the indexed point nearest to `geo_point`, if one lies within `reach_m`."""
        nearest_found = min(self._points_within_radius(geo_point), default=None)
        return None if nearest_found is None else nearest_found[1]

    def _cell_containing(self, geo_point: GeoPoint) -> tuple[int, int]:
        return (math.floor(geo_point[0] / self._cell_size_deg), math.floor(geo_point[1] / self._cell_size_deg))

    def _points_within_radius(self, geo_point: GeoPoint) -> Iterator[tuple[float, int]]:
        """(distance, number) of the indexed points within `reach_m` of `geo_point`."""
        lattice_row, lattice_column = self._cell_containing(geo_point)
        # A cell is radius_m tall but narrower than that east to west, so look further that way.
        reach = math.ceil(1 / longitude_scale(geo_point[0]))
        grid_numbered_points = self._numbered_points
        for nearby_row in (
            lattice_row,
            lattice_row - 1,
            lattice_row + 1,
        ):  # its own row first: that is where a shared road usually is
            for nearby_column in range(lattice_column - reach, lattice_column + reach + 1):
                for neighbour, number in grid_numbered_points.get((nearby_row, nearby_column), ()):
                    separation_m = short_distance_m(geo_point, neighbour)
                    if separation_m <= self.reach_m:
                        yield separation_m, number
