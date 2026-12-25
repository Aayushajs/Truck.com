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


