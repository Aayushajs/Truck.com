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


