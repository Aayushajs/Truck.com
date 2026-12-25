"""Places from TomTom's Search API: geocoding what was typed, and cities while it is being typed."""

import logging
import re
from typing import Any
from urllib.parse import quote

from weather_routing.failures import ProviderError
from weather_routing.places.place_directory import CitySuggestion, LocatedPlace

from .gateway import TomTomGateway, TomTomService

log = logging.getLogger(__name__)

# North American trucking: places are looked up only here. Searched worldwide, the Dallas ZIP code
# 75201 matched Ras Al Khaimah in the UAE.
SERVED_COUNTRY_CODES = "US,CA,MX"
FIND_TIMEOUT_S = 10.0
SEARCH_TIMEOUT_S = 4.0  # suggestions only help while the driver is typing
SEARCH_RESULTS = 10  # more than are shown: those that don't start with what was typed are dropped

CITY_THEN_PROVINCE = re.compile(r"^([^,]*\S) ([A-Z]{2})$")  # "Toronto ON"
UNUSABLE_ANSWER = "The place search service returned an unusable answer."


class TomTomPlaceDirectory:
    def __init__(self, gateway: TomTomGateway) -> None:
        self._gateway = gateway

    def find_place(self, typed_place: str) -> LocatedPlace | None:
        reply = self._gateway.get(
            TomTomService.PLACE_SEARCH,
            f"/search/2/geocode/{quote(typed_place, safe='')}.json",
            [("limit", "1"), ("countrySet", SERVED_COUNTRY_CODES)],
            FIND_TIMEOUT_S,
        )
        try:
            matches = reply.json().get("results") or []
            if not matches:
                return None
            tomtom_address = matches[0].get("address") or {}
            coordinates_found = matches[0]["position"]
            return LocatedPlace(
                query=typed_place,
                name=_displayed_name(tomtom_address, name_if_missing=typed_place),
                position=(float(coordinates_found["lat"]), float(coordinates_found["lon"])),
                country_iso=tomtom_address.get("countryCode"),
            )
        except (AttributeError, KeyError, TypeError, ValueError):
            log.error("TomTom's answer to a place search could not be read")
            raise ProviderError(UNUSABLE_ANSWER) from None

    def search_cities(self, typed_text: str) -> list[CitySuggestion]:
        reply = self._gateway.get(
            TomTomService.PLACE_SEARCH,
            f"/search/2/search/{quote(typed_text, safe='')}.json",
            [
                ("typeahead", "true"),
                ("limit", str(SEARCH_RESULTS)),
                ("idxSet", "Geo"),
                ("entityTypeSet", "Municipality"),
                ("countrySet", SERVED_COUNTRY_CODES),
                ("language", "en-US"),
            ],
            SEARCH_TIMEOUT_S,
            retry_when_rate_limited=False,  # by then the driver has typed on
        )
        try:
            tomtom_addresses = [result.get("address") or {} for result in reply.json().get("results") or []]
            named = [(tomtom_address, _displayed_name(tomtom_address)) for tomtom_address in tomtom_addresses]
            return [
                CitySuggestion(name, _other_spellings(tomtom_address, name)) for tomtom_address, name in named if name
            ]
        except (AttributeError, TypeError, ValueError):
            log.error("TomTom's place suggestions could not be read")
            raise ProviderError(UNUSABLE_ANSWER) from None


def _displayed_name(tomtom_address: dict[str, Any], name_if_missing: str = "") -> str:
    """A place's name for the driver. TomTom's address leaves the country out, so "Paris, ON" could be
    taken for Paris, TX: outside the US the country is added. It also writes "Toronto ON", which becomes
    "Toronto, ON, Canada" to match "Dallas, TX". `name_if_missing` is used when there is no address."""
    name = tomtom_address.get("freeformAddress") or name_if_missing
    if tomtom_address.get("countryCode") == "CA":
        name = CITY_THEN_PROVINCE.sub(r"\1, \2", name)
    country = tomtom_address.get("country")
    if country and tomtom_address.get("countryCode") not in ("US", "USA") and country not in name:
        return f"{name}, {country}"
    return name


def _other_spellings(tomtom_address: dict[str, Any], name: str) -> tuple[str, ...]:
    """Other ways to write a city: with the state or province in full, from TomTom's own names
    ("Denver, Colorado"), and outside the US without it ("Toronto, Canada")."""
    city_match, *regions = [part.strip() for part in name.split(",")]
    state_code, state_name = tomtom_address.get("countrySubdivision"), tomtom_address.get("countrySubdivisionName")
    country = tomtom_address.get("country")
    spellings = []
    if state_code and state_name and state_code != state_name and regions and regions[0] == state_code:
        spellings.append(", ".join([city_match, state_name, *regions[1:]]))
    if country and len(regions) >= 2 and regions[-1] == country:
        spellings.append(f"{city_match}, {country}")
    return tuple(spellings)
