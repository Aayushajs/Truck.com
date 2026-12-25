"""Records what the original code answers to 5,000 generated inputs, for tests/recorded.

    .venv/bin/python -m verification.record_original_answers [--original DIR]

Only the original package is asked, never the current one, so the recorded answers are independent of
the code they test. Record again only to add cases: a rule that changes on purpose changes its answers.
"""

import argparse
import json
import random
from collections.abc import Callable

from verification.compare_with_original import CITIES, conditions, load_lb, moment, numbers, road, timings, variant
from verification.original_code import BACKEND, download_original, load, remove_download

FOLDER = BACKEND / "tests" / "recorded" / "answers"
Case = tuple[list, object]  # (inputs, the original code's answer)


def rounded(points: list) -> list[list[float]]:
    return [[round(lat, 5), round(lon, 5)] for lat, lon in points]


def weather_risk(rng: random.Random) -> Case:
    from planner.logic.risk import assess

    wind, _, rain, snow = conditions(rng)
    inputs = [wind, rain, snow, round(load_lb(rng), 1)]
    risk = assess(*inputs)
    return inputs, numbers(risk.wind, risk.rain, risk.snow, risk.load_rule_applied, risk.level)


def rain_total(rng: random.Random) -> Case:
    from planner.logic.risk import combine_rain

    inputs = [rng.choice([None, round(rng.uniform(0, 1.6), 3), rng.choice([0.01, 0.09, 0.1, 0.25, 1.0, 1.001])]) for _ in range(2)]
    return inputs, combine_rain(*inputs)


def forecast_hours(rng: random.Random) -> Case:
    from planner.logic.timeutil import iso_utc
    from planner.logic.weather import ForecastSeries

    when = moment(rng)
    wind_hour, totals_hour, _ = ForecastSeries({}).at_eta(when)
    return [when.isoformat()], [iso_utc(when), iso_utc(wind_hour), iso_utc(totals_hour)]


def city_match(rng: random.Random) -> Case:
    from planner.clients.tomtom import starts_with_typed

    name = rng.choice(CITIES)
    typed = rng.choice([name, name, rng.choice(CITIES), name.replace("Saint", "St."), name.replace("Mount", "mt")])
    typed = typed[: rng.randint(0, len(typed))]
    if rng.random() < 0.6:
        at = rng.randint(0, len(typed))
        typed = typed[:at] + rng.choice([" ", ",", ".", "'", "a", "S", "é", "-", ""]) + typed[at + rng.randint(0, 1) :]
    return [name, typed], starts_with_typed(name, typed)


def recommendation(rng: random.Random) -> Case:
    from planner.logic.ranking import RouteScore, rank_routes, recommend, summarize
    from planner.logic.risk import RiskLevel

    inputs, scores = [], []
    for route_id in rng.sample("ABC", rng.randint(1, 3)):
        choices = rng.choice([[None], [0, 4], [0, 1], [0, 1, 2, 3], [0, 1, 2, 3, 4, None]])
        levels = [rng.choice(choices) for _ in range(rng.randint(1, 8))]
        metres = [rng.choice([0.0, 10.0, 40_233.6, round(rng.uniform(0, 80_000), 1)]) for _ in levels]
        seconds = rng.choice([36_000.0, 36_000.4, round(rng.uniform(3_600, 90_000), 1)])
        inputs.append([route_id, levels, metres, seconds])
        scores.append(RouteScore(route_id, summarize([None if x is None else RiskLevel(x) for x in levels], metres), seconds))
    exposures = [list(vars(score.summary).values()) for score in scores]
    return inputs, [[r.route_id for r in rank_routes(scores)], list(recommend(scores).warnings), exposures]


def checkpoints(rng: random.Random) -> Case:
    from planner.logic.geo import cumulative_distances_m
    from planner.logic.sampling import ProgressPoint, RouteTrack, build_checkpoints

    points = rounded(road(rng, max_km=400, max_points=12))
    marks = [[i, round(m, 1), round(s, 1)] for i, m, s in timings(rng, points, cumulative_distances_m(points))]
    departure, interval = moment(rng), rng.choice([10, 25, 50])
    placed = build_checkpoints(RouteTrack(points, [ProgressPoint(*mark) for mark in marks]), departure, interval)
    return [points, marks, departure.isoformat(), interval], [[c.distance_m, *c.position, c.eta.isoformat(), c.coverage_m] for c in placed]


def line(rng: random.Random) -> Case:
    from planner.logic.geo import cumulative_distances_m, resample, simplify

    points = rounded(road(rng, max_km=60, max_points=25))
    spacing, tolerance = round(rng.uniform(2_000, 9_000), 1), rng.choice([15, 200, 2_000])
    return [points, spacing, tolerance], [cumulative_distances_m(points)[-1], resample(points, spacing), simplify(points, tolerance)]


def route_comparison(rng: random.Random) -> Case:
    from planner.logic.routes import RouteShape, is_distinct, retraced_m, via_candidates

    first = road(rng, max_km=rng.choice([5, 20, 60, 200]), max_points=40)
    if rng.random() < 0.6:  # drives back over its own road, close to it but not exactly on it
        turn = rng.randint(len(first) // 2, len(first))
        sway = rng.choice([0.0, 0.0008, 0.0016])
        first[turn:turn] = [(lat + rng.uniform(-sway, sway), lon + rng.uniform(-sway, sway)) for lat, lon in reversed(first[:turn])]
    routes = [rounded(first), rounded(variant(rng, first))]
    areas = [[*area.position, area.radius_m] for area in via_candidates(routes[0], routes)]
    return [routes], [is_distinct(RouteShape(routes[1]), [RouteShape(routes[0])]), retraced_m(routes[0]), areas]


def heatmap_grid(rng: random.Random) -> Case:
    from planner.logic.heatmap import choose_grid

    first = road(rng, max_km=rng.choice([700, 3_500]), max_points=25)
    routes, budget = [rounded(first), rounded(variant(rng, first))], rng.choice([2, 5, 20, 60])
    grid = choose_grid(routes, budget)
    return [routes, budget], [grid.cell_deg, grid.band_miles, [[*grid.bounds(i), *grid.point(i)] for i in range(len(grid.cells))]]


CASES: dict[Callable[[random.Random], Case], int] = {
    weather_risk: 1_600,
    rain_total: 300,
    forecast_hours: 700,
    city_match: 1_200,
    recommendation: 500,
    checkpoints: 220,
    line: 150,
    route_comparison: 190,
    heatmap_grid: 140,
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--original", help="a folder holding the original `planner` package; default: downloaded from GitHub")
    options = parser.parse_args()
    original_path = options.original or download_original()
    load(original_path)
    FOLDER.mkdir(exist_ok=True)
    for ask, count in CASES.items():
        rng, recorded = random.Random(f"recorded-{ask.__name__}"), {}
        while len(recorded) < count:  # every input once
            inputs, answer = ask(rng)
            recorded[json.dumps(inputs)] = json.dumps(answer)
        rows = ",\n".join(f"[{inputs}, {answer}]" for inputs, answer in recorded.items())
        (FOLDER / f"{ask.__name__}.json").write_text(f"[\n{rows}\n]\n", encoding="utf-8", newline="\n")
    if not options.original:
        remove_download(original_path)


if __name__ == "__main__":
    main()
