"""TomTom: request format, response parsing and error mapping (HTTP is faked with `responses`)."""

import re
import traceback
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import pytest
import requests
import responses

from tests.fakes import DALLAS, DENVER, geocode_json, road, route_json, search_json
from weather_routing.failures import NoTruckRoute, ProviderBusy, ProviderError, ProviderTimeout
from weather_routing.integrations.tomtom.gateway import TomTomGateway
from weather_routing.integrations.tomtom.place_directory import TomTomPlaceDirectory
from weather_routing.integrations.tomtom.truck_routes import TomTomTruckRoutes
from weather_routing.places.city_suggestions import suggest_cities
from weather_routing.places.place_directory import CitySuggestion, LocatedPlace
from weather_routing.routing.route_provider import DetourArea, RouteQuery

ROUTE_URL = re.compile(r"https://api\.tomtom\.com/routing/1/calculateRoute/.*")
GEOCODE_URL = re.compile(r"https://api\.tomtom\.com/search/2/geocode/.*")
SEARCH_URL = re.compile(r"https://api\.tomtom\.com/search/2/search/.*")
API_KEY = "test-key"


def find_place(query: str) -> LocatedPlace:
    place = places().find_place(query)
    assert place is not None
    return place


def places() -> TomTomPlaceDirectory:
    return TomTomPlaceDirectory(TomTomGateway(API_KEY, throttle_pause_s=0))


def suggest(typed_text: str) -> list[CitySuggestion]:
    return suggest_cities(places(), typed_text)


def request_routes(time_limit_s: float = 5, throttle_pause_s: float = 0, **query):
    route_query = RouteQuery(DALLAS, DENVER, **{"departs_at": future(), **query})
    return TomTomTruckRoutes(TomTomGateway(API_KEY, throttle_pause_s=throttle_pause_s)).request_routes(
        route_query, time_limit_s
    )


def names(cities) -> list[str]:
    return [city.name for city in cities]


def future() -> datetime:
    return (datetime.now(UTC) + timedelta(days=1)).replace(microsecond=0)


@responses.activate
def test_geocode_encodes_the_place_name_and_returns_the_best_match():
    responses.get(GEOCODE_URL, json=geocode_json("Saint Louis, MO", (38.6354, -90.2010)))
    result = find_place("St. Louis, MO")
    assert (result.name, result.position, result.country_iso) == ("Saint Louis, MO", (38.6354, -90.2010), "US")
    request = responses.calls[0].request
    assert urlsplit(str(request.url)).path == "/search/2/geocode/St.%20Louis%2C%20MO.json"
    assert parse_qs(urlsplit(str(request.url)).query) == {
        "key": ["test-key"],
        "limit": ["1"],
        "countrySet": ["US,CA,MX"],
    }


@responses.activate
def test_typed_places_are_looked_up_only_in_the_us_canada_and_mexico():
    # Searched worldwide, the Dallas ZIP code 75201 matched Ras Al Khaimah in the UAE.
    responses.get(GEOCODE_URL, json=geocode_json("Dallas, TX 75201", (32.7876, -96.7994)))
    assert find_place("75201").name == "Dallas, TX 75201"
    query = parse_qs(urlsplit(str(responses.calls[0].request.url)).query)
    assert query["countrySet"] == ["US,CA,MX"]  # the same countries as the city suggestions


@pytest.mark.parametrize(
    ("freeform", "country", "code", "expected"),
    [
        ("Paris ON", "Canada", "CA", "Paris, ON, Canada"),  # not Paris, TX
        ("Monterrey, NL", "Mexico", "MX", "Monterrey, NL, Mexico"),
        ("Mexico City, CDMX", "Mexico", "MX", "Mexico City, CDMX"),  # the country is already in the name
        ("Toronto ON", "Canada", "CA", "Toronto, ON, Canada"),  # a comma before the province, as before a state
        ("Dallas, TX", "United States", "US", "Dallas, TX"),
    ],
)
@responses.activate
def test_places_outside_the_us_are_named_with_their_country(freeform, country, code, expected):
    responses.get(GEOCODE_URL, json=geocode_json(freeform, (48.85, 2.35), country=code, country_name=country))
    result = find_place(freeform)
    assert (result.name, result.country_iso) == (expected, code)


@responses.activate
def test_an_unknown_place_is_not_found():
    responses.get(GEOCODE_URL, json={"summary": {"numResults": 0}, "results": []})
    assert places().find_place("qwxzzy plorb") is None


