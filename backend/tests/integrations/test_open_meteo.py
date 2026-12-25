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


@responses.activate
def test_a_single_place_is_answered_with_an_object_instead_of_a_list():
    answer_open_meteo()
    forecasts = provider().hourly_forecasts(POINTS[:1], START, END)
    assert forecasts[POINTS[0]].stamped(END) is not None


@responses.activate
def test_forecasts_are_cached_per_place_and_day():
    answer_open_meteo()
    provider().hourly_forecasts(POINTS, START, END)
    provider().hourly_forecasts(POINTS, START, END)
    assert len(responses.calls) == 1  # the second time everything came from the cache
    new_point = (40.0, -100.0)
    provider().hourly_forecasts([*POINTS, new_point], START, END)
    assert len(responses.calls) == 2
    assert form_of(responses.calls[1])["latitude"] == "40.00"  # only the place not cached yet


@responses.activate
def test_more_than_1000_places_are_split_into_several_requests_the_smallest_first():
    answer_open_meteo()
    points = [(30 + i * 0.02, -100.0) for i in range(2500)]
    forecasts = provider().hourly_forecasts(points, START, START)
    assert batch_sizes() == [500, 1000, 1000]
    assert all(forecasts[p].stamped(START) is not None for p in points)


@pytest.mark.parametrize(("count", "served"), [(1001, True), (1599, True), (1600, False)])
@responses.activate
def test_up_to_1599_places_fit_in_a_fresh_minute(count, served):
    # Open-Meteo refuses a request once 600 places were used that minute. With the small batch first,
    # the full batch of 1,000 is still let through.
    answer_open_meteo(minute_limit=600)
    points = [(30 + i * 0.02, -100.0) for i in range(count)]
    if served:
        assert len(provider().hourly_forecasts(points, START, START)) == count
    else:
        with pytest.raises(ProviderBusy):
            provider().hourly_forecasts(points, START, START)


@responses.activate
def test_days_past_the_forecast_horizon_are_not_requested():
    answer_open_meteo()
    horizon = provider().last_forecast_hour(NOW)
    assert horizon == datetime(2026, 11, 8, 23, tzinfo=UTC)  # today and 15 more days
    forecasts = provider().hourly_forecasts(POINTS[:2], horizon - timedelta(hours=2), horizon + timedelta(days=2))
    assert form_of(responses.calls[0])["end_date"] == "2026-11-08"
    assert forecasts[POINTS[0]].stamped(horizon) is not None
    assert forecasts[POINTS[0]].stamped(horizon + timedelta(hours=1)) is None  # No data
    beyond = provider().hourly_forecasts(POINTS[:2], horizon + timedelta(days=1), horizon + timedelta(days=3))
    assert len(responses.calls) == 1  # nothing to ask for
    assert beyond[POINTS[0]].stamped(horizon + timedelta(days=1)) is None


