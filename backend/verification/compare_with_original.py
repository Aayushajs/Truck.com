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


def moment(rng: random.Random) -> datetime:
    zone = timezone(timedelta(minutes=rng.choice([-600, -300, 0, 330, 345, 765])))
    when = START + timedelta(seconds=rng.randrange(-10**7, 10**7), microseconds=rng.choice([0, 999_999]))
    return (when.replace(minute=rng.choice([0, 30]), second=0) if rng.random() < 0.3 else when).astimezone(zone)


# Comparisons


def weather_risk(rng: random.Random) -> None:
    from planner.logic import risk as old
    from weather_routing.risk import weather_risk as new

    wind, _, rain, snow = conditions(rng)
    load = load_lb(rng)
    a, b = old.assess(wind, rain, snow, load), new.rate_weather(wind, rain, snow, load)
    same(numbers(a.wind, a.rain, a.snow, a.load_rule_applied, a.level), numbers(b.wind, b.rain, b.snow, b.raised_by_load, b.level), f"{wind, rain, snow, load}")
    showers = reading(rng, (0.1, 0.25, 1.0))
    if not any(v is not None and not math.isfinite(v) for v in (rain, showers)):
        same(old.combine_rain(rain, showers), new.total_rain_in_hr(rain, showers))


def forecast_hours(rng: random.Random) -> None:
    from planner.logic import timeutil as old
    from planner.logic.weather import ForecastSeries, forecast_point
    from weather_routing.weather import forecast_hours as new
    from weather_routing.weather.hourly_forecast import HourlyForecast, forecast_location
    from weather_routing.web.trip_plan_json import utc_timestamp

    when = moment(rng)
    same(old.iso_utc(when), utc_timestamp(when))
    first = int(old.floor_hour(when).timestamp())
    times = [first + 3600 * h for h in range(-1, 3) if rng.random() < 0.8]
    rows = [(*conditions(rng)[:2], *(rng.choice([None, 0.0, 0.05, 1.2]) for _ in range(3))) for _ in times]
    columns = [list(column) for column in zip(*rows)] if rows else [[]] * 5
    old_wind, old_totals, met = ForecastSeries.from_hourly(times, *columns).at_eta(when)
    hours = new.ForecastHours.for_moment(when)
    now_met = HourlyForecast.from_columns(times, *columns).conditions_during(hours)
    same([old_wind, old_totals], [hours.sustained_wind_hour, hours.hourly_totals_hour])
    same([met.wind_mph, met.gust_mph, met.rain_in_hr, met.snow_in_hr], [now_met.sustained_wind_mph, now_met.peak_gust_mph, now_met.rain_rate_in_hr, now_met.snow_rate_in_hr])
    point = (rng.uniform(-60, 60), rng.uniform(-180, 180))
    same(forecast_point(point), forecast_location(point))


CITIES = ["Saint Louis, MO", "St. Louis, MO", "Denver, CO", "Denver City, TX", "Montréal, QC, Canada", "O'Fallon, MO", "Fort Worth, TX", "Washington, DC", "Coeur d'Alene, ID", "Mount Vernon, WA", "Sainte-Foy, QC, Canada", "Billings, MT", "Mexico City, CDMX", "Winston-Salem, NC", ", Canada", "X"]


def city_names(rng: random.Random) -> None:
    from planner.clients import tomtom as old
    from weather_routing.integrations.tomtom import place_directory as new
    from weather_routing.places.city_suggestions import name_starts_with

    name = rng.choice(CITIES)
    typed = rng.choice([name, rng.choice(CITIES), name.replace("Saint", "St."), name.replace("Fort", "ft"), name.replace("'", "\u2019")])
    typed = typed[: rng.randint(0, len(typed))]
    for _ in range(rng.choice([0, 0, 1, 2])):
        at = rng.randint(0, len(typed))
        typed = typed[:at] + rng.choice([" ", ",", ".", "'", "a", "S", "é", "-", ""]) + typed[at + rng.randint(0, 1) :]
    same(old.starts_with_typed(name, typed), name_starts_with(name, typed), f"{name!r} typed {typed!r}")
    code, country = rng.choice([("US", "United States"), ("CA", "Canada"), ("MX", "Mexico"), ("USA", "United States"), (None, None)])
    address = {"freeformAddress": rng.choice([name, "Toronto ON", "Paris ON", "", None]), "countryCode": code, "country": country, "countrySubdivision": rng.choice(["MO", "ON", "CO", None]), "countrySubdivisionName": rng.choice(["Missouri", "Ontario", "CO", None])}
    for fallback in ("", typed):
        displayed = old._place_name(address, fallback)
        same(displayed, new._displayed_name(address, fallback))
        same(old._spellings(address, displayed), new._other_spellings(address, displayed))


def recommendation(rng: random.Random) -> None:
    from planner.logic import ranking as old
    from planner.logic.risk import RiskLevel
    from weather_routing.risk import recommendation as new
    from weather_routing.risk.route_exposure import measure_exposure
    from weather_routing.risk.weather_risk import HazardLevel

    olds, news = [], []
    for route_id in rng.sample("ABC", rng.randint(1, 3)):
        choices = rng.choice([[None], [0, 4], [0, 1], [0, 1, 2, 3], [0, 1, 2, 3, 4, None]])
        levels = [rng.choice(choices) for _ in range(rng.randint(1, 12))]
        metres = [rng.choice([0.0, 10.0, 40_233.6, rng.uniform(0, 80_000)]) for _ in levels]
        seconds = rng.choice([36_000.0, 36_000.4, rng.uniform(3_600, 90_000)])
        a = old.summarize([None if level is None else RiskLevel(level) for level in levels], metres)
        b = measure_exposure((None if level is None else HazardLevel(level), m) for level, m in zip(levels, metres))
        same(list(vars(a).values()), list(astuple(b)))
        olds.append(old.RouteScore(route_id, a, seconds))
        news.append(new.RouteCandidate(route_id, b, seconds))
    a, b = old.recommend(olds), new.recommend_route(news)
    same([a.route_id, a.warnings, *(r.route_id for r in old.rank_routes(olds))], [b.route_letter, b.cautions, *b.route_letters_by_rank])


def lines(rng: random.Random) -> None:
    from planner.logic import geo as old
    from weather_routing.geography.polyline import Polyline, simplified

    points = road(rng)
    line = Polyline(points)
    distances = old.cumulative_distances_m(points)
    same(distances, line.offsets_m)
    same(old.resample(points, spacing := rng.uniform(300, 5_000)), line.sampled_every(spacing))
    same(old.interpolate(points, distances, at := rng.uniform(-10, distances[-1] + 10)), line.point_at(at))
    same(old.simplify(points, tolerance := rng.choice([1, 15, 200])), simplified(points, tolerance))


def route_comparison(rng: random.Random) -> None:
    from planner.logic import routes as old
    from weather_routing.geography.polyline import Polyline
    from weather_routing.routing.backtracking import longest_backtrack_m
    from weather_routing.routing.detour_areas import detour_areas
    from weather_routing.routing.route_overlap import RouteFootprint

    main = road(rng, max_km=rng.choice([5, 60, 200]), max_points=150)
    others = [variant(rng, main) for _ in range(rng.randint(1, 2))]
    same(
        old.is_distinct(old.RouteShape(main), [old.RouteShape(o) for o in others]),
        RouteFootprint(Polyline(main)).is_distinct_from([RouteFootprint(Polyline(o)) for o in others]),
    )
    same(old.retraced_m(main), longest_backtrack_m(Polyline(main)))
    same(
        [(c.position, c.radius_m) for c in old.via_candidates(main, [main, *others])],
        [(a.center, a.reach_m) for a in detour_areas(Polyline(main), [Polyline(p) for p in (main, *others)])],
    )


def checkpoints(rng: random.Random) -> None:
    from planner.logic import sampling as old
    from weather_routing.planning.placed_checkpoints import place_checkpoints
    from weather_routing.routing.truck_route import TimedPath, TimingMark
    from planner.logic.geo import cumulative_distances_m

    points = road(rng, max_points=60)
    entries = timings(rng, points, cumulative_distances_m(points))
    track = old.RouteTrack(points, [old.ProgressPoint(*e) for e in entries])
    path = TimedPath(points, [TimingMark(*e) for e in entries])
    departure, interval = moment(rng), rng.choice([10, 25, 50])
    same(
        [(c.distance_m, c.position, c.eta, c.coverage_m) for c in old.build_checkpoints(track, departure, interval)],
        [(c.along_m, c.position, c.arrives_at, c.covered_m) for c in place_checkpoints(path, departure, interval)],
    )


def heatmaps(rng: random.Random) -> None:
    from planner.logic import heatmap as old
    from planner.logic.weather import ForecastSeries
    from weather_routing.geography.polyline import Polyline
    from weather_routing.planning import risk_heatmap as new
    from weather_routing.planning.heatmap_grid import finest_affordable_grid
    from weather_routing.weather.hourly_forecast import HourlyForecast

    main = road(rng, max_km=1_500, max_points=80)
    routes = [main, *(variant(rng, main) for _ in range(rng.randint(0, 2)))]
    budget = rng.choice([5, 20, 80, 150, 250])
    a, b = old.choose_grid(routes, budget), finest_affordable_grid([Polyline(r) for r in routes], budget)
    same((a.cell_deg, a.band_miles), (b.cell_size_deg, b.band_width_miles))
    same([(a.bounds(i), a.point(i)) for i in range(len(a.cells))], [((c.west, c.south, c.east, c.north), c.forecast_point) for c in b.grid_cells])
    departure = moment(rng)
    hours = old.frame_hours(departure)
    same(hours, new.slider_hours(departure))
    times = [int(hours[0].timestamp()) + 3600 * h for h in range(rng.choice([10, 50]))]
    columns = [[rng.choice([0.0, 0.3, 26.0, 47.0, None]) for _ in times] for _ in range(5)]
    levels = old.frame_levels([ForecastSeries.from_hourly(times, *columns)], hours, load := load_lb(rng))
    current = new.rate_cells([HourlyForecast.from_columns(times, *columns)], hours, load)
    same(levels, [[None if level is None else int(level) for level in row] for row in current])


