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


