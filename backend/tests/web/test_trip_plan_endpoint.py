"""POST /api/plan/: input validation, error responses, and one full request with faked HTTP."""

import gzip
import json
import logging
import re
from datetime import UTC, datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qs, unquote, urlsplit

import pytest
import responses
from rest_framework.test import APIClient

from tests.fakes import DALLAS, DENVER, answer_open_meteo, geocode_json, route_json, three_roads
from weather_routing.failures import InvalidTrip, NoTruckRoute, ProviderBusy, ProviderError, ProviderTimeout
from weather_routing.web import trip_plan_endpoint

URL = "/api/plan/"


def departure(**delta) -> str:
    return (datetime.now(UTC) + timedelta(**(delta or {"days": 1}))).isoformat()


def valid(**changes) -> dict:
    body = {
        "origin": "Dallas, TX",
        "destination": "Denver, CO",
        "departure": departure(),
        "load_lb": 35000,
        "interval_miles": 25,
    }
    body.update(changes)
    return body


def post(body: dict, **headers) -> Any:  # the test client's response; DRF has no type hints
    return APIClient().post(URL, body, format="json", **headers)


@pytest.fixture
def planned(monkeypatch):
    """Replaces the planning itself; records what the view passed to it."""
    calls = []

    def fake_build_trip_plan(request, services):
        calls.append(request)
        return {"routes": [], "padding": "x" * 1000}

    monkeypatch.setattr(trip_plan_endpoint, "build_trip_plan", fake_build_trip_plan)
    monkeypatch.setattr(trip_plan_endpoint, "trip_plan_json", lambda plan: plan)
    return calls


def test_a_valid_request_is_planned_with_a_utc_departure(planned):
    local = datetime.now(timezone(timedelta(hours=-5))).replace(microsecond=0) + timedelta(days=2)
    response = post(valid(departure=local.isoformat(), load_lb="35000.5", interval_miles="10"))
    assert response.status_code == 200
    request = planned[0]
    assert request.departs_at == local and request.departs_at.tzinfo == UTC
    assert (request.trip_origin, request.trip_destination) == ("Dallas, TX", "Denver, CO")
    assert (request.load_weight_lb, request.checkpoint_spacing_miles) == (35000.5, 10)


def test_the_interval_defaults_to_25_miles(planned):
    body = valid()
    del body["interval_miles"]
    assert post(body).status_code == 200
    assert planned[0].checkpoint_spacing_miles == 25


@pytest.mark.parametrize(
    ("changes", "field", "message"),
    [
        ({"origin": ""}, "origin", "Enter where the trip starts."),
        ({"destination": "D"}, "destination", "Enter at least 2 characters."),
        ({"departure": "tomorrow"}, "departure", "Enter the departure as a date and time"),
        ({"departure": "2026-13-01T00:00:00Z"}, "departure", "Enter the departure as a date and time"),
        ({"departure": "2026-10-25T14:00"}, "departure", "The departure time needs a time zone offset"),
        ({"departure": departure(hours=-2)}, "departure", "The departure time is in the past."),
        ({"departure": departure(days=13, minutes=1)}, "departure", "Choose a departure within the next 13 days"),
        # The offset moves these past the end of the calendar, so they can't be converted to UTC.
        ({"departure": "9999-12-31T23:59:59-00:01"}, "departure", "Choose a departure within the next 13 days"),
        ({"departure": "0001-01-01T00:00:00+00:01"}, "departure", "The departure time is in the past."),
        ({"load_lb": -1}, "load_lb", "The load weight can't be negative."),
        ({"load_lb": 200_001}, "load_lb", "The load weight must be at most 200,000 lb."),
        ({"load_lb": "heavy"}, "load_lb", "Enter the load weight in pounds."),
        ({"load_lb": True}, "load_lb", "Enter the load weight in pounds."),
        ({"interval_miles": 30}, "interval_miles", "Choose a checkpoint interval of 10, 25 or 50 miles."),
    ],
)
def test_invalid_input_is_reported_per_field(planned, changes, field, message):
    response = post(valid(**changes))
    assert response.status_code == 400
    assert response.json()["error"] == "Please correct the highlighted fields."
    assert response.json()["fields"][field][0].startswith(message)
    assert planned == []


def test_a_departure_up_to_an_hour_ago_is_accepted(planned):
    assert post(valid(departure=departure(minutes=-50))).status_code == 200


def test_a_departure_up_to_13_days_ahead_is_accepted(planned):
    assert post(valid(departure=departure(days=13, minutes=-1))).status_code == 200


