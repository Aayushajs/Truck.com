"""How many miles of a route meet each risk level.

Values are kept exactly as the route cards show them (miles to 0.1, average risk to 0.01), so the
ranking built on them can always be read off the cards.
"""

from collections.abc import Iterable
from dataclasses import dataclass

from weather_routing.geography.coordinates import METERS_IN_MILE

from .weather_risk import HazardLevel


@dataclass(frozen=True, slots=True)
class RiskExposure:
    """How many miles of a route lie at each risk level, rounded as the page shows them."""

    low_miles: float
    moderate_miles: float
    high_miles: float
    severe_miles: float
    no_travel_miles: float
    no_data_miles: float
    mean_risk: float | None  # mile-weighted, Low=0 ... No Travel=4, to 0.01; None if no mile has data

    @property
    def is_unsafe(self) -> bool:
        return self.no_travel_miles > 0

    @property
    def has_forecast(self) -> bool:
        return self.mean_risk is not None


def measure_exposure(stretches: Iterable[tuple[HazardLevel | None, float]]) -> RiskExposure:
    """The exposure of a route made of (risk level, metres) stretches. Miles without forecast data
    (level None) are counted separately and left out of the average."""
    miles_at_level = [0.0] * len(HazardLevel)
    no_data_miles = 0.0
    for hazard, road_length_m in stretches:
        if hazard is None:
            no_data_miles += road_length_m / METERS_IN_MILE
        else:
            miles_at_level[hazard] += road_length_m / METERS_IN_MILE
    forecast_miles = sum(miles_at_level)
    weighted_miles = sum(hazard * miles for hazard, miles in enumerate(miles_at_level))
    low_total, moderate_total, high_total, severe_total, no_travel_total = (
        displayed_miles(miles) for miles in miles_at_level
    )
    return RiskExposure(
        low_miles=low_total,
        moderate_miles=moderate_total,
        high_miles=high_total,
        severe_miles=severe_total,
        no_travel_miles=no_travel_total,
        no_data_miles=displayed_miles(no_data_miles),
        mean_risk=round(weighted_miles / forecast_miles, 2) if forecast_miles > 0 else None,
    )


def displayed_miles(miles: float) -> float:
    """Rounded to 0.1 mile, but never down to 0.0: even a short stretch of bad weather must show."""
    return max(round(miles, 1), 0.1) if miles > 0 else 0.0
