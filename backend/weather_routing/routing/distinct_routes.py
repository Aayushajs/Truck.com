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


@dataclass(frozen=True, slots=True)
class LetteredRoute:
    route_letter: str
    found_by: RouteSource
    route: TruckRoute


@dataclass(frozen=True, slots=True)
class DistinctRoutes:
    options: list[LetteredRoute]
    cautions: list[str]


@dataclass
class _Shortlist:
    """The distinct routes found so far, lettered in the order they were accepted."""

    options: list[LetteredRoute] = field(default_factory=list)
    footprints: list[RouteFootprint] = field(default_factory=list)

    @property
    def missing(self) -> int:
        return len(ROUTE_LETTERS) - len(self.options)

    @property
    def fastest(self) -> TruckRoute:
        return self.options[0].route  # the routing service's best route comes first

    def accept_if_distinct(self, found_route: TruckRoute, footprint: RouteFootprint, found_by: RouteSource) -> bool:
        if self.missing == 0 or not footprint.is_distinct_from(self.footprints):
            return False
        self.options.append(LetteredRoute(ROUTE_LETTERS[len(self.options)], found_by, found_route))
        self.footprints.append(footprint)
        return True


@dataclass(frozen=True, slots=True)
class _ComparedRoute:
    route: TruckRoute
    footprint: RouteFootprint


class DistinctRouteSearch:
    """One trip's search. `started_at` is the `read_clock()` reading when the trip request started."""

    def __init__(
        self,
        provider: TruckRouteProvider,
        trip_origin: LocatedPlace,
        trip_destination: LocatedPlace,
        departs_at: datetime,
        started_at: float,
        read_clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._provider = provider
        self._query = RouteQuery(trip_origin.position, trip_destination.position, departs_at)
        self._stays_in_one_country = (
            bool(trip_origin.country_iso) and trip_origin.country_iso == trip_destination.country_iso
        )
        self._started_at = started_at
        self._read_clock = read_clock
        self._shortlist = _Shortlist()
        self._cautions: list[str] = []

    def run(self) -> DistinctRoutes:
        truck_routes = self._ask_with_alternatives()
        # A long trip's first answer can come after the 14 s; its detour search then still gets two rounds.
        search_until = max(self._started_at + DETOUR_DEADLINE_S, self._read_clock() + DETOUR_TIME_AFTER_FIRST_ANSWER_S)
        if not truck_routes:
            raise ProviderError("The routing service returned no route.")
        for found_route in truck_routes:
            if self._shortlist.missing:
                self._shortlist.accept_if_distinct(found_route, RouteFootprint(found_route.line), RouteSource.TOMTOM)
        if self._shortlist.missing:
            self._add_detours(search_until)
        return DistinctRoutes(self._shortlist.options, self._cautions)

    def _ask_with_alternatives(self) -> list[TruckRoute]:
        try:
            return self._provider.request_routes(replace(self._query, alternatives_wanted=2), ALTERNATIVES_TIMEOUT_S)
        except ProviderTimeout:
            self._cautions.append("TomTom could not compute alternative routes in time.")
            return self._provider.request_routes(self._query, SINGLE_ROUTE_TIMEOUT_S)

    def _add_detours(self, search_until: float) -> None:
        slower_routes: list[_ComparedRoute] = []
        ran_out_of_time = self._try_detour_areas(search_until, slower_routes)
        self._fill_up_with(slower_routes)
        if self._shortlist.missing:
            found_count = len(self._shortlist.options)
            shortage = f"Only {found_count} distinct route{'s' if found_count > 1 else ''} could be found"
            self._cautions.append(f"{shortage} within the time limit." if ran_out_of_time else f"{shortage}.")

    def _try_detour_areas(self, search_until: float, slower_routes: list[_ComparedRoute]) -> bool:
        """Asks for detours in rounds until there are enough routes. Distinct routes that are much slower
        than the fastest one go to `slower_routes`. Returns whether time ran out first."""
        shortlist = self._shortlist
        untried = detour_areas(shortlist.fastest.line, [option.route.line for option in shortlist.options])
        while shortlist.missing and untried:
            time_left = search_until - self._read_clock()
            if time_left < SHORTEST_ROUND_S:
                return True
            round_size = min(DETOURS_PER_ROUND_LIMIT, 2 * shortlist.missing)
            this_round, untried = untried[:round_size], untried[round_size:]
            for found_route in self._request_detours(this_round, time_left - ROUTE_CHECK_RESERVE_S):
                if not backtracks(found_route.line):
                    self._sort_in(_ComparedRoute(found_route, RouteFootprint(found_route.line)), slower_routes)
        return False

    def _sort_in(self, detour: _ComparedRoute, slower_routes: list[_ComparedRoute]) -> None:
        shortlist = self._shortlist
        if detour.route.duration_s <= ACCEPTABLE_SLOWDOWN * shortlist.fastest.duration_s:
            shortlist.accept_if_distinct(detour.route, detour.footprint, RouteSource.VIA_POINT)
        elif detour.footprint.is_distinct_from(
            [*shortlist.footprints, *(slower.footprint for slower in slower_routes)]
        ):
            slower_routes.append(detour)

    def _fill_up_with(self, slower_routes: list[_ComparedRoute]) -> None:
        shortlist = self._shortlist
        for slower in sorted(slower_routes, key=lambda candidate: candidate.route.duration_s):
            if shortlist.accept_if_distinct(slower.route, slower.footprint, RouteSource.VIA_POINT):
                slowdown = slower.route.duration_s / shortlist.fastest.duration_s
                self._cautions.append(
                    f"Route {shortlist.options[-1].route_letter} takes {slowdown:.1f} times as long as the fastest route; "
                    "no quicker distinct route was found."
                )

    def _request_detours(self, areas: Sequence[DetourArea], time_limit_s: float) -> list[TruckRoute]:
        """The routes through these areas, requested in parallel; areas whose request failed are left out."""

        def request_detour(area: DetourArea) -> TruckRoute | None:
            route_query = replace(self._query, through=area, avoid_border_crossings=self._stays_in_one_country)
            try:
                truck_routes = self._provider.request_routes(route_query, time_limit_s)
            except TripPlanningError as failure:
                log.info("No route through a detour area: %s", failure.message)
                return None
            except Exception:  # one broken detour must not fail the whole trip
                log.exception("A route request through a detour area failed")
                return None
            return truck_routes[0] if truck_routes else None

        with ThreadPoolExecutor(max_workers=len(areas)) as executor:
            return [found_route for found_route in executor.map(request_detour, areas) if found_route is not None]
