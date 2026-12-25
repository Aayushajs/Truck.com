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


def distance_to_line_m(point: GeoPoint, line: list[GeoPoint]) -> float:
    kx = METERS_PER_DEGREE_LATITUDE * math.cos(math.radians(point[0]))
    px, py = point[1] * kx, point[0] * METERS_PER_DEGREE_LATITUDE
    best = math.inf
    for a, b in zip(line, line[1:]):
        ax, ay, bx, by = a[1] * kx, a[0] * METERS_PER_DEGREE_LATITUDE, b[1] * kx, b[0] * METERS_PER_DEGREE_LATITUDE
        dx, dy = bx - ax, by - ay
        length_sq = dx * dx + dy * dy
        t = 0.0 if length_sq == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length_sq))
        best = min(best, math.hypot(px - ax - t * dx, py - ay - t * dy))
    return best


def test_a_plan_has_three_ranked_routes_with_checkpoints_and_a_49_hour_heatmap():
    result = plan()
    assert (result["origin"]["name"], result["destination"]["name"]) == ("Dallas, TX", "Denver, CO")
    assert result["origin"]["country_code"] == result["destination"]["country_code"] == "US"
    assert result["departure"] == "2026-10-25T14:20:00Z"
    assert [r["id"] for r in result["routes"]] == ["A", "B", "C"]
    assert sorted(r["rank"] for r in result["routes"]) == [1, 2, 3]
    recommended = [r for r in result["routes"] if r["recommended"]]
    assert len(recommended) == 1 and recommended[0]["rank"] == 1
    assert recommended[0]["id"] == result["recommendation"]["route_id"]
    for route in result["routes"]:
        placed_checkpoints = route["checkpoints"]
        assert placed_checkpoints[0]["mile"] == 0.0 and placed_checkpoints[0]["eta"] == "2026-10-25T14:20:00Z"
        assert placed_checkpoints[-1]["mile"] == route["distance_miles"]
        assert sum(c["covered_miles"] for c in placed_checkpoints) == pytest.approx(route["distance_miles"], abs=0.1)
        assert route["geometry"][0] == [round(DALLAS[1], 5), round(DALLAS[0], 5)]  # [lon, lat]
    risk_heatmap = result["heatmap"]
    assert len(risk_heatmap["hours"]) == 49 and risk_heatmap["hours"][0] == "2026-10-25T14:00:00Z"
    assert len(risk_heatmap["levels"]) == 49
    assert all(len(frame) == len(risk_heatmap["cells"]) for frame in risk_heatmap["levels"])
    assert all(len(cell) == 4 for cell in risk_heatmap["cells"])
    assert result["warnings"] == [] and result["recommendation"]["warnings"] == []


def test_checkpoints_take_the_wind_from_the_forecast_hour_nearest_their_eta():
    storm_from = DEPARTURE.replace(minute=0) + timedelta(hours=5)
    weather = StubForecasts(lambda point, hour: WeatherConditions(60.0, 70.0, 0.0, 0.0) if hour >= storm_from else CALM)
    for route in plan(weather)["routes"]:
        for checkpoint in route["checkpoints"]:
            hour = closest_hour(datetime.fromisoformat(checkpoint["eta"]))
            assert checkpoint["forecast_time"] == utc_timestamp(hour)
            assert checkpoint["wind_level"] == (4 if hour >= storm_from else 0)


def test_checkpoints_take_rain_and_snow_from_the_hour_their_eta_falls_in():
    # Open-Meteo stamps an hour's rain at its end, so an ETA of 14:20 (or 14:00) takes the rain stamped 15:00.
    weather = StubForecasts(lambda point, hour: WeatherConditions(8.0, 15.0, 1.5 if hour.hour % 2 else 0.0, 0.0))
    placed_checkpoints = [c for route in plan(weather)["routes"] for c in route["checkpoints"]]
    etas = [datetime.fromisoformat(c["eta"]) for c in placed_checkpoints]
    assert any(
        closest_hour(arrives_at) != closing_hour(arrives_at) for arrives_at in etas
    )  # the two rules disagree somewhere
    for checkpoint, arrives_at in zip(placed_checkpoints, etas):
        assert checkpoint["totals_time"] == utc_timestamp(closing_hour(arrives_at))
        assert checkpoint["rain_in_hr"] == (1.5 if closing_hour(arrives_at).hour % 2 else 0.0)
        assert checkpoint["level"] == (4 if closing_hour(arrives_at).hour % 2 else 0)


def test_the_load_rules_apply_to_checkpoints_and_the_heatmap():
    windy = StubForecasts(lambda point, hour: WeatherConditions(47.0, 60.0, 0.0, 0.0))  # Severe wind
    light, heavy = plan(windy, load_weight_lb=30_000), plan(windy, load_weight_lb=30_001)
    light_levels = {c["level"] for r in light["routes"] for c in r["checkpoints"]}
    heavy_checkpoints = [c for r in heavy["routes"] for c in r["checkpoints"]]
    assert light_levels == {3}
    assert {c["level"] for c in heavy_checkpoints} == {4} and all(c["load_rule_applied"] for c in heavy_checkpoints)
    assert {v for frame in light["heatmap"]["levels"] for v in frame} == {3}
    assert {v for frame in heavy["heatmap"]["levels"] for v in frame} == {4}
    assert all(r["summary"]["unsafe"] for r in heavy["routes"])
    assert heavy["recommendation"]["warnings"][0].startswith("Every route has No Travel conditions.")


def test_the_route_without_severe_weather_is_recommended():
    middle = ROADS[0][len(ROADS[0]) // 2]
    storm = WeatherConditions(50.0, 65.0, 0.0, 0.0)  # Severe at a 20,000 lb load
    weather = StubForecasts(lambda point, hour: storm if great_circle_distance_m(point, middle) < 40_000 else CALM)
    result = plan(weather)
    by_id = {r["id"]: r for r in result["routes"]}
    assert by_id["A"]["summary"]["miles_by_level"]["severe"] > 0
    assert by_id["A"]["rank"] == 3
    assert result["recommendation"]["route_id"] in ("B", "C")


def test_one_weather_request_covers_every_checkpoint_and_heatmap_cell_for_48_hours():
    weather = StubForecasts()
    result = plan(weather)
    assert len(weather.requests) == 1
    points, start, end = weather.requests[0]
    checkpoint_points = {(round(c["lat"], 2), round(c["lon"], 2)) for r in result["routes"] for c in r["checkpoints"]}
    assert len(points) >= len(checkpoint_points)
    assert start == closest_hour(DEPARTURE)
    assert end >= closest_hour(DEPARTURE) + timedelta(hours=49)  # the last slider hour's rain is stamped an hour later


def test_a_trip_longer_than_48_hours_has_forecasts_up_to_its_last_checkpoint():
    weather = StubForecasts()
    result = plan(
        weather,
        routes=StubRoutes([COAST_TO_COAST]),
        places=COASTS,
        trip_origin="Seattle, WA",
        trip_destination="Miami, FL",
    )
    placed_checkpoints = result["routes"][0]["checkpoints"]
    last_eta = datetime.fromisoformat(placed_checkpoints[-1]["eta"])
    assert last_eta > DEPARTURE + timedelta(hours=58)
    assert weather.requests[0][2] >= closing_hour(last_eta)  # the last checkpoint's rain is stamped then
    assert all(c["level"] is not None and c["wind_mph"] is not None for c in placed_checkpoints)
    assert result["routes"][0]["summary"]["miles_by_level"]["no_data"] == 0


def test_arrival_is_the_departure_plus_the_travel_time():
    for route, found_by in zip(plan()["routes"], ROUTES, strict=True):
        expected = utc_timestamp(DEPARTURE + timedelta(seconds=found_by.duration_s))
        assert route["arrival"] == route["checkpoints"][-1]["eta"] == expected


def test_route_lines_are_simplified_to_within_15_m():
    # A road east from Dallas, a point every 100 m, swaying 25 m to either side every 2 km.
    straight = road(DALLAS, km_east(DALLAS, 50), step_km=0.1)
    swaying = [km_north(p, 0.025 * math.sin(i * math.pi / 10)) for i, p in enumerate(straight)]
    places = {"Dallas, TX": place("Dallas, TX", DALLAS), "Denver, CO": place("East of Dallas", swaying[-1])}
    geometry = [
        (lat, lon)
        for lon, lat in plan(routes=StubRoutes([truck_route(swaying)]), places=places)["routes"][0]["geometry"]
    ]
    assert len(geometry) < len(swaying) / 2
    # 15 m, plus up to about 0.7 m from rounding the coordinates to 5 decimals
    assert max(distance_to_line_m(p, geometry) for p in swaying) < 16.0


def test_a_default_plan_stays_within_300_weather_locations():
    weather = StubForecasts()
    plan(weather)
    assert len(weather.requests[0][0]) <= 300


def test_the_10_mile_interval_keeps_the_same_heatmap():
    default, fine = plan(), plan(checkpoint_spacing_miles=10)
    assert fine["heatmap"]["cells"] == default["heatmap"]["cells"]
    assert len(fine["routes"][0]["checkpoints"]) > len(default["routes"][0]["checkpoints"])


def test_hours_past_the_forecast_horizon_are_no_data_with_a_warning():
    current_time = DEPARTURE - timedelta(days=15)  # the forecast ends Oct 25, 23:00 UTC, part way through the trip
    horizon = StubForecasts().last_forecast_hour(current_time)
    weather = StubForecasts(lambda point, hour: CALM if hour <= horizon else None)
    result = plan(weather, current_time=current_time)
    assert result["warnings"] == ["Forecasts end on Oct 25 at 23:00 UTC; from then on the map shows No data."]
    assert result["heatmap"]["levels"][-1][0] is None
    placed_checkpoints = [c for r in result["routes"] for c in r["checkpoints"]]
    late = [c for c in placed_checkpoints if datetime.fromisoformat(c["totals_time"]) > horizon]
    assert late and all(c["level"] is None and c["rain_in_hr"] is None for c in late)
    # Just past the last forecast hour the wind is still forecast, but the rain isn't, so the risk is unknown.
    assert any(c["wind_mph"] is not None for c in late)
    assert all(c["wind_mph"] is None for c in late if datetime.fromisoformat(c["forecast_time"]) > horizon)
    assert all(c["level"] == 0 for c in placed_checkpoints if c not in late)


def test_a_trip_that_outlasts_the_forecast_warns_even_when_the_slider_does_not():
    horizon = StubForecasts().last_forecast_hour(NOW)  # November 8, 23:00 UTC
    departs_at = datetime(2026, 11, 6, 12, tzinfo=UTC)  # the slider ends on November 8 at noon
    weather = StubForecasts(lambda point, hour: CALM if hour <= horizon else None)
    result = plan(
        weather,
        routes=StubRoutes([COAST_TO_COAST]),
        places=COASTS,
        trip_origin="Seattle, WA",
        trip_destination="Miami, FL",
        departs_at=departs_at,
    )
    assert datetime.fromisoformat(result["heatmap"]["hours"][-1]) < horizon
    assert "Forecasts end on Nov 8 at 23:00 UTC; from then on the map shows No data." in result["warnings"]
    assert weather.requests[0][2] == horizon  # nothing past the horizon is asked for
    assert result["routes"][0]["checkpoints"][-1]["level"] is None


def test_the_same_place_twice_is_refused():
    places = {"Dallas": place("Dallas, TX", DALLAS), "Dallas TX": place("Dallas, TX", DALLAS)}
    with pytest.raises(InvalidTrip) as error:
        plan(places=places, trip_origin="Dallas", trip_destination="Dallas TX")
    assert set(error.value.field_messages) == {"destination"}


def test_every_unknown_place_is_reported():
    with pytest.raises(InvalidTrip) as error:
        plan(trip_origin="Nowhere One", trip_destination="Nowhere Two")
    assert set(error.value.field_messages) == {"origin", "destination"}


@pytest.mark.parametrize(
    ("unreachable_end", "expected"),
    [
        (None, "No truck route was found between Dallas, TX and Denver, CO."),
        ("destination", "Denver, CO is not near a road"),
        ("origin", "Dallas, TX is not near a road"),
    ],
)
def test_no_route_errors_name_the_places(unreachable_end, expected):
    with pytest.raises(NoTruckRoute) as error:
        plan(routes=StubRoutes(ROUTES, main_error=NoTruckRoute("TomTom's own words", unreachable_end)))
    assert error.value.message.startswith(expected)


def test_a_failing_place_lookup_is_not_reported_as_an_unknown_place():
    class HalfBroken(StubPlaces):
        def find_place(self, typed_place):
            if typed_place == "Denver, CO":
                raise ProviderError("The place search service failed.")
            return None

    services = TripServices(HalfBroken(), StubRoutes(ROUTES), StubForecasts())
    with pytest.raises(ProviderError):
        build_trip_plan(request(trip_origin="Nowhere"), services, current_time=NOW)
