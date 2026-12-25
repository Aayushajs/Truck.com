"""A route's line and timing: positions and travel times along it."""

import pytest

from weather_routing.geography.coordinates import METERS_PER_DEGREE_LATITUDE, great_circle_distance_m
from weather_routing.routing.truck_route import TimedPath, TimingMark


def straight_path(scale: float = 1.0) -> TimedPath:
    """Due north along a meridian, 10 points 0.1 degree apart (about 62 miles in total).

    Progress entries exist at points 0, 4 and 9. TomTom's distances are `scale` times the
    straight-line ones. The truck covers the first 4 segments in 3600 s and the last 5 in 1800 s.
    """
    points = [(30.0 + 0.1 * i, -100.0) for i in range(10)]
    seg = great_circle_distance_m(points[0], points[1]) * scale
    progress = [
        TimingMark(point_index=0, along_m=0.0, elapsed_s=0.0),
        TimingMark(point_index=4, along_m=4 * seg, elapsed_s=3600.0),
        TimingMark(point_index=9, along_m=9 * seg, elapsed_s=5400.0),
    ]
    return TimedPath(points, progress)


def test_path_length_and_travel_time_come_from_the_last_progress_entry():
    path = straight_path(scale=1.02)
    assert path.road_length_m == pytest.approx(9 * 0.1 * METERS_PER_DEGREE_LATITUDE * 1.02, rel=1e-6)
    assert path.duration_s == 5400.0


def test_positions_follow_tomtom_distances_between_progress_entries():
    path = straight_path(scale=1.02)  # TomTom says the road is 2 % longer than the straight line
    entry = path.marks[1]
    assert path.point_at(entry.along_m) == pytest.approx(path.line.points[4])
    assert path.point_at(path.road_length_m) == pytest.approx(path.line.points[-1])
    assert path.point_at(0.0) == path.line.points[0]
    halfway_in_first_part = path.point_at(entry.along_m / 2)
    assert halfway_in_first_part == pytest.approx((30.2, -100.0))


def test_distance_between_progress_entries_is_spread_by_road_length_not_by_point_count():
    # Many points close together at the start (an interchange), then one long straight segment,
    # with progress only at the two ends, as TomTom does on interstates.
    points = [(30.0, -100.0), (30.001, -100.0), (30.002, -100.0), (30.002, -100.0), (30.5, -100.0)]
    length = great_circle_distance_m(points[0], points[-1])
    path = TimedPath(points, [TimingMark(0, 0.0, 0.0), TimingMark(4, length, 3600.0)])
    assert path.point_at(length / 2) == pytest.approx((30.25, -100.0), abs=1e-6)
    assert path.elapsed_s_at(length / 2) == pytest.approx(1800.0)
    # The repeated point does not move along the route.
    assert path.point_at(great_circle_distance_m(points[0], points[2])) == pytest.approx(points[2], abs=1e-9)


def test_a_progress_span_without_movement_keeps_its_position():
    # Two progress entries on the same spot (for example where two legs meet).
    points = [(30.0, -100.0), (30.0, -100.0), (30.1, -100.0)]
    length = great_circle_distance_m(points[0], points[-1])
    progress = [TimingMark(0, 0.0, 0.0), TimingMark(1, 0.0, 60.0), TimingMark(2, length, 660.0)]
    path = TimedPath(points, progress)
    assert path.point_at(0.0) == points[0]
    assert path.elapsed_s_at(0.0) == 0.0  # the origin is always at the departure time
    assert path.point_at(length / 2) == pytest.approx((30.05, -100.0))
    assert path.elapsed_s_at(length / 2) == pytest.approx(360.0)


def test_travel_time_is_interpolated_between_progress_entries():
    path = straight_path()
    first_part, total = path.marks[1].along_m, path.road_length_m
    assert path.elapsed_s_at(0.0) == 0.0
    assert path.elapsed_s_at(first_part / 2) == pytest.approx(1800.0)  # slow part: 3600 s for 4 segments
    assert path.elapsed_s_at(first_part) == pytest.approx(3600.0)
    assert path.elapsed_s_at((first_part + total) / 2) == pytest.approx(4500.0)  # fast part
    assert path.elapsed_s_at(total) == 5400.0
    assert path.elapsed_s_at(total + 100.0) == 5400.0


def test_progress_must_cover_the_whole_polyline():
    points = [(0.0, 0.0), (0.0, 0.1), (0.0, 0.2)]
    with pytest.raises(ValueError, match="first and last"):
        TimedPath(points, [TimingMark(0, 0.0, 0.0), TimingMark(1, 100.0, 10.0)])
    with pytest.raises(ValueError, match="increasing"):
        TimedPath(points, [TimingMark(0, 0.0, 0.0), TimingMark(2, 5.0, 10.0), TimingMark(2, 6.0, 12.0)])
