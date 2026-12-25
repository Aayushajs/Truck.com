"""GET /api/places/: suggestions, input limits and error responses."""

import re
from typing import Any
from urllib.parse import urlsplit

import pytest
import responses
from rest_framework.test import APIClient

from tests.fakes import search_json
from weather_routing.failures import ProviderBusy, ProviderError
from weather_routing.integrations.tomtom.place_directory import TomTomPlaceDirectory

PLACES_URL = "/api/places/"
SEARCH_URL = re.compile(r"https://api\.tomtom\.com/search/2/search/.*")


def places(typed_text: str) -> Any:  # the test client's response; DRF has no type hints
    return APIClient().get(PLACES_URL, {"q": typed_text})


@responses.activate
def test_place_suggestions_for_what_was_typed():
    responses.get(SEARCH_URL, json=search_json(("Denver, CO", "US", "United States", "Colorado"), "Denver, NC"))
    response = places("  Denver  ")
    assert response.status_code == 200
    assert response.json() == {
        "places": [{"name": "Denver, CO", "also": ["Denver, Colorado"]}, {"name": "Denver, NC", "also": []}]
    }
    assert urlsplit(str(responses.calls[0].request.url)).path == "/search/2/search/Denver.json"  # spaces trimmed


@pytest.mark.parametrize("typed_text", ["", "De", " De ", "x" * 201])
def test_place_suggestions_need_3_to_200_characters(typed_text):
    response = places(typed_text)
    assert response.status_code == 400
    assert response.json() == {"error": "Type 3 to 200 characters of a place name."}


@pytest.mark.parametrize(
    ("error", "status", "body"),
    [
        (ProviderBusy("Busy.", retry_in_s=10), 503, {"error": "Busy.", "retry_after_seconds": 10}),
        (ProviderError("Refused."), 502, {"error": "Refused."}),
        (RuntimeError("bug"), 500, {"error": "Something went wrong while looking up places."}),
    ],
)
def test_place_suggestion_failures_become_clear_error_responses(monkeypatch, error, status, body):
    def failing(self, typed_text):
        raise error

    monkeypatch.setattr(TomTomPlaceDirectory, "search_cities", failing)
    response = places("Denv")
    assert (response.status_code, response.json()) == (status, body)


def test_place_suggestions_without_a_tomtom_key_are_refused(settings):
    settings.TOMTOM_API_KEY = ""
    response = places("Denv")
    assert (response.status_code, response.json()) == (500, {"error": "This server has no TomTom API key configured."})
