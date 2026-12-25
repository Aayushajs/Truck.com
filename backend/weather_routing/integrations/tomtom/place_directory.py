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


