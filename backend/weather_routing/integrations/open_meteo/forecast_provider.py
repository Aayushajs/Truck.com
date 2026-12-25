"""Open-Meteo forecasts, cached per location and UTC day so trips spend as little of the free limits as possible.

Only locations that are not cached are fetched. When a limit is hit the trip fails with a message
saying when to try again, unless the limit resets within 15 seconds: it is then waited out once.
"""

import logging
import threading
import time
from collections.abc import Callable, Iterable, Sequence
from datetime import UTC, date, datetime, timedelta

from django.core.cache import cache

from weather_routing.failures import ProviderBusy
from weather_routing.geography.coordinates import GeoPoint
from weather_routing.weather.hourly_forecast import HourlyForecast

from .forecast_api import ForecastDayColumns, OpenMeteoForecastApi
from .rate_limit import RateLimited

log = logging.getLogger(__name__)

LOCATIONS_PER_REQUEST_LIMIT = 1000
FORECAST_WINDOW_DAYS = 16  # today and the next 15 days (UTC)
FORECAST_LIFETIME_S = 3600
FETCH_TURN_WAIT_S = 10.0  # how long a trip waits for another trip's fetch before giving up


