"""Synthetic routes, forecasts and TomTom / Open-Meteo responses for tests.

Everything here is generated; no real TomTom results are stored (TomTom's terms forbid it).
"""

import json
import math
import threading
from collections.abc import Callable, Iterable, Sequence
from datetime import UTC, date, datetime, timedelta
from urllib.parse import parse_qs

import responses

from weather_routing.failures import ProviderTimeout, TripPlanningError
from weather_routing.geography.coordinates import METERS_PER_DEGREE_LATITUDE, GeoPoint, great_circle_distance_m
from weather_routing.geography.polyline import distances_along_m
from weather_routing.integrations.open_meteo.forecast_api import FORECAST_ENDPOINT
from weather_routing.integrations.open_meteo.forecast_provider import OpenMeteoForecastProvider
from weather_routing.places.place_directory import CitySuggestion, LocatedPlace
from weather_routing.routing.route_provider import DetourArea, RouteQuery
from weather_routing.routing.truck_route import TimedPath, TimingMark, TruckRoute
from weather_routing.weather.hourly_forecast import HourlyForecast, WeatherConditions

SPEED_MPS = 25.0  # about 56 mph
DALLAS = (32.7780, -96.7962)
DENVER = (39.7385, -104.9849)
DEPARTURE = datetime(2026, 10, 25, 14, 20, tzinfo=UTC)
NOW = datetime(2026, 10, 24, 18, 0, tzinfo=UTC)
CALM = WeatherConditions(sustained_wind_mph=8.0, peak_gust_mph=15.0, rain_rate_in_hr=0.0, snow_rate_in_hr=0.0)


def km_east(start: GeoPoint, km: float) -> GeoPoint:
    return (start[0], start[1] + km * 1000 / (METERS_PER_DEGREE_LATITUDE * math.cos(math.radians(start[0]))))


def km_north(start: GeoPoint, km: float) -> GeoPoint:
    return (start[0] + km * 1000 / METERS_PER_DEGREE_LATITUDE, start[1])


def road(*waypoints: GeoPoint, step_km: float = 1.0) -> list[GeoPoint]:
    """Straight legs through the waypoints, with a point every `step_km`."""
    points = [waypoints[0]]
    for a, b in zip(waypoints, waypoints[1:]):
        steps = max(1, round(great_circle_distance_m(a, b) / (step_km * 1000)))
        points += [(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps) for i in range(1, steps + 1)]
    return points


