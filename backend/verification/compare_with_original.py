"""Gives the original and the current code the same random inputs and requires exactly equal results.

    .venv/bin/python -m verification.compare_with_original [--scale 1.0] [--seed 2026] [--original DIR]

Each comparison runs in its own process with its own seed; a failure prints the seed and case number
that reproduce it. Exits with 1 if anything differs.
"""

import argparse
import math
import random
import sys
import time
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import astuple
from datetime import UTC, datetime, timedelta, timezone

from verification.original_code import download_original, load, remove_download

Comparison = Callable[..., None]  # called with a random.Random
START = datetime(2026, 10, 25, tzinfo=UTC)


def same(old, new, what: str = "") -> None:
    assert repr(old) == repr(new), f"{what}: original {old!r:.300} != current {new!r:.300}"


def numbers(*levels: int | None) -> list[int | None]:
    """Levels without their enum: the two versions name it differently."""
    return [None if level is None else int(level) for level in levels]


# Random inputs


def reading(rng: random.Random, edges: tuple[float, ...]) -> float | None:
    """A forecast value: often a threshold or right beside one, sometimes missing."""
    pick = rng.random()
    if pick < 0.12:
        return rng.choice([None, math.nan, math.inf])
    if pick < 0.6:
        return rng.choice(edges) + rng.choice([0.0, 0.0, 0.001, -0.001, 0.1, -0.1])
    return rng.uniform(0, edges[-1] * 1.5)


