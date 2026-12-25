"""Up to three distinct truck routes: the routing service's own, plus routes through detour areas
beside the fastest route when it returns fewer than three (README "Assumptions" 12-15).

The detour search has a time budget: it may run until 14 seconds after the trip request started, or
until 12 seconds after the first answer, whichever is later. Long trips need the second: coast to
coast, TomTom takes 10 to 17 seconds to answer with alternatives and about 5 seconds per detour
request. When time runs out the search returns fewer routes, with a warning.
"""

import logging
import time
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from datetime import datetime
from enum import StrEnum

from weather_routing.failures import ProviderError, ProviderTimeout, TripPlanningError
from weather_routing.places.place_directory import LocatedPlace

from .backtracking import backtracks
from .detour_areas import detour_areas
from .route_overlap import RouteFootprint
from .route_provider import DetourArea, RouteQuery, TruckRouteProvider
from .truck_route import TruckRoute

log = logging.getLogger(__name__)

ROUTE_LETTERS = "ABC"
ALTERNATIVES_TIMEOUT_S = (
    15.0  # coast to coast TomTom took 10-17 s, once timing out (a timeout counts the wait for each read)
)
SINGLE_ROUTE_TIMEOUT_S = 6.0  # without alternatives TomTom answers in 1.5-5 s
DETOUR_DEADLINE_S = 14.0  # measured from the start of the trip request
DETOUR_TIME_AFTER_FIRST_ANSWER_S = 12.0  # two rounds of detour requests on long trips, where each takes about 5 s
SHORTEST_ROUND_S = 3.0  # a detour request takes 1.5-4 s, about 5 s coast to coast
ROUTE_CHECK_RESERVE_S = 1.0  # time kept back from each round to check the routes it returns
DETOURS_PER_ROUND_LIMIT = 4  # TomTom's free tier allows 5 requests a second
ACCEPTABLE_SLOWDOWN = 1.5  # slower detours are used only when nothing quicker is found


class RouteSource(StrEnum):
    TOMTOM = "tomtom"  # one of the routing service's own routes
    VIA_POINT = "via_point"  # a route through a detour area


