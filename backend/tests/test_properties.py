"""Rules that must hold for any input, checked on generated ones (Hypothesis, the same cases every run).

`HYPOTHESIS_PROFILE=thorough` runs 5,000 cases per rule instead of 200.
"""

import math
import os
from datetime import UTC, datetime, timedelta, timezone

import pytest
from hypothesis import assume, given, settings
from hypothesis import strategies as st

from weather_routing.geography.coordinates import METERS_IN_MILE, METERS_PER_DEGREE_LATITUDE, short_distance_m
from weather_routing.geography.polyline import Polyline, simplified
from weather_routing.geography.proximity import ProximityIndex
from weather_routing.integrations.open_meteo.forecast_provider import _request_batches
from weather_routing.integrations.open_meteo.rate_limit import rate_limited
from weather_routing.places.city_suggestions import name_starts_with
from weather_routing.planning.heatmap_grid import Lattice
from weather_routing.planning.placed_checkpoints import checkpoint_offsets_m, covered_road_m
from weather_routing.risk.recommendation import RouteCandidate, recommend_route
from weather_routing.risk.route_exposure import measure_exposure
from weather_routing.risk.weather_risk import HazardLevel, rate_weather
from weather_routing.weather.forecast_hours import ForecastHours

settings.register_profile("default", max_examples=200, derandomize=True, deadline=None, database=None)
settings.register_profile("thorough", max_examples=5_000, derandomize=True, deadline=None, database=None)
settings.load_profile(os.environ.get("HYPOTHESIS_PROFILE", "default"))

wind = st.floats(0, 120) | st.sampled_from([24.999, 25.0, 34.6, 35.0, 45.0, 54.999, 55.0])
rain = st.floats(0, 3) | st.sampled_from([0.1, 0.25, 0.5, 1.0, 1.001])
snow = st.floats(0, 6) | st.sampled_from([0.5, 1.0, 2.0, 3.0, 3.001])
load = st.floats(0, 200_000) | st.sampled_from([30_000.0, 30_001.0, 40_000.0, 40_001.0])
levels = st.none() | st.sampled_from(HazardLevel)
lengths_m = st.just(0.0) | st.floats(0.001, 100_000)
points = st.tuples(st.floats(18, 60), st.floats(-125, -65))
moments = st.datetimes(datetime(2026, 1, 1), datetime(2027, 12, 31)).flatmap(
    lambda when: st.integers(-720, 840).map(lambda minutes: when.replace(tzinfo=timezone(timedelta(minutes=minutes))))
)


@st.composite
def roads(draw) -> list[tuple[float, float]]:
    """Up to 40 points, each within about 11 km of the one before."""
    road = [draw(points)]
    for north, east in draw(st.lists(st.tuples(st.floats(-0.1, 0.1), st.floats(-0.1, 0.1)), min_size=1, max_size=40)):
        road.append((road[-1][0] + north, road[-1][1] + east))
    return road


