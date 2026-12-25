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


