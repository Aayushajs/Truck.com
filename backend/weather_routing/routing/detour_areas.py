"""Where to send a route to get a different one: areas beside the fastest route.

The routing service returns up to three routes. When fewer than three distinct ones come back, the
planner asks for a route through one of these areas.
"""

import math
from collections.abc import Sequence

from weather_routing.geography.coordinates import (
    METERS_PER_DEGREE_LATITUDE,
    GeoPoint,
    great_circle_distance_m,
    short_distance_m,
)
from weather_routing.geography.polyline import Polyline

from .route_provider import DetourArea

PLACES_ALONG_ROUTE = (0.5, 0.35, 0.65)  # where along the fastest route areas are tried
OFFSET_SHARE = 0.15  # distance from the route, as a share of its length ...
MIN_OFFSET_M = 25_000.0  # ... at least this (or 30 % of the route, if shorter) ...
MAX_OFFSET_M = 150_000.0  # ... and at most this
MAX_RADIUS_M = 135_000  # TomTom's limit for a circle waypoint's radius
MIN_CLEARANCE_SHARE = 0.8  # an area's centre must be at least 0.8 x offset away from every existing route
EXISTING_ROUTE_SPACING_M = 2_000.0
LEFT, RIGHT = 1.0, -1.0


def detour_areas(fastest_line: Polyline, routes_so_far: Sequence[Polyline]) -> list[DetourArea]:
    """Areas on both sides of the fastest route, smallest straight-line detour first.

    Areas too close to any existing route are dropped: the service would just return that route again.
    """
    route_length = fastest_line.road_length_m
    if route_length <= 0:
        return []
    sideways_m = detour_offset_m(route_length)
    area_radius_m = round(min(MAX_RADIUS_M, sideways_m / 3))
    sample_spacing_m = min(EXISTING_ROUTE_SPACING_M, sideways_m / 10)  # fine enough for short trips' small offsets
    road_so_far = [geo_point for line in routes_so_far for geo_point in line.sampled_every(sample_spacing_m)]
    trip_origin, trip_destination = fastest_line.points[0], fastest_line.points[-1]
    direct_distance_m = great_circle_distance_m(trip_origin, trip_destination)

    detours_by_length: list[tuple[float, DetourArea]] = []
    for share_along in PLACES_ALONG_ROUTE:
        for center in _points_beside(fastest_line, share_along * route_length, sideways_m):
            if any(short_distance_m(center, geo_point) < MIN_CLEARANCE_SHARE * sideways_m for geo_point in road_so_far):
                continue
            detour_length_m = (
                great_circle_distance_m(trip_origin, center)
                + great_circle_distance_m(center, trip_destination)
                - direct_distance_m
            )
            detours_by_length.append((detour_length_m, DetourArea(center, area_radius_m)))
    return [area for _, area in sorted(detours_by_length, key=lambda entry: entry[0])]


def detour_offset_m(route_length_m: float) -> float:
    at_least = min(MIN_OFFSET_M, 0.3 * route_length_m)
    return max(at_least, min(OFFSET_SHARE * route_length_m, MAX_OFFSET_M))


def _points_beside(line: Polyline, along_m: float, offset_m: float) -> list[GeoPoint]:
    """The points `sideways_m` to the left and right of the line, `along_m` along it."""
    heading_window_m = min(
        20_000.0, 0.05 * line.road_length_m
    )  # direction of travel measured over this distance each way
    on_route = line.point_at(along_m)
    point_behind, point_ahead = line.point_at(along_m - heading_window_m), line.point_at(along_m + heading_window_m)
    cos_latitude = math.cos(math.radians(on_route[0]))
    heading_east, heading_north = (point_ahead[1] - point_behind[1]) * cos_latitude, point_ahead[0] - point_behind[0]
    heading_length = math.hypot(heading_east, heading_north)
    if heading_length == 0:
        return []
    heading_east, heading_north = heading_east / heading_length, heading_north / heading_length
    # A quarter turn anticlockwise from the direction of travel points to the left.
    return [
        (
            on_route[0] + heading_east * side * offset_m / METERS_PER_DEGREE_LATITUDE,
            on_route[1] + -heading_north * side * offset_m / (METERS_PER_DEGREE_LATITUDE * cos_latitude),
        )
        for side in (LEFT, RIGHT)
    ]
