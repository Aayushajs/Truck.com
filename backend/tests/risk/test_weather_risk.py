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


def test_wind_between_the_tables_whole_number_ranges_goes_to_the_level_it_has_reached():
    # 34.6 mph is in neither 25-34 nor 35-44 in the original table.
    assert rate_wind(34.6) is MODERATE
    assert rate_wind(44.5) is HIGH
    assert rate_wind(54.99) is SEVERE


@pytest.mark.parametrize(
    ("in_hr", "expected"),
    [
        (0.0, LOW),
        (0.099, LOW),
        (0.10, MODERATE),  # Moderate 0.10 up to 0.25
        (0.249, MODERATE),
        (0.25, HIGH),  # in both Moderate and High -> High
        (0.499, HIGH),
        (0.50, SEVERE),  # in both High and Severe -> Severe
        (0.999, SEVERE),
        (1.00, SEVERE),  # Severe 0.50 to 1.00 includes 1.00
        (1.001, NO_TRAVEL),  # No Travel above 1.00
        (2.5, NO_TRAVEL),
    ],
)
def test_rain_levels(in_hr, expected):
    assert rate_rain(in_hr) is expected


@pytest.mark.parametrize(
    ("in_hr", "expected"),
    [
        (0.0, LOW),
        (0.499, LOW),
        (0.5, MODERATE),  # Moderate 0.5 up to 1.0
        (0.999, MODERATE),
        (1.0, HIGH),  # in both Moderate and High -> High
        (1.999, HIGH),
        (2.0, SEVERE),  # in both High and Severe -> Severe
        (2.999, SEVERE),
        (3.0, SEVERE),  # Severe 2.0 to 3.0 includes 3.0
        (3.001, NO_TRAVEL),  # No Travel above 3.0
    ],
)
def test_snow_levels(in_hr, expected):
    assert rate_snow(in_hr) is expected


