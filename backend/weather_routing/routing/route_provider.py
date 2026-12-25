"""What planning needs from a truck routing service, without its request format."""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from weather_routing.geography.coordinates import GeoPoint

from .truck_route import TruckRoute


@dataclass(frozen=True, slots=True)
class DetourArea:
    """A circle the route must pass through somewhere, without stopping."""

    center: GeoPoint
    reach_m: int


@dataclass(frozen=True, slots=True)
class RouteQuery:
    trip_origin: GeoPoint
    trip_destination: GeoPoint
    departs_at: datetime
    alternatives_wanted: int = 0
    through: DetourArea | None = None  # such a route must not reach the area by an out-and-back detour
    avoid_border_crossings: bool = False


class TruckRouteProvider(Protocol):
    def request_routes(self, route_query: RouteQuery, time_limit_s: float) -> list[TruckRoute]:
        """Truck routes answering the query, best first."""
        ...
