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


@responses.activate
def test_route_request_asks_for_a_commercial_truck_route_with_timing_data():
    responses.get(ROUTE_URL, json={"routes": [route_json(road(DALLAS, DENVER))]})
    departs_at = future()
    request_routes(departs_at=departs_at, through=DetourArea((36.0, -100.0), 30000), avoid_border_crossings=True)
    url = urlsplit(str(responses.calls[0].request.url))
    assert url.path == (
        "/routing/1/calculateRoute/32.778000,-96.796200:circle(36.000000,-100.000000,30000):39.738500,-104.984900/json"
    )
    query = parse_qs(url.query)
    assert query["travelMode"] == ["truck"]
    assert query["vehicleCommercial"] == ["true"]
    assert query["vehicleMaxSpeed"] == ["109"]  # km/h: a truck speed-limited at 68 mph
    assert query["departAt"] == [departs_at.strftime("%Y-%m-%dT%H:%M:%SZ")]
    assert query["maxAlternatives"] == ["0"]
    assert query["extendedRouteRepresentation"] == ["distance", "travelTime"]
    assert query["avoid"] == ["alreadyUsedRoads", "borderCrossings"]


@responses.activate
def test_a_departure_now_or_in_the_past_is_sent_as_now():
    responses.get(ROUTE_URL, json={"routes": [route_json(road(DALLAS, DENVER))]})
    request_routes(departs_at=datetime.now(UTC) - timedelta(minutes=30))
    assert parse_qs(urlsplit(str(responses.calls[0].request.url)).query)["departAt"] == ["now"]


@responses.activate
def test_routes_are_parsed_with_their_legs_joined_and_their_progress():
    points = road(DALLAS, DENVER, step_km=20)
    body = {"routes": [route_json(points), route_json(points[::-1])]}
    responses.get(ROUTE_URL, json=body)
    routes = request_routes(alternatives_wanted=2)
    assert len(routes) == 2
    first = routes[0]
    assert len(first.line.points) == len(points) + 1  # the junction point appears in both legs
    assert first.path.marks[0].point_index == 0
    assert first.path.marks[-1].point_index == len(first.line.points) - 1
    assert first.road_length_m == body["routes"][0]["summary"]["lengthInMeters"]
    assert first.duration_s == body["routes"][0]["summary"]["travelTimeInSeconds"]


@pytest.mark.parametrize(
    ("status", "body", "expected", "unreachable_end"),
    [
        (
            400,
            {"detailedError": {"code": "BAD_INPUT", "message": "Engine error: MAP_MATCHING_FAILURE: Origin (1, 2)"}},
            NoTruckRoute,
            "origin",
        ),
        (
            400,
            {"detailedError": {"code": "BAD_INPUT", "message": "MAP_MATCHING_FAILURE: Destination (1, 2)"}},
            NoTruckRoute,
            "destination",
        ),
        (400, {"detailedError": {"code": "NO_ROUTE_FOUND", "message": "No route found."}}, NoTruckRoute, None),
        (400, {"detailedError": {"code": "BAD_INPUT", "message": "Invalid value"}}, ProviderError, None),
        (
            401,
            {"detailedError": {"code": "Unauthorized", "message": "You are missing valid authentication"}},
            ProviderError,
            None,
        ),
        (403, {"detailedError": {"code": "Forbidden", "message": "Forbidden"}}, ProviderError, None),
        (429, {"detailedError": {"code": "TooManyRequests", "message": "QPS"}}, ProviderBusy, None),
        (
            500,
            {"detailedError": {"code": "", "message": "STOPPED: COMPUTE_TIME_LIMIT_EXCEEDED"}},
            ProviderTimeout,
            None,
        ),
        (503, {"detailedError": {"code": "", "message": "Unavailable"}}, ProviderError, None),
    ],
)
@responses.activate
def test_route_errors_are_mapped(status, body, expected, unreachable_end):
    responses.get(ROUTE_URL, json=body, status=status)
    with pytest.raises(expected) as error:
        request_routes()
    assert getattr(error.value, "unreachable_end", None) == unreachable_end


@responses.activate
def test_hitting_the_per_second_limit_once_is_retried():
    responses.get(ROUTE_URL, json={"detailedError": {"code": "TooManyRequests"}}, status=429)
    responses.get(ROUTE_URL, json={"routes": [route_json(road(DALLAS, DENVER))]})
    assert len(request_routes()) == 1
    assert len(responses.calls) == 2


@responses.activate
def test_the_rate_limit_retry_is_skipped_when_too_little_time_is_left():
    responses.get(ROUTE_URL, json={"detailedError": {"code": "TooManyRequests"}}, status=429)
    with pytest.raises(ProviderBusy):
        request_routes(time_limit_s=1.2, throttle_pause_s=0.5)
    assert len(responses.calls) == 1  # 1.2 s minus the 0.5 s pause leaves under a second for a retry


@responses.activate
def test_the_rate_limit_retry_only_gets_the_time_that_is_left():
    responses.get(ROUTE_URL, json={"detailedError": {"code": "TooManyRequests"}}, status=429)
    responses.get(ROUTE_URL, json={"routes": [route_json(road(DALLAS, DENVER))]})
    request_routes()
    first, retry = (call.request.req_kwargs["timeout"] for call in responses.calls)  # type: ignore[attr-defined]
    assert first == 5
    assert 4 < retry < 5


@pytest.mark.parametrize("body", ["<html>Service Unavailable</html>", '"Bad Gateway"', "null", "[]", ""])
@responses.activate
def test_error_bodies_that_are_not_json_objects_are_handled(body):
    responses.get(ROUTE_URL, body=body, status=502, content_type="application/json")
    with pytest.raises(ProviderError, match=r"routing service failed \(HTTP 502\)"):
        request_routes()


@pytest.mark.parametrize(
    ("status", "expected", "message"),
    [
        (
            403,
            ProviderError,
            "TomTom refused the place search request: the server's API key is invalid or its quota is used up.",
        ),
        (429, ProviderBusy, "The place search service is busy"),
        (504, ProviderTimeout, "The place search service took too long to answer."),
    ],
)
@responses.activate
def test_place_search_errors_are_mapped_and_name_the_place_search(status, expected, message):
    responses.get(GEOCODE_URL, body="<h1>Developer Inactive</h1>", status=status, content_type="text/xml")
    with pytest.raises(expected) as error:
        places().find_place("Dallas, TX")
    assert error.value.message.startswith(message)


@pytest.mark.parametrize(
    "body",
    [
        "<html>not json</html>",
        '{"results": [{"address": {"freeformAddress": "Dallas, TX"}}]}',  # no position
        '{"results": [null]}',
        '{"results": [{"position": {"lat": "north", "lon": 1}}]}',
        "[]",
    ],
)
@responses.activate
def test_an_unusable_place_search_answer_is_a_provider_error(body):
    responses.get(GEOCODE_URL, body=body, content_type="application/json")
    with pytest.raises(ProviderError, match="place search service returned an unusable answer"):
        places().find_place("Dallas, TX")


@responses.activate
def test_a_place_search_timeout_is_a_provider_timeout():
    responses.get(GEOCODE_URL, body=requests.Timeout("too slow"))
    with pytest.raises(ProviderTimeout):
        places().find_place("Dallas, TX")


@pytest.mark.parametrize("failure", [requests.ConnectTimeout, requests.ConnectionError])
@responses.activate
def test_errors_never_carry_the_api_key_into_tracebacks(failure):
    # requests puts the whole URL, key included, into its exception messages.
    leak = failure("Max retries exceeded with url: /routing/1/calculateRoute/x/json?key=test-key&travelMode=truck")
    responses.get(ROUTE_URL, body=leak)
    responses.get(GEOCODE_URL, body=leak)
    for call in (
        lambda: request_routes(),
        lambda: places().find_place("Dallas, TX"),
    ):
        with pytest.raises(ProviderError) as error:
            call()
        assert error.value.__cause__ is None
        assert API_KEY not in "".join(traceback.format_exception(error.value))


@responses.activate
def test_a_timeout_is_a_provider_timeout_and_a_lost_connection_a_provider_error():
    responses.get(ROUTE_URL, body=requests.Timeout("too slow"))
    with pytest.raises(ProviderTimeout):
        request_routes()
    responses.replace(responses.GET, ROUTE_URL, body=requests.ConnectionError("gone"))
    with pytest.raises(ProviderError):
        request_routes()


@responses.activate
def test_a_route_without_timing_data_is_a_provider_error():
    route = route_json(road(DALLAS, DENVER))
    del route["progress"]
    responses.get(ROUTE_URL, json={"routes": [route]})
    with pytest.raises(ProviderError):
        request_routes()


@responses.activate
def test_suggestions_ask_for_north_american_cities_while_the_name_is_typed():
    responses.get(SEARCH_URL, json=search_json("Denver, CO", "Denton, TX"))
    assert names(suggest("Den")) == ["Denver, CO", "Denton, TX"]
    request = responses.calls[0].request
    assert urlsplit(str(request.url)).path == "/search/2/search/Den.json"
    assert parse_qs(urlsplit(str(request.url)).query) == {
        "key": ["test-key"],
        "typeahead": ["true"],  # the last word may be unfinished
        "limit": ["10"],
        "idxSet": ["Geo"],
        "entityTypeSet": ["Municipality"],
        "countrySet": ["US,CA,MX"],
        "language": ["en-US"],
    }


@pytest.mark.parametrize(
    ("typed_text", "expected"),
    [
        ("Chicago, IL", ["Chicago, IL"]),  # the whole name typed: one suggestion
        ("Chicago", ["Chicago, IL", "Chicago Heights, IL"]),
        ("chicago heights", ["Chicago Heights, IL"]),
    ],
)
@responses.activate
def test_suggestions_start_with_what_was_typed(typed_text, expected):
    responses.get(SEARCH_URL, json=search_json("Chicago, IL", "West Chicago, IL", "Chicago Heights, IL"))
    assert names(suggest(typed_text)) == expected


@responses.activate
def test_suggestions_are_named_like_geocoded_places_without_repeats_and_at_most_five():
    responses.get(
        SEARCH_URL,
        json=search_json(
            ("Toronto ON", "CA", "Canada"),
            "Toronto, KS",
            "Toronto, KS",
            "Toronto, OH",
            "Toronto, IA",
            "Toronto, SD",
            "Toronto, MO",
        ),
    )
    assert names(suggest("Toronto")) == [
        "Toronto, ON, Canada",
        "Toronto, KS",
        "Toronto, OH",
        "Toronto, IA",
        "Toronto, SD",
    ]


@pytest.mark.parametrize(
    ("typed_text", "expected"),
    [
        ("Denver, Colorado", ["Denver, CO"]),  # the state in full
        ("Denver, Col", ["Denver, CO"]),
        ("Toronto, Ontario", ["Toronto, ON, Canada"]),
        ("Toronto, Canada", ["Toronto, ON, Canada"]),  # the country without the province
        ("Toronto, ON", ["Toronto, ON, Canada"]),
    ],
)
@responses.activate
def test_suggestions_follow_the_state_or_province_written_in_full(typed_text, expected):
    responses.get(
        SEARCH_URL,
        json=search_json(
            ("Denver, CO", "US", "United States", "Colorado"), ("Toronto ON", "CA", "Canada", "Ontario"), "Denver, NC"
        ),
    )
    assert names(suggest(typed_text)) == expected


@responses.activate
def test_each_suggestion_carries_its_other_spellings():
    responses.get(
        SEARCH_URL,
        json=search_json(("Toronto ON", "CA", "Canada", "Ontario"), ("Toronto, OH", "US", "United States", "Ohio")),
    )
    cities = suggest("Toronto")
    assert [(place.name, place.other_spellings) for place in cities] == [
        ("Toronto, ON, Canada", ("Toronto, Ontario, Canada", "Toronto, Canada")),
        ("Toronto, OH", ("Toronto, Ohio",)),
    ]


@pytest.mark.parametrize(
    ("status", "expected"),
    [(403, ProviderError), (429, ProviderBusy), (500, ProviderError), (504, ProviderTimeout)],
)
@responses.activate
def test_suggestion_failures_are_mapped_and_never_retried(status, expected):
    responses.get(SEARCH_URL, body="<h1>Developer Inactive</h1>", status=status, content_type="text/xml")
    with pytest.raises(expected):
        suggest("Denv")
    assert len(responses.calls) == 1  # the user has typed on by the time a retry could answer


@pytest.mark.parametrize("body", ["<html>not json</html>", '{"results": [null]}', "[]"])
@responses.activate
def test_an_unusable_suggestion_answer_is_a_provider_error(body):
    responses.get(SEARCH_URL, body=body, content_type="application/json")
    with pytest.raises(ProviderError, match="place search service returned an unusable answer"):
        suggest("Denv")


@responses.activate
def test_a_slow_suggestion_answer_is_a_provider_timeout():
    responses.get(SEARCH_URL, body=requests.Timeout("too slow"))
    with pytest.raises(ProviderTimeout):
        suggest("Denv")
