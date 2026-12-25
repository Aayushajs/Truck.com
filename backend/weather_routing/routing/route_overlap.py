"""Whether two routes are really different roads."""

from collections.abc import Iterable

from weather_routing.geography.polyline import Polyline
from weather_routing.geography.proximity import ProximityIndex

OVERLAP_SAMPLE_SPACING_M = 500.0
SHARED_ROAD_DISTANCE_M = 1_000.0  # road within this distance of another route counts as shared
SAME_ROUTE_SHARE = 0.9  # two routes are the same when 90 % of either one is shared with the other


class RouteFootprint:
    """A route sampled every 500 m and indexed, to measure how much road it shares with others."""

    def __init__(self, line: Polyline) -> None:
        self._samples = line.sampled_every(OVERLAP_SAMPLE_SPACING_M)
        self._index = ProximityIndex(SHARED_ROAD_DISTANCE_M)
        for geo_point in self._samples:
            self._index.insert(geo_point)

    def is_distinct_from(self, other_footprints: Iterable["RouteFootprint"]) -> bool:
        """A route is distinct unless 90 % or more of it, or of one of the others, is shared road.
        Checking both directions catches a route that is another route plus a detour."""
        return all(
            not self._mostly_follows(neighbour) and not neighbour._mostly_follows(self)
            for neighbour in other_footprints
        )

    def _mostly_follows(self, neighbour: "RouteFootprint") -> bool:
        """Whether 90 % or more of this route is shared road; stops counting once it can't be."""
        total_m = shared_at_most = len(self._samples)
        for geo_point in self._samples:
            if not neighbour._index.has_point_near(geo_point):
                shared_at_most -= 1
                if shared_at_most / total_m < SAME_ROUTE_SHARE:
                    return False
        return True
