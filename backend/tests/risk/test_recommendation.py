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


def test_then_fewest_high_miles():
    a = route("A", [(LOW, 100), (HIGH, 40)])
    b = route("B", [(MODERATE, 10), (HIGH, 20), (SEVERE, 0)])
    assert ids(order_by_preference([a, b])) == ["B", "A"]


def test_then_lowest_average_risk():
    a = route("A", [(LOW, 50), (MODERATE, 50)], hours=9)
    b = route("B", [(LOW, 80), (MODERATE, 20)], hours=12)
    assert ids(order_by_preference([a, b])) == ["B", "A"]


def test_then_shortest_travel_time():
    a = route("A", [(LOW, 100)], hours=12.5)
    b = route("B", [(LOW, 100)], hours=11.0)
    assert ids(order_by_preference([a, b])) == ["B", "A"]


def test_severe_miles_that_show_the_same_on_the_cards_tie():
    # 12.34 and 12.26 Severe miles both show as 12.3, so High miles decide.
    a = route("A", [(LOW, 100), (SEVERE, 12.26), (HIGH, 5)])
    b = route("B", [(LOW, 100), (SEVERE, 12.34), (HIGH, 1)])
    assert (a.exposure.severe_miles, b.exposure.severe_miles) == (12.3, 12.3)
    assert ids(order_by_preference([a, b])) == ["B", "A"]


def test_averages_that_show_the_same_on_the_cards_tie():
    # 0.496 and 0.504 both show as 0.50, so travel time decides.
    a = route("A", [(LOW, 50.4), (MODERATE, 49.6)], hours=12)
    b = route("B", [(LOW, 49.6), (MODERATE, 50.4)], hours=11)
    assert a.exposure.mean_risk == b.exposure.mean_risk == 0.5
    assert ids(order_by_preference([a, b])) == ["B", "A"]


def test_a_short_stretch_of_severe_or_high_still_counts():
    # 0.03 miles shows as 0.1, so the clean route wins even though it is slower.
    clean = route("A", [(LOW, 100.03)], hours=11)
    severe = route("B", [(LOW, 100), (SEVERE, 0.03)], hours=10)
    high = route("C", [(LOW, 100), (HIGH, 0.03)], hours=10)
    assert severe.exposure.severe_miles == 0.1 and high.exposure.high_miles == 0.1
    assert ids(order_by_preference([severe, high, clean])) == ["A", "C", "B"]


def test_travel_time_is_compared_to_the_second():
    a = route("A", [(LOW, 100)], hours=36000.4 / 3600)
    b = route("B", [(LOW, 100)], hours=36000.2 / 3600)
    assert ids(order_by_preference([b, a])) == ["A", "B"]  # both 36,000 s, so the route letter decides


def test_a_route_without_any_forecast_ranks_after_routes_with_data():
    unknown = route("A", [(None, 200)], hours=4)
    with_high = route("B", [(LOW, 199), (HIGH, 1)], hours=5)
    unsafe = route("C", [(LOW, 100), (NO_TRAVEL, 10)], hours=5)
    assert ids(order_by_preference([unknown, with_high, unsafe])) == ["B", "C", "A"]


def test_order_does_not_depend_on_input_order():
    routes = [
        route("A", [(LOW, 50), (MODERATE, 50)], hours=12),
        route("B", [(LOW, 50), (MODERATE, 50)], hours=11),
        route("C", [(LOW, 51), (MODERATE, 49)], hours=13),
    ]
    orders = {tuple(ids(order_by_preference(list(p)))) for p in permutations(routes)}
    assert orders == {("C", "B", "A")}


def test_recommendation_without_warnings_when_the_best_route_is_safe_and_forecast():
    result = recommend_route([route("A", [(LOW, 90), (NO_TRAVEL, 3)]), route("B", [(LOW, 90), (SEVERE, 7)])])
    assert result.route_letter == "B"
    assert result.cautions == ()


def test_when_every_route_has_no_travel_miles_the_least_bad_is_recommended_with_a_warning():
    routes = [route(name, [(LOW, 100), (NO_TRAVEL, miles)]) for name, miles in (("A", 30), ("B", 4), ("C", 9))]
    result = recommend_route(routes)
    assert result.route_letter == "B"
    assert result.cautions == (
        "Every route has No Travel conditions. Route B is the least bad option, but travel is not advised.",
    )


def test_a_single_unsafe_route_gets_its_own_warning():
    result = recommend_route([route("A", [(LOW, 100), (NO_TRAVEL, 5)])])
    assert result.cautions == ("Route A has No Travel conditions. Travel is not advised.",)


def test_missing_forecast_miles_on_the_recommended_route_are_flagged():
    result = recommend_route([route("A", [(LOW, 400), (None, 187.5)]), route("B", [(LOW, 500), (NO_TRAVEL, 20)])])
    assert result.route_letter == "A"
    assert result.cautions == ("No forecast for 187.5 mi of Route A; the risk there is unknown.",)


def test_no_forecast_for_any_route_is_flagged():
    result = recommend_route([route("A", [(None, 100)], hours=3), route("B", [(None, 100)], hours=2)])
    assert result.route_letter == "B"
    assert result.cautions == ("No forecast is available, so the weather risk is unknown.",)
    assert recommend_route([route("A", [(None, 100)])]).cautions == result.cautions


def test_an_unsafe_route_that_is_the_only_one_with_a_forecast_says_so():
    result = recommend_route([route("A", [(LOW, 100), (NO_TRAVEL, 5)]), route("B", [(None, 100)])])
    assert result.route_letter == "A"
    assert result.cautions == (
        "Route A has No Travel conditions, and there is no forecast for the other routes. Travel is not advised.",
    )


def test_unsafe_warning_is_limited_to_routes_with_a_forecast():
    routes = [
        route("A", [(LOW, 100), (NO_TRAVEL, 5)]),
        route("B", [(LOW, 100), (NO_TRAVEL, 9)]),
        route("C", [(None, 100)]),
    ]
    assert recommend_route(routes).cautions == (
        "Every route with forecast data has No Travel conditions. Route A is the least bad option, "
        "but travel is not advised.",
    )
