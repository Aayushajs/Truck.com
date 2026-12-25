"""The JSON of whole trip plans, byte for byte as the API answered before the 2026 re-engineering.

The files in golden/ were written by the original code (commit 18e3b17). A difference here is a change
to the public contract: change a file only together with the README's "API" section and the frontend.
"""

from datetime import timedelta
from pathlib import Path

import pytest
from rest_framework.renderers import JSONRenderer

from tests.fakes import (
    CALM,
    DALLAS,
    DEPARTURE,
    NOW,
    StubForecasts,
    StubPlaces,
    StubRoutes,
    km_east,
    place,
    three_roads,
    truck_route,
)
from weather_routing.planning.build_trip_plan import build_trip_plan
from weather_routing.planning.trip_plan import TripRequest, TripServices
from weather_routing.weather.hourly_forecast import WeatherConditions
from weather_routing.web.trip_plan_json import trip_plan_json

GOLDEN = Path(__file__).parent / "golden"
EAST_TOWN = km_east(DALLAS, 180)
PLACES = {"Dallas": place("Dallas, TX", DALLAS), "East": place("East Town, TX", EAST_TOWN)}
ROUTES = [truck_route(road) for road in three_roads(DALLAS, EAST_TOWN, bow_km=30)]

# Every risk level of every factor, its boundaries, and missing values.
WIND = [5.0, 24.9, 25.0, 34.6, 35.0, 44.9, 45.0, 54.9, 55.0, None, 12.0, 8.0]
RAIN = [0.0, 0.05, 0.1, 0.25, 0.0, 0.5, 1.0, 0.0, 1.01, 0.0, None, 0.0]
SNOW = [0.0, 0.0, 0.5, 0.0, 1.0, 0.0, 2.0, 3.0, 0.0, 0.0, 0.0, 3.1]


def mixed_weather(point, hour):
    k = (round(point[0] * 50) + round(point[1] * 50) + hour.hour) % 12
    return WeatherConditions(WIND[k], 20.0 + k, RAIN[k], SNOW[k])


def rendered_plan(
    routes=None, weather=None, current_time=NOW, load_weight_lb: float = 20_000, checkpoint_spacing_miles: int = 25
) -> bytes:
    request = TripRequest("Dallas", "East", DEPARTURE, load_weight_lb, checkpoint_spacing_miles)
    services = TripServices(StubPlaces(PLACES), routes or StubRoutes(ROUTES), StubForecasts(weather))
    return JSONRenderer().render(trip_plan_json(build_trip_plan(request, services, current_time=current_time)))


def calm_default():
    return rendered_plan()


def mixed_weather_heavy_load():
    return rendered_plan(weather=mixed_weather, load_weight_lb=42_000, checkpoint_spacing_miles=10)


def forecast_ends_during_trip():
    current_time = DEPARTURE - timedelta(days=15)
    last_hour = StubForecasts().last_forecast_hour(current_time)
    return rendered_plan(weather=lambda _point, hour: CALM if hour <= last_hour else None, current_time=current_time)


def via_route_and_missing_route():
    return rendered_plan(routes=StubRoutes(ROUTES[:1], detour=lambda _area: ROUTES[2]))


@pytest.mark.parametrize(
    "scenario", [calm_default, mixed_weather_heavy_load, forecast_ends_during_trip, via_route_and_missing_route]
)
def test_a_plan_is_the_same_json_as_before(scenario):
    assert scenario() == (GOLDEN / f"{scenario.__name__}.json").read_bytes().strip()
