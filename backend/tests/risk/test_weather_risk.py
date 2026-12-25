"""Risk classification: every boundary in the risk table, the load rules, and how they combine.

Ranges (README "Assumptions"): "A up to B" includes A but not B; "A to B" includes both;
a value that falls in two levels goes to the higher one.
"""

import math

import pytest

from weather_routing.risk.weather_risk import (
    HazardLevel,
    rate_rain,
    rate_snow,
    rate_weather,
    rate_wind,
    rate_wind_with_load,
    total_rain_in_hr,
)

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = (
    HazardLevel.LOW,
    HazardLevel.MODERATE,
    HazardLevel.HIGH,
    HazardLevel.SEVERE,
    HazardLevel.NO_TRAVEL,
)


@pytest.mark.parametrize(
    ("mph", "expected"),
    [
        (0.0, LOW),
        (24.9, LOW),
        (25.0, MODERATE),  # Moderate 25 up to 35
        (34.9, MODERATE),
        (35.0, HIGH),  # High 35 up to 45
        (44.9, HIGH),
        (45.0, SEVERE),  # Severe 45 up to 55
        (54.9, SEVERE),
        (55.0, NO_TRAVEL),  # No Travel 55 and above
        (80.0, NO_TRAVEL),
    ],
)
def test_wind_levels(mph, expected):
    assert rate_wind(mph) is expected


