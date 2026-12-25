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


