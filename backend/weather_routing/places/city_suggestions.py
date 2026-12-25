"""City suggestions while a place is typed: which cities a typed text may still become.

The frontend follows the same matching rule (frontend/src/core/nameMatching.ts).
"""

import re
import unicodedata

from .place_directory import CitySuggestion, PlaceDirectory

MAX_SUGGESTIONS = 5
# Read as whole words in a city's own name, so "St. Lo" finds "Saint Louis, MO". Not after the comma:
# there MT is Montana.
WORD_BY_ABBREVIATION = {"st": "saint", "ste": "sainte", "ft": "fort", "mt": "mount"}
APOSTROPHE_FORMS = "'\u2019\u2018\u02bc\u02bb`"  # dropped, so "O'Fallon", "O\u2019Fallon" and "OFallon" compare equal


def suggest_cities(directory: PlaceDirectory, typed_text: str) -> list[CitySuggestion]:
    """Up to MAX_SUGGESTIONS cities whose names start with `typed_text` (which may end mid-word), best first."""
    suggestions: dict[str, CitySuggestion] = {}
    for city_match in directory.search_cities(typed_text):
        if city_match.name not in suggestions and _may_become(city_match, typed_text):
            suggestions[city_match.name] = city_match
    return list(suggestions.values())[:MAX_SUGGESTIONS]


def _may_become(city_match: CitySuggestion, typed_text: str) -> bool:
    return any(name_starts_with(name, typed_text) for name in (city_match.name, *city_match.other_spellings))


def name_starts_with(name: str, typed_text: str) -> bool:
    """Whether `typed_text` can be the beginning of a place's name.

    Capitals, accents and punctuation don't matter: "D.C." is "DC", and an apostrophe may be missing or
    typed as a space. "St.", "Ste.", "Ft." and "Mt." in the city's name are read as words. The last word
    may be half typed, so it is also compared letter by letter ("St" may become "Sterling"). A comma
    completes a part: "Denver, C" is Denver in a state starting with C, so not Denver City, TX. Without
    one, "Chicago IL" works too."""
    with_spaces = re.sub(f"[{APOSTROPHE_FORMS}]", " ", name)
    return _parts_start_with(name, typed_text) or (with_spaces != name and _parts_start_with(with_spaces, typed_text))


def _parts_start_with(name: str, typed_text: str) -> bool:
    city_match, *regions = [_comparable_words(part) for part in name.split(",")]
    name_parts = [_spell_out(city_match), *regions]
    if "," not in typed_text:
        return _words_start_with(
            [single_word for part in name_parts for single_word in part], _comparable_words(typed_text)
        )
    typed_city, *finished, unfinished = [_comparable_words(part) for part in typed_text.split(",")]
    typed_parts = [_spell_out(typed_city), *finished]
    if len(typed_parts) >= len(name_parts) or typed_parts != name_parts[: len(typed_parts)]:
        return False
    return " ".join(name_parts[len(typed_parts)]).startswith(" ".join(unfinished))


def _words_start_with(name_words: list[str], typed_words: list[str]) -> bool:
    if not typed_words:
        return False
    name = " ".join(name_words)
    *finished, last_index = typed_words
    return name.startswith(" ".join(_spell_out(typed_words))) or name.startswith(
        " ".join([*_spell_out(finished), last_index])
    )


def _spell_out(words: list[str]) -> list[str]:
    return [WORD_BY_ABBREVIATION.get(single_word, single_word) for single_word in words]


def _comparable_words(raw_text: str) -> list[str]:
    simplified_text = re.sub("[\u0300-\u036f]", "", unicodedata.normalize("NFKD", raw_text)).lower()
    simplified_text = re.sub(f"[{APOSTROPHE_FORMS}]", "", simplified_text)
    simplified_text = re.sub(r"\b([a-z])\.(?=[a-z]\b)", r"\1", simplified_text, flags=re.ASCII)  # "d.c." is "dc"
    return [single_word for single_word in re.split(r"[^a-z0-9]+", simplified_text) if single_word]
