"""Route summaries and the recommendation order (README "Assumptions" 9-11)."""

from itertools import permutations

from weather_routing.geography.coordinates import METERS_IN_MILE
from weather_routing.risk.recommendation import RouteCandidate, order_by_preference, recommend_route
from weather_routing.risk.route_exposure import measure_exposure
from weather_routing.risk.weather_risk import HazardLevel

MI = METERS_IN_MILE
LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = list(HazardLevel)


def route(route_letter: str, stretches: list[tuple[HazardLevel | None, float]], hours: float = 10.0) -> RouteCandidate:
    """A route made of (risk level or None, miles) stretches, as its checkpoints would cover it."""
    exposure = measure_exposure((level, miles * MI) for level, miles in stretches)
    return RouteCandidate(route_letter=route_letter, exposure=exposure, duration_s=hours * 3600)


def ids(routes):
    return [r.route_letter for r in routes]


def test_summary_counts_miles_per_level_and_a_mile_weighted_average():
    exposure = route("A", [(LOW, 10), (MODERATE, 20), (HIGH, 10), (None, 5), (SEVERE, 5)]).exposure
    assert (exposure.low_miles, exposure.moderate_miles, exposure.high_miles, exposure.severe_miles) == (
        10.0,
        20.0,
        10.0,
        5.0,
    )
    assert (exposure.no_travel_miles, exposure.no_data_miles) == (0.0, 5.0)
    # (0*10 + 1*20 + 2*10 + 3*5) / 45 miles with data; the 5 miles without data are left out.
    assert exposure.mean_risk == 1.22
    assert exposure.has_forecast and not exposure.is_unsafe


def test_any_no_travel_makes_a_route_unsafe_even_when_it_rounds_to_zero():
    exposure = route("A", [(LOW, 100), (NO_TRAVEL, 0.02)]).exposure
    assert exposure.no_travel_miles == 0.1  # never shown as 0.0
    assert exposure.is_unsafe


def test_average_is_unknown_when_no_mile_has_forecast():
    exposure = route("A", [(None, 5), (None, 5)]).exposure
    assert exposure.mean_risk is None and not exposure.has_forecast
    assert exposure.no_data_miles == 10.0


def test_fewest_no_travel_miles_comes_first():
    a = route("A", [(LOW, 100), (NO_TRAVEL, 5)])
    b = route("B", [(LOW, 50), (SEVERE, 50), (HIGH, 80)])
    assert ids(order_by_preference([a, b])) == ["B", "A"]


def test_then_fewest_severe_miles():
    a = route("A", [(LOW, 100), (SEVERE, 12)])
    b = route("B", [(LOW, 10), (SEVERE, 3), (HIGH, 90)])
    assert ids(order_by_preference([a, b])) == ["B", "A"]


