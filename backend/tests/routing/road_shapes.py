"""Straight and detouring roads for the routing tests."""

import math

from weather_routing.geography.coordinates import METERS_PER_DEGREE_LATITUDE, great_circle_distance_m


def km_east(start, km):
    lat, lon = start
    return (lat, lon + km * 1000 / (METERS_PER_DEGREE_LATITUDE * math.cos(math.radians(lat))))


def km_north(start, km):
    lat, lon = start
    return (lat + km * 1000 / METERS_PER_DEGREE_LATITUDE, lon)


def line(start, end, steps=200):
    return [
        (start[0] + (end[0] - start[0]) * i / steps, start[1] + (end[1] - start[1]) * i / steps)
        for i in range(steps + 1)
    ]


def chain(*points, step_km=0.1):
    """Straight legs through the points, with a vertex every `step_km`."""
    out = [points[0]]
    for a, b in zip(points, points[1:]):
        out += line(a, b, steps=max(1, round(great_circle_distance_m(a, b) / (step_km * 1000))))[1:]
    return out


ORIGIN = (35.0, -100.0)
EAST_600 = km_east(ORIGIN, 600)
MIDDLE = km_east(ORIGIN, 300)


def detour_north(start_km, end_km, north_km):
    """The 600 km route east, except that between start_km and end_km it runs north_km further north."""
    a, b = km_east(ORIGIN, start_km), km_east(ORIGIN, end_km)
    return chain(ORIGIN, a, km_north(a, north_km), km_north(b, north_km), b, EAST_600)
