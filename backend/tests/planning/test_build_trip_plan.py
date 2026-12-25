"""The whole plan with stand-in TomTom and Open-Meteo clients."""

import math
from datetime import UTC, datetime, timedelta

import pytest

from tests.fakes import (
    CALM,
    DALLAS,
    DEPARTURE,
    NOW,
    StubForecasts,
    StubPlaces,
    StubRoutes,
    km_east,
    km_north,
    place,
    road,
    three_roads,
    truck_route,
)
from weather_routing.failures import InvalidTrip, NoTruckRoute, ProviderError
from weather_routing.geography.coordinates import METERS_PER_DEGREE_LATITUDE, GeoPoint, great_circle_distance_m
from weather_routing.planning.build_trip_plan import build_trip_plan
from weather_routing.planning.trip_plan import TripRequest, TripServices
from weather_routing.weather.forecast_hours import closest_hour, closing_hour
from weather_routing.weather.hourly_forecast import WeatherConditions
from weather_routing.web.trip_plan_json import trip_plan_json, utc_timestamp

ROADS = three_roads()
ROUTES = [truck_route(points) for points in ROADS]
SEATTLE, MIAMI = (47.6062, -122.3321), (25.7617, -80.1918)
COAST_TO_COAST = truck_route(road(SEATTLE, MIAMI, step_km=5.0), speed_mps=20.0)  # about 61 hours
COASTS = {"Seattle, WA": place("Seattle, WA", SEATTLE), "Miami, FL": place("Miami, FL", MIAMI)}


def request(load_weight_lb: float = 20_000, checkpoint_spacing_miles: int = 25, **overrides) -> TripRequest:
    values = {"trip_origin": "Dallas, TX", "trip_destination": "Denver, CO", "departs_at": DEPARTURE}
    values.update(overrides)
    return TripRequest(load_weight_lb=load_weight_lb, checkpoint_spacing_miles=checkpoint_spacing_miles, **values)


def plan(weather=None, routes=None, places=None, current_time=NOW, **request_args) -> dict:
    services = TripServices(StubPlaces(places), routes or StubRoutes(ROUTES), weather or StubForecasts())
    return trip_plan_json(build_trip_plan(request(**request_args), services, current_time=current_time))


