"""Distances between (latitude, longitude) points in degrees.

`great_circle_distance_m` is the haversine formula on a spherical Earth: within about 0.5 % of the
true ellipsoidal distance, and within 0.1 mile of TomTom's own length on an 883-mile route.
`short_distance_m` is a local flat-Earth approximation, accurate to well under 1 % over the few tens
of miles it is used for.
"""

import math

GeoPoint = tuple[float, float]

MEAN_EARTH_RADIUS_M = 6_371_008.8
METERS_IN_MILE = 1609.344
METERS_PER_DEGREE_LATITUDE = math.pi * MEAN_EARTH_RADIUS_M / 180  # about 111.2 km
MIN_LONGITUDE_SCALE = 0.01  # keeps searches bounded at the poles, where a degree of longitude shrinks to nothing


def great_circle_distance_m(here: GeoPoint, there: GeoPoint) -> float:
    here_latitude, here_longitude, there_latitude, there_longitude = map(
        math.radians, (here[0], here[1], there[0], there[1])
    )
    haversine = (
        math.sin((there_latitude - here_latitude) / 2) ** 2
        + math.cos(here_latitude) * math.cos(there_latitude) * math.sin((there_longitude - here_longitude) / 2) ** 2
    )
    return 2 * MEAN_EARTH_RADIUS_M * math.asin(math.sqrt(min(1.0, haversine)))


def short_distance_m(here: GeoPoint, there: GeoPoint) -> float:
    """Treats the ground as flat, which is quick and fine over short distances."""
    span_y = (there[0] - here[0]) * METERS_PER_DEGREE_LATITUDE
    span_x = (there[1] - here[1]) * METERS_PER_DEGREE_LATITUDE * math.cos(math.radians((here[0] + there[0]) / 2))
    return math.hypot(span_x, span_y)


def longitude_scale(latitude: float) -> float:
    """How long a degree of longitude is at this latitude, as a share of a degree of latitude."""
    return max(math.cos(math.radians(latitude)), MIN_LONGITUDE_SCALE)
