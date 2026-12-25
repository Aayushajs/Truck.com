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


def conditions(rng: random.Random) -> tuple:
    return (
        reading(rng, (25, 34.6, 35, 45, 55)),
        reading(rng, (30, 60)),
        reading(rng, (0.10, 0.25, 0.50, 1.00)),
        reading(rng, (0.5, 1.0, 2.0, 3.0)),
    )


def load_lb(rng: random.Random) -> float:
    return rng.choice([0, 30_000, 30_001, 40_000, 40_001, rng.uniform(0, 200_000)])


def road(rng: random.Random, max_km: float = 800, max_points: int = 300) -> list[tuple[float, float]]:
    """A wandering road, sometimes with repeated points, a spur driven out and back, or a loop."""
    lat, lon = rng.uniform(18, 60), rng.uniform(-125, -65)
    count = rng.randint(2, max_points)
    step = rng.uniform(1, max_km) / 111 / count
    heading, points = rng.uniform(0, 2 * math.pi), [(lat, lon)]
    for _ in range(count - 1):
        heading += rng.gauss(0, 0.15)
        if rng.random() > 0.03:
            lat, lon = lat + step * math.sin(heading), lon + step * math.cos(heading)
        points.append((lat, lon))
    if rng.random() < 0.3:
        at = rng.randrange(len(points))
        spur = points[max(0, at - rng.randint(1, 60)) : at]
        points[at:at] = [*reversed(spur), *spur]
    return points


def variant(rng: random.Random, points: list) -> list:
    """Another road between the same ends that leaves the first one for a while."""
    a, b = sorted(rng.sample(range(len(points) + 1), 2))
    side = rng.choice([0.002, 0.008, 0.012, 0.1, 0.6]) * rng.choice([-1, 1])
    return [(p[0] + side, p[1]) if a <= i < b else p for i, p in enumerate(points)]


def timings(rng: random.Random, points: list, distances: list[float]) -> list[tuple[int, float, float]]:
    """Progress entries at some points, with stated distances a little off the measured ones."""
    inner = sorted(rng.sample(range(1, len(points) - 1), rng.randint(0, min(8, len(points) - 2)))) if len(points) > 2 else []
    entries, last, stated, elapsed = [(0, 0.0, 0.0)], 0, 0.0, 0.0
    for i in [*inner, len(points) - 1]:
        gap = distances[i] - distances[last]
        stated, elapsed, last = stated + gap * rng.uniform(0.98, 1.04), elapsed + gap / rng.uniform(12, 30), i
        entries.append((i, stated, elapsed))
    return entries


