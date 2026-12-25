"""Finding routes that drive back over road they have already used (an out-and-back detour)."""

from dataclasses import dataclass

from weather_routing.geography.polyline import Polyline
from weather_routing.geography.proximity import ProximityIndex

BACKTRACK_SAMPLE_SPACING_M = 100.0
SAME_ROAD_DISTANCE_M = 250.0  # the same road, or the other carriageway of a divided highway
RECENT_ROAD_M = 1_000.0  # road driven this recently is not compared
MIN_RETURN_M = 1_000.0  # matches must move back this far before a stretch counts
MAX_UNMATCHED_SAMPLES = 3  # samples in a row without a match that a stretch survives
BACKTRACK_LIMIT_M = 5_000.0


def backtracks(line: Polyline) -> bool:
    """True when the route drives back over 5 km or more of its own road."""
    return longest_backtrack_m(line) >= BACKTRACK_LIMIT_M


def longest_backtrack_m(line: Polyline) -> float:
    """The longest stretch, one way, that the route drives back over its own road.

    Each 100 m sample is matched to the nearest road driven more than 1 km earlier, within 250 m. If the
    route is driving back, the matches run backwards along the way out. After 1 km of that it counts: the
    same spot is passed twice, and the stretch is half the distance driven in between. Hairpins and ramps
    match their own road as well, but only for the length of one leg.
    """
    sampled_points = line.sampled_every(BACKTRACK_SAMPLE_SPACING_M)
    recent_samples = round(RECENT_ROAD_M / BACKTRACK_SAMPLE_SPACING_M)
    earlier_road = ProximityIndex(SAME_ROAD_DISTANCE_M)
    drive_back = _DriveBack()
    for sample_number, geo_point in enumerate(sampled_points):
        no_longer_recent = sample_number - recent_samples
        if no_longer_recent >= 0:
            earlier_road.insert(sampled_points[no_longer_recent], number=no_longer_recent)
        drive_back.follow(sample_number, earlier_road.nearest_number(geo_point))
    return drive_back.longest_m


@dataclass
class _DriveBack:
    """Follows which earlier sample each sample of a route matches, to tell driving back from crossing."""

    longest_m: float = 0.0
    began_at_match: int | None = None  # the earlier sample matched when the current stretch began
    previous_match: int = 0
    last_matched_at: int = 0

    def follow(self, sample_number: int, matched: int | None) -> None:
        samples_since_match = sample_number - self.last_matched_at
        if matched is None:
            if samples_since_match > MAX_UNMATCHED_SAMPLES:
                self.began_at_match = None
            return
        moved_back = self.previous_match - matched
        # Curves make the match advance unevenly, so it may move up to three samples per sample driven.
        if self.began_at_match is None or not 0 <= moved_back <= 3 * samples_since_match:
            self.began_at_match = matched
        elif moved_back > 0 and (self.began_at_match - matched) >= MIN_RETURN_M / BACKTRACK_SAMPLE_SPACING_M:
            self.longest_m = max(self.longest_m, (sample_number - matched) * BACKTRACK_SAMPLE_SPACING_M / 2)
        self.previous_match, self.last_matched_at = matched, sample_number
