"""Checkpoints: where they go, how many miles each one covers, and their ETAs."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from tests.routing.test_truck_route import straight_path
from weather_routing.geography.coordinates import METERS_IN_MILE
from weather_routing.planning.placed_checkpoints import checkpoint_offsets_m, covered_road_m, place_checkpoints
from weather_routing.routing.truck_route import TimedPath, TimingMark

MI = METERS_IN_MILE
DEPARTURE = datetime(2026, 10, 25, 14, 0, tzinfo=UTC)


def miles(values):
    return [v / MI for v in values]


@pytest.mark.parametrize(
    ("length_mi", "interval_mi", "expected_mi"),
    [
        (60, 25, [0, 25, 50, 60]),  # last checkpoint is the destination
        (50, 25, [0, 25, 50]),  # an exact multiple adds no duplicate
        (10, 25, [0, 10]),  # shorter than one interval: origin and destination
        (100, 10, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]),
        (120.4, 50, [0, 50, 100, 120.4]),
    ],
)
def test_checkpoints_start_at_the_origin_and_end_at_the_destination(length_mi, interval_mi, expected_mi):
    assert miles(checkpoint_offsets_m(length_mi * MI, interval_mi)) == pytest.approx(expected_mi)


def test_a_route_of_zero_length_has_one_checkpoint():
    assert checkpoint_offsets_m(0.0, 25) == [0.0]


def test_a_destination_that_would_show_the_same_mile_as_the_last_interval_mark_replaces_it():
    distances = checkpoint_offsets_m(50.04 * MI, 25)  # both would show as mile 50.0
    assert len(distances) == 3
    assert distances[-1] == 50.04 * MI
    assert len(checkpoint_offsets_m(50.06 * MI, 25)) == 4  # mile 50.1 gets its own checkpoint


def test_each_checkpoint_covers_half_the_road_to_its_neighbours():
    distances = [0.0, 25 * MI, 50 * MI, 60 * MI]
    assert miles(covered_road_m(distances)) == pytest.approx([12.5, 25.0, 17.5, 5.0])


def test_coverage_always_adds_up_to_the_route_length():
    for length_mi in (0.4, 9.99, 25.0, 333.3, 2802.0):
        for interval_mi in (10, 25, 50):
            distances = checkpoint_offsets_m(length_mi * MI, interval_mi)
            assert sum(covered_road_m(distances)) == pytest.approx(length_mi * MI)


def test_a_single_checkpoint_covers_nothing():
    assert covered_road_m([0.0]) == [0.0]


def test_etas_are_utc_even_across_a_daylight_saving_change():
    # Departing 00:30 Chicago time on the night clocks go back (05:30 UTC); two hours of driving.
    path = TimedPath([(30.0, -100.0), (31.0, -100.0)], [TimingMark(0, 0.0, 0.0), TimingMark(1, 110_000.0, 7200.0)])
    departs_at = datetime(2026, 11, 1, 0, 30, tzinfo=ZoneInfo("America/Chicago"))
    placed_checkpoints = place_checkpoints(path, departs_at, checkpoint_spacing_miles=50)
    assert all(c.arrives_at.tzinfo is UTC for c in placed_checkpoints)
    assert placed_checkpoints[-1].arrives_at == datetime(2026, 11, 1, 7, 30, tzinfo=UTC)


def test_checkpoints_get_positions_etas_and_coverage():
    path = straight_path()
    placed_checkpoints = place_checkpoints(path, DEPARTURE, checkpoint_spacing_miles=25)
    distances = [c.along_m for c in placed_checkpoints]
    assert miles(distances) == pytest.approx([0, 25, 50, path.road_length_m / MI])
    first, last = placed_checkpoints[0], placed_checkpoints[-1]
    assert first.position == path.line.points[0] and first.arrives_at == DEPARTURE
    assert last.position == pytest.approx(path.line.points[-1])
    assert last.arrives_at == DEPARTURE + timedelta(seconds=5400)
    assert sum(c.covered_m for c in placed_checkpoints) == pytest.approx(path.road_length_m)
    # 25 miles is inside the slow first part (4 segments, about 27.6 miles, in one hour).
    expected_s = 3600.0 * (25 * MI) / path.marks[1].along_m
    assert placed_checkpoints[1].arrives_at == DEPARTURE + timedelta(seconds=expected_s)


def test_departure_must_be_time_zone_aware():
    with pytest.raises(ValueError):
        place_checkpoints(straight_path(), datetime(2026, 10, 25, 14, 0), checkpoint_spacing_miles=25)
