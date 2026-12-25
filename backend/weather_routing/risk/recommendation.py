"""Which route to take.

Routes are compared as the requirements say: Severe miles, then High miles, then average risk, then
travel time, each the lower the better. The requirements leave No Travel out; here its miles count
before everything else. A route without any forecast data comes last.
"""

import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from .route_exposure import RiskExposure


@dataclass(frozen=True, slots=True)
class RouteCandidate:
    route_letter: str
    exposure: RiskExposure
    duration_s: float


@dataclass(frozen=True, slots=True)
class RouteRecommendation:
    route_letters_by_rank: tuple[str, ...]  # best first
    cautions: tuple[str, ...]  # shown with the recommendation; empty when there is nothing to flag

    @property
    def route_letter(self) -> str:
        return self.route_letters_by_rank[0]


def recommend_route(contenders: Sequence[RouteCandidate]) -> RouteRecommendation:
    """The ranking, with warnings when even the best route is unsafe or partly unforecast."""
    if not contenders:
        raise ValueError("there must be a route to recommend")
    ranked = order_by_preference(contenders)
    return RouteRecommendation(
        route_letters_by_rank=tuple(contender.route_letter for contender in ranked),
        cautions=tuple(_warnings_about(ranked[0], contenders)),
    )


def order_by_preference(contenders: Iterable[RouteCandidate]) -> list[RouteCandidate]:
    return sorted(contenders, key=_preference)


def _preference(contender: RouteCandidate) -> tuple[bool, float, float, float, float, int, str]:
    exposure = contender.exposure
    return (
        not exposure.has_forecast,
        exposure.no_travel_miles,
        exposure.severe_miles,
        exposure.high_miles,
        math.inf if exposure.mean_risk is None else exposure.mean_risk,
        round(contender.duration_s),
        contender.route_letter,  # last resort, so the order never depends on input order
    )


def _warnings_about(top_candidate: RouteCandidate, contenders: Sequence[RouteCandidate]) -> list[str]:
    exposure = top_candidate.exposure
    if not exposure.has_forecast:  # then no route has forecast data
        return ["No forecast is available, so the weather risk is unknown."]
    cautions = []
    if exposure.is_unsafe:  # then every route with forecast data is unsafe
        cautions.append(_travel_not_advised(top_candidate, contenders))
    if exposure.no_data_miles > 0:
        cautions.append(
            f"No forecast for {exposure.no_data_miles:.1f} mi of Route {top_candidate.route_letter}; the risk there is unknown."
        )
    return cautions


def _travel_not_advised(top_candidate: RouteCandidate, contenders: Sequence[RouteCandidate]) -> str:
    forecast_count = sum(1 for contender in contenders if contender.exposure.has_forecast)
    if len(contenders) == 1:
        return f"Route {top_candidate.route_letter} has No Travel conditions. Travel is not advised."
    if forecast_count == 1:
        return (
            f"Route {top_candidate.route_letter} has No Travel conditions, and there is no forecast for the other "
            "routes. Travel is not advised."
        )
    routes_described = "Every route" if forecast_count == len(contenders) else "Every route with forecast data"
    return (
        f"{routes_described} has No Travel conditions. Route {top_candidate.route_letter} is the least bad option, "
        "but travel is not advised."
    )
