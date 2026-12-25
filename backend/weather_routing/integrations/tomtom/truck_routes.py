"""Truck routes from TomTom's Calculate Route API, version 1: its newer "Orbis" routing has no truck mode."""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from weather_routing.failures import ProviderError
from weather_routing.geography.coordinates import GeoPoint
from weather_routing.routing.route_provider import DetourArea, RouteQuery
from weather_routing.routing.truck_route import TimedPath, TimingMark, TruckRoute

from .gateway import TomTomGateway, TomTomService

log = logging.getLogger(__name__)

TRUCK_SPEED_CAP_KMH = 109  # 68 mph: fleets commonly limit trucks to 66-70 mph (README "Assumptions" 6)
TRUCK = (("travelMode", "truck"), ("vehicleCommercial", "true"), ("vehicleMaxSpeed", str(TRUCK_SPEED_CAP_KMH)))
MEASURES_ALONG_ROUTE = ("distance", "travelTime")  # running totals, from which arrival times are worked out


class TomTomTruckRoutes:
    def __init__(self, gateway: TomTomGateway) -> None:
        self._gateway = gateway

    def request_routes(self, route_query: RouteQuery, time_limit_s: float) -> list[TruckRoute]:
        reply = self._gateway.get(TomTomService.ROUTING, _path(route_query), _params(route_query), time_limit_s)
        try:
            return [_truck_route(found_route) for found_route in reply.json()["routes"]]
        except (AttributeError, KeyError, TypeError, ValueError) as failure:
            log.error("Unusable TomTom route response: %s", failure)
            raise ProviderError("The routing service returned an unusable route.") from None


def _path(route_query: RouteQuery) -> str:
    waypoints = [_coordinates(route_query.trip_origin), _coordinates(route_query.trip_destination)]
    if route_query.through is not None:
        waypoints.insert(1, _circle(route_query.through))
    return f"/routing/1/calculateRoute/{':'.join(waypoints)}/json"


def _params(route_query: RouteQuery) -> list[tuple[str, str]]:
    query_pairs = [
        *TRUCK,
        ("departAt", _departure_parameter(route_query.departs_at)),
        ("maxAlternatives", str(route_query.alternatives_wanted)),
        *(("extendedRouteRepresentation", measure) for measure in MEASURES_ALONG_ROUTE),
    ]
    if route_query.through is not None:
        query_pairs.append(("avoid", "alreadyUsedRoads"))  # else it may be reached by an out-and-back detour
    if route_query.avoid_border_crossings:
        query_pairs.append(("avoid", "borderCrossings"))
    return query_pairs


def _coordinates(geo_point: GeoPoint) -> str:
    return f"{geo_point[0]:.6f},{geo_point[1]:.6f}"


def _circle(area: DetourArea) -> str:
    return f"circle({_coordinates(area.center)},{area.reach_m})"


def _departure_parameter(departs_at: datetime) -> str:
    """TomTom refuses departures in the past, so one that is due within a minute, or was, becomes "now"."""
    departure_utc = departs_at.astimezone(UTC)
    if departure_utc <= datetime.now(UTC) + timedelta(minutes=1):
        return "now"
    return departure_utc.strftime("%Y-%m-%dT%H:%M:%SZ")


def _truck_route(found_route: dict[str, Any]) -> TruckRoute:
    geo_points = [
        (float(vertex["latitude"]), float(vertex["longitude"]))
        for route_leg in found_route["legs"]
        for vertex in route_leg["points"]
    ]
    marks = [
        TimingMark(
            int(progress_entry["pointIndex"]),
            float(progress_entry["distanceInMeters"]),
            float(progress_entry["travelTimeInSeconds"]),
        )
        for progress_entry in found_route["progress"]
    ]
    stated_totals = found_route["summary"]
    return TruckRoute(
        path=TimedPath(geo_points, marks),
        road_length_m=float(stated_totals["lengthInMeters"]),
        duration_s=float(stated_totals["travelTimeInSeconds"]),
    )
