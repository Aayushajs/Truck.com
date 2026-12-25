"""Which cities are suggested for a typed text. frontend/src/core/nameMatching.test.ts has the same cases."""

import pytest

from weather_routing.places.city_suggestions import name_starts_with, suggest_cities
from weather_routing.places.place_directory import CitySuggestion


class Cities:
    """A directory that answers every search with the same cities."""

    def __init__(self, *cities: CitySuggestion) -> None:
        self.cities = list(cities)

    def find_place(self, typed_place):
        raise AssertionError("suggestions don't geocode")

    def search_cities(self, typed_text):
        return self.cities


def test_repeated_names_are_dropped_and_at_most_five_are_suggested():
    cities = [
        CitySuggestion(name, ())
        for name in ["Salem, OR", "Salem, OR", *(f"Salem, {state}" for state in ("MA", "NH", "VA", "IL", "OH"))]
    ]
    suggested = suggest_cities(Cities(*cities), "Salem")
    assert [city.name for city in suggested] == ["Salem, OR", "Salem, MA", "Salem, NH", "Salem, VA", "Salem, IL"]


def test_a_city_matches_by_another_spelling_too():
    denver = CitySuggestion("Denver, CO", ("Denver, Colorado",))
    assert suggest_cities(Cities(denver), "Denver, Col") == [denver]
    assert suggest_cities(Cities(denver), "Boulder") == []


@pytest.mark.parametrize(
    ("name", "typed_text", "expected"),
    [
        ("Saint Louis, MO", "St. Lo", True),  # abbreviations read as words
        ("Fort Worth, TX", "ft worth", True),
        ("Mount Vernon, WA", "Mt. V", True),
        ("Sterling, CO", "St", True),  # an unfinished last word counts as typed too
        ("Saint Paul, MN", "St", True),
        ("Bay Saint Louis, MS", "St. Lo", False),
        ("Montréal, QC, Canada", "montreal", True),  # accents and case don't matter
        ("Coeur d'Alene, ID", "Coeur d Al", True),  # nor punctuation
        ("Denver, NC", "Denver, CO", False),
        ("Denver, CO", "", False),
        ("Denver, CO", "Denver, C", True),  # a typed comma ends the city's name
        ("Denver City, TX", "Denver, C", False),
        ("Denver City, TX", "Denver,", False),
        ("Chicago, IL", "Chicago IL", True),  # without a comma, punctuation still doesn't matter
        ("Toronto, ON, Canada", "Toronto, ON", True),
        ("Saint Louis, MO", "St. Louis, M", True),
        ("Denver, CO", "Denver, CO, US", False),
        ("Washington, DC", "Washington, D.C.", True),  # dotted initials
        ("O'Fallon, MO", "O\u2019Fal", True),  # a curly apostrophe, as phones type it
        ("O'Fallon, MO", "OFal", True),
        ("Billings, MT", "Billings, MO", False),  # MT is Montana here, not "Mount"
        ("Billings, MT", "Billings MO", False),
        ("Helena, MT", "Helena MT", True),
    ],
)
def test_a_name_starts_with_what_was_typed(name, typed_text, expected):
    assert name_starts_with(name, typed_text) is expected
