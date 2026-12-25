"""The requirements' rules for weather and load, as risk levels.

Two cases are not settled by the requirements' table. Its ranges touch, so rain of exactly 0.25 in/hr
is in two levels: the higher one counts. And its wind ranges are whole numbers, so 34.6 mph is between
two: a level lasts until the next one starts. The highest level starts above the table's last upper
bound, which itself still belongs to the level before.
"""

import math
from dataclasses import dataclass
from enum import IntEnum
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # needs Python 3.13, but only when types are checked
    from typing import TypeIs


class HazardLevel(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


@dataclass(frozen=True, slots=True)
class LevelStart:
    """Where a level starts: at `threshold` itself when `inclusive`, otherwise just above it."""

    level: HazardLevel
    threshold: float
    inclusive: bool = True

    def includes(self, measured: float) -> bool:
        return measured >= self.threshold if self.inclusive else measured > self.threshold


class HazardScale:
    """The levels one kind of weather reaches as it gets stronger. Below the first start it is Low."""

    def __init__(self, *worst_first: LevelStart) -> None:
        self._worst_first = worst_first

    def level_of(self, measured: float) -> HazardLevel:
        return next((start.level for start in self._worst_first if start.includes(measured)), HazardLevel.LOW)


WIND_SCALE_MPH = HazardScale(
    LevelStart(HazardLevel.NO_TRAVEL, 55),
    LevelStart(HazardLevel.SEVERE, 45),
    LevelStart(HazardLevel.HIGH, 35),
    LevelStart(HazardLevel.MODERATE, 25),
)
RAIN_SCALE_IN_HR = HazardScale(
    LevelStart(HazardLevel.NO_TRAVEL, 1.00, inclusive=False),
    LevelStart(HazardLevel.SEVERE, 0.50),
    LevelStart(HazardLevel.HIGH, 0.25),
    LevelStart(HazardLevel.MODERATE, 0.10),
)
SNOW_SCALE_IN_HR = HazardScale(
    LevelStart(HazardLevel.NO_TRAVEL, 3.0, inclusive=False),
    LevelStart(HazardLevel.SEVERE, 2.0),
    LevelStart(HazardLevel.HIGH, 1.0),
    LevelStart(HazardLevel.MODERATE, 0.5),
)

# The load rules: wind at this level becomes the worse one for loads heavier than the limit in pounds.
LOAD_RULES = {
    HazardLevel.SEVERE: (30_000, HazardLevel.NO_TRAVEL),  # 45 up to 55 mph
    HazardLevel.HIGH: (40_000, HazardLevel.SEVERE),  # 35 up to 45 mph
}


@dataclass(frozen=True, slots=True)
class WeatherRisk:
    wind: HazardLevel | None  # after the load rules
    rain: HazardLevel | None
    snow: HazardLevel | None
    raised_by_load: bool
    level: HazardLevel | None  # the worst of the three; None means "No data"


def rate_weather(
    sustained_wind_mph: float | None,
    rain_rate_in_hr: float | None,
    snow_rate_in_hr: float | None,
    load_weight_lb: float,
) -> WeatherRisk:
    """The risk at one place and hour is the worst of its wind (with the load rules), rain and snow.

    When one of them is unknown so is the risk, unless another is No Travel already: nothing is worse.
    """
    wind, raised_by_load = None, False
    if _is_known(sustained_wind_mph):
        wind, raised_by_load = rate_wind_with_load(sustained_wind_mph, load_weight_lb)
    rain = rate_rain(rain_rate_in_hr) if _is_known(rain_rate_in_hr) else None
    snow = rate_snow(snow_rate_in_hr) if _is_known(snow_rate_in_hr) else None

    ratings = [rating for rating in (wind, rain, snow) if rating is not None]
    worst = max(ratings, default=None)
    is_certain = len(ratings) == 3 or worst is HazardLevel.NO_TRAVEL
    return WeatherRisk(wind, rain, snow, raised_by_load, level=worst if is_certain else None)


def rate_wind_with_load(speed_mph: float, load_weight_lb: float) -> tuple[HazardLevel, bool]:
    """The level for this wind and load, and whether the load made it worse."""
    before_load = rate_wind(speed_mph)
    if before_load in LOAD_RULES:
        load_limit_lb, raised_level = LOAD_RULES[before_load]
        if load_weight_lb > load_limit_lb:
            return raised_level, True
    return before_load, False


def rate_wind(speed_mph: float) -> HazardLevel:
    """Sustained wind, before the load rules."""
    return WIND_SCALE_MPH.level_of(speed_mph)


def rate_rain(rate_in_hr: float) -> HazardLevel:
    """Liquid rain: rain plus showers."""
    return RAIN_SCALE_IN_HR.level_of(rate_in_hr)


def rate_snow(rate_in_hr: float) -> HazardLevel:
    return SNOW_SCALE_IN_HR.level_of(rate_in_hr)


def total_rain_in_hr(rain_in: float | None, showers_in: float | None) -> float | None:
    """Rain and showers together. Rounded to 0.001 inch, as precise as the forecast, because 0.01 + 0.09
    is 0.0999... in floating point and would miss the 0.10 threshold.

    If one part is unknown, so is the total, unless the other part alone means No Travel.
    """
    known_parts = [part for part in (rain_in, showers_in) if part is not None]
    if len(known_parts) == 2:
        return round(sum(known_parts), 3)
    is_decisive = bool(known_parts) and rate_rain(known_parts[0]) is HazardLevel.NO_TRAVEL
    return known_parts[0] if is_decisive else None


def _is_known(measured: float | None) -> "TypeIs[float]":
    return measured is not None and math.isfinite(measured)
