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


