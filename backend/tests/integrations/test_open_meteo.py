"""Open-Meteo: batched requests, the per-day cache, units, missing data and rate limits."""

import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs

import pytest
import requests
import responses
from responses.registries import OrderedRegistry

from tests.fakes import NOW, answer_open_meteo, open_meteo_json
from weather_routing.failures import ProviderBusy, ProviderError
from weather_routing.integrations.open_meteo.forecast_api import FORECAST_ENDPOINT, OpenMeteoForecastApi
from weather_routing.integrations.open_meteo.forecast_provider import OpenMeteoForecastProvider

POINTS = [(32.78, -96.8), (35.22, -101.84), (39.74, -104.98)]
START = datetime(2026, 10, 25, 14, tzinfo=UTC)
END = datetime(2026, 10, 27, 14, tzinfo=UTC)


def provider(current_time: datetime = NOW, waits: list[float] | None = None, **options) -> OpenMeteoForecastProvider:
    """A provider at `now` that records its waits in `waits` instead of sleeping."""
    record = waits.append if waits is not None else lambda _seconds: None
    api = OpenMeteoForecastApi(current_time=lambda: current_time)
    return OpenMeteoForecastProvider(api, current_time=lambda: current_time, pause=record, **options)


def form_of(call) -> dict[str, str]:
    return {key: values[0] for key, values in parse_qs(call.request.body).items()}


def batch_sizes() -> list[int]:
    return [len(form_of(call)["latitude"].split(",")) for call in responses.calls]


@responses.activate
def test_forecasts_for_many_places_come_from_one_request():
    answer_open_meteo(lambda t: (30.0 if t == int(START.timestamp()) else 8.0, 40.0, 0.01, 0.09, 0.0))
    forecasts = provider().hourly_forecasts(POINTS, START, END)
    assert len(responses.calls) == 1
    form = form_of(responses.calls[0])
    assert form["latitude"] == "32.78,35.22,39.74"
    assert form["longitude"] == "-96.80,-101.84,-104.98"
    assert form["hourly"] == "wind_speed_10m,wind_gusts_10m,rain,showers,snowfall"
    assert (form["wind_speed_unit"], form["precipitation_unit"]) == ("mph", "inch")
    assert (form["timezone"], form["timeformat"]) == ("GMT", "unixtime")
    assert (form["start_date"], form["end_date"]) == ("2026-10-25", "2026-10-27")
    weather = forecasts[POINTS[1]].stamped(START)
    assert (
        weather is not None and weather.sustained_wind_mph == 30.0 and weather.rain_rate_in_hr == 0.1
    )  # rain + showers
    later = forecasts[POINTS[1]].stamped(START + timedelta(hours=1))
    assert later is not None and later.sustained_wind_mph == 8.0


