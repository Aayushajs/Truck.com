"""What a trip plan is made from and what it consists of. How a plan looks as JSON is decided in
weather_routing/web/trip_plan_json.py."""

from dataclasses import dataclass
from datetime import datetime, timedelta

from weather_routing.places.place_directory import LocatedPlace, PlaceDirectory
from weather_routing.risk.recommendation import RouteRecommendation
from weather_routing.risk.route_exposure import RiskExposure
from weather_routing.risk.weather_risk import WeatherRisk
from weather_routing.routing.distinct_routes import LetteredRoute
from weather_routing.routing.route_provider import TruckRouteProvider
from weather_routing.weather.forecast_hours import ForecastHours
from weather_routing.weather.forecast_provider import ForecastProvider
from weather_routing.weather.hourly_forecast import WeatherConditions

from .placed_checkpoints import RouteCheckpoint
from .risk_heatmap import Heatmap


@dataclass(frozen=True, slots=True)
class TripRequest:
    trip_origin: str
    trip_destination: str
    departs_at: datetime  # time-zone aware
    load_weight_lb: float
    checkpoint_spacing_miles: int


@dataclass(frozen=True, slots=True)
class TripServices:
    """The outside services a trip is planned with."""

    places: PlaceDirectory
    routes: TruckRouteProvider
    forecasts: ForecastProvider


@dataclass(frozen=True, slots=True)
class RatedCheckpoint:
    checkpoint: RouteCheckpoint
    forecast_hours: ForecastHours
    conditions: WeatherConditions
    risk: WeatherRisk


@dataclass(frozen=True, slots=True)
class RatedRoute:
    option: LetteredRoute
    placed_checkpoints: list[RatedCheckpoint]
    exposure: RiskExposure


@dataclass(frozen=True, slots=True)
class TripPlan:
    request: TripRequest
    trip_origin: LocatedPlace
    trip_destination: LocatedPlace
    routes: list[RatedRoute]
    recommendation: RouteRecommendation
    risk_heatmap: Heatmap
    cautions: list[str]  # about the route search or forecast coverage

    def arrival(self, rated_route: RatedRoute) -> datetime:
        return self.request.departs_at + timedelta(seconds=rated_route.option.route.duration_s)
