"""Places a trip can start or end at, and what planning needs from a service that knows them."""

from dataclasses import dataclass
from typing import Protocol

from weather_routing.geography.coordinates import GeoPoint


@dataclass(frozen=True, slots=True)
class LocatedPlace:
    query: str  # what the driver typed
    name: str  # the address of the match, e.g. "Dallas, TX" or "Toronto, ON, Canada"
    position: GeoPoint
    country_iso: str | None


@dataclass(frozen=True, slots=True)
class CitySuggestion:
    name: str  # written like Place.name, e.g. "Denver, CO"
    other_spellings: tuple[str, ...]  # what typing may follow instead, e.g. "Denver, Colorado"


class PlaceDirectory(Protocol):
    """Places in the US, Canada and Mexico, the countries trips are planned in."""

    def find_place(self, typed_place: str) -> LocatedPlace | None:
        """The best match for a typed place, or None when there is none."""
        ...

    def search_cities(self, typed_text: str) -> list[CitySuggestion]:
        """Cities that may match an unfinished name, best match first."""
        ...
