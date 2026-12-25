"""Planning a trip: find both places, find up to three routes, place checkpoints, fetch forecasts,
rate the risk at each checkpoint's ETA, recommend a route and build the 49-hour heatmap."""

import logging
import time
from collections.abc import Iterable, Sequence
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

from weather_routing.failures import InvalidTrip, NoTruckRoute
from weather_routing.geography.coordinates import GeoPoint, great_circle_distance_m
from weather_routing.places.place_directory import LocatedPlace, PlaceDirectory
from weather_routing.risk.recommendation import RouteCandidate, recommend_route
from weather_routing.risk.route_exposure import measure_exposure
from weather_routing.risk.weather_risk import rate_weather
from weather_routing.routing.distinct_routes import DistinctRoutes, DistinctRouteSearch, LetteredRoute
from weather_routing.weather.forecast_hours import ForecastHours, closing_hour
from weather_routing.weather.hourly_forecast import HourlyForecast, forecast_location

from .heatmap_grid import HeatmapGrid, cell_budget, finest_affordable_grid
from .placed_checkpoints import RouteCheckpoint, checkpoint_offsets_m, place_checkpoints
from .risk_heatmap import Heatmap, rate_cells, slider_hours
from .trip_plan import RatedCheckpoint, RatedRoute, TripPlan, TripRequest, TripServices

log = logging.getLogger(__name__)

SHORTEST_TRIP_M = 1_000.0
GRID_SIZING_INTERVAL_MILES = 25  # the heatmap is sized against the default interval's checkpoints

Forecasts = dict[GeoPoint, HourlyForecast]


def build_trip_plan(
    trip_request: TripRequest,
    services: TripServices,
    *,
    started_at: float | None = None,
    current_time: datetime | None = None,
) -> TripPlan:
    """`started_at` is the time.monotonic() reading when the request arrived; it bounds the route search."""
    started_at = time.monotonic() if started_at is None else started_at
    current_time = datetime.now(UTC) if current_time is None else current_time

    trip_origin, trip_destination = _find_ends(services.places, trip_request)
    routes_searched = _search_routes(services, trip_request, trip_origin, trip_destination, started_at)
    routes_found = time.monotonic()

    placed_checkpoints = [
        place_checkpoints(lettered_route.route.path, trip_request.departs_at, trip_request.checkpoint_spacing_miles)
        for lettered_route in routes_searched.options
    ]
    grid = _heat_grid(routes_searched.options)
    hours = slider_hours(trip_request.departs_at)
    forecasts, forecast_warnings = _fetch_forecasts(services, placed_checkpoints, grid, hours, current_time)
    forecasts_fetched = time.monotonic()

    rated_routes = [
        _rate_route(option, checkpoints_on_route, forecasts, trip_request.load_weight_lb)
        for option, checkpoints_on_route in zip(routes_searched.options, placed_checkpoints)
    ]
    cell_forecasts = [forecasts[forecast_location(heat_cell.forecast_point)] for heat_cell in grid.grid_cells]
    finished_plan = TripPlan(
        request=trip_request,
        trip_origin=trip_origin,
        trip_destination=trip_destination,
        routes=rated_routes,
        recommendation=recommend_route(
            [
                RouteCandidate(
                    rated_route.option.route_letter, rated_route.exposure, rated_route.option.route.duration_s
                )
                for rated_route in rated_routes
            ]
        ),
        risk_heatmap=Heatmap(grid, hours, rate_cells(cell_forecasts, hours, trip_request.load_weight_lb)),
        cautions=[*routes_searched.cautions, *forecast_warnings],
    )
    log.info(
        "Planned a trip with %d routes and %d forecast locations: routes %.1f s, forecasts %.1f s, rating %.1f s",
        len(rated_routes),
        len(forecasts),
        routes_found - started_at,
        forecasts_fetched - routes_found,
        time.monotonic() - forecasts_fetched,
    )
    return finished_plan


def _find_ends(places: PlaceDirectory, trip_request: TripRequest) -> tuple[LocatedPlace, LocatedPlace]:
    """Looks both ends up in parallel. If both are unknown, the driver is told about both."""
    queries = {"origin": trip_request.trip_origin, "destination": trip_request.trip_destination}
    with ThreadPoolExecutor(max_workers=len(queries)) as executor:
        lookups = {
            trip_end: executor.submit(places.find_place, typed_place) for trip_end, typed_place in queries.items()
        }
        places_found = {trip_end: lookup.result() for trip_end, lookup in lookups.items()}
    not_found: dict[str, str] = {
        trip_end: f'Couldn\'t find "{queries[trip_end]}" in the US, Canada or Mexico. Try adding a state or province.'
        for trip_end, place_found in places_found.items()
        if place_found is None
    }
    trip_origin, trip_destination = places_found["origin"], places_found["destination"]
    if trip_origin is None or trip_destination is None:
        raise InvalidTrip(" ".join(not_found.values()), field_messages=not_found)
    if great_circle_distance_m(trip_origin.position, trip_destination.position) < SHORTEST_TRIP_M:
        explanation = "The origin and destination are the same place."
        raise InvalidTrip(explanation, field_messages={"destination": explanation})
    return trip_origin, trip_destination


def _search_routes(
    services: TripServices,
    trip_request: TripRequest,
    trip_origin: LocatedPlace,
    trip_destination: LocatedPlace,
    started_at: float,
) -> DistinctRoutes:
    try:
        return DistinctRouteSearch(
            services.routes, trip_origin, trip_destination, trip_request.departs_at, started_at
        ).run()
    except NoTruckRoute as failure:
        if failure.unreachable_end is not None:
            unreachable_place = trip_destination if failure.unreachable_end == "destination" else trip_origin
            explanation = f"{unreachable_place.name} is not near a road a truck can use. Try a nearby town or address."
        else:
            explanation = (
                f"No truck route was found between {trip_origin.name} and {trip_destination.name}. "
                "Check that these are the places you meant."
            )
        raise NoTruckRoute(explanation, failure.unreachable_end) from failure


def _heat_grid(lettered_routes: Sequence[LetteredRoute]) -> HeatmapGrid:
    """The grid is the same for every checkpoint interval, so changing it keeps the heatmap."""
    paths = [option.route.path for option in lettered_routes]
    checkpoint_forecast_points = {
        forecast_location(path.point_at(offset_m))
        for path in paths
        for offset_m in checkpoint_offsets_m(path.road_length_m, GRID_SIZING_INTERVAL_MILES)
    }
    return finest_affordable_grid([path.line for path in paths], cell_budget(len(checkpoint_forecast_points)))


def _fetch_forecasts(
    services: TripServices,
    placed_checkpoints: Sequence[Sequence[RouteCheckpoint]],
    grid: HeatmapGrid,
    hours: Sequence[datetime],
    current_time: datetime,
) -> tuple[Forecasts, list[str]]:
    """One request for every checkpoint and heatmap cell, with a warning when the forecast ends too early."""
    # An hour's rain and snow are stamped at its end, so the last hour shown needs the forecast one hour on.
    last_needed = max(
        closing_hour(moment) for moment in [hours[-1], *(on_route[-1].arrives_at for on_route in placed_checkpoints)]
    )
    last_available = services.forecasts.last_forecast_hour(current_time)
    geo_points = _points_to_forecast(placed_checkpoints, grid)
    forecasts = services.forecasts.hourly_forecasts(
        [forecast_location(geo_point) for geo_point in geo_points], hours[0], min(last_needed, last_available)
    )
    if last_needed <= last_available:
        return forecasts, []
    forecast_end = f"{last_available:%b} {last_available.day} at {last_available:%H:%M} UTC"
    return forecasts, [f"Forecasts end on {forecast_end}; from then on the map shows No data."]


def _points_to_forecast(
    placed_checkpoints: Sequence[Sequence[RouteCheckpoint]], grid: HeatmapGrid
) -> Iterable[GeoPoint]:
    for on_route in placed_checkpoints:
        yield from (route_checkpoint.position for route_checkpoint in on_route)
    yield from (heat_cell.forecast_point for heat_cell in grid.grid_cells)


def _rate_route(
    option: LetteredRoute, placed_checkpoints: Sequence[RouteCheckpoint], forecasts: Forecasts, load_weight_lb: float
) -> RatedRoute:
    rated_checkpoints = [
        _rate_checkpoint(placed, forecasts[forecast_location(placed.position)], load_weight_lb)
        for placed in placed_checkpoints
    ]
    exposure = measure_exposure((rated.risk.level, rated.checkpoint.covered_m) for rated in rated_checkpoints)
    return RatedRoute(option, rated_checkpoints, exposure)


def _rate_checkpoint(
    route_checkpoint: RouteCheckpoint, forecast: HourlyForecast, load_weight_lb: float
) -> RatedCheckpoint:
    hours = ForecastHours.for_moment(route_checkpoint.arrives_at)
    conditions = forecast.conditions_during(hours)
    risk = rate_weather(
        conditions.sustained_wind_mph, conditions.rain_rate_in_hr, conditions.snow_rate_in_hr, load_weight_lb
    )
    return RatedCheckpoint(route_checkpoint, hours, conditions, risk)
