"""Validation of the trip request (README "Assumptions" 21-23)."""

from datetime import UTC, datetime, timedelta
from typing import Any, cast

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers

from weather_routing.planning.trip_plan import TripRequest

LATE_PLANNING_GRACE = timedelta(hours=1)
# The slider shows 48 hours after departure, and Open-Meteo forecasts until 23:00 UTC 15 days from today,
# so 13 days is the most that fits. Planned late in the UTC day, the last hour or two are "No data".
LATEST_DEPARTURE_DAYS = 13
HEAVIEST_LOAD_LB = 200_000
ALLOWED_SPACINGS_MILES = (10, 25, 50)
UNKNOWN_SPACING = "Choose a checkpoint interval of 10, 25 or 50 miles."
NOT_A_MOMENT = "Enter the departure as a date and time, e.g. 2026-10-25T14:00:00Z."
NO_OFFSET = "The departure time needs a time zone offset, e.g. 2026-10-25T14:00:00-05:00."
ALREADY_DEPARTED = "The departure time is in the past."
BEYOND_THE_FORECAST = (
    f"Choose a departure within the next {LATEST_DEPARTURE_DAYS} days, so the forecast covers the 48 hours after it."
)


def _all_missing(message: str) -> dict[str, str]:
    return dict.fromkeys(("required", "blank"), message)


def _typed_place_field(if_missing: str) -> serializers.CharField:
    shortest, longest = 2, 200
    messages = {
        **_all_missing(if_missing),
        "min_length": f"Enter at least {shortest} characters.",
        "max_length": f"Enter at most {longest} characters.",
    }
    return serializers.CharField(min_length=shortest, max_length=longest, error_messages=messages)


class LoadWeightField(serializers.FloatField):
    """A number of pounds. In Python true is 1, so without this check `"load_lb": true` would be a load."""

    def to_internal_value(self, data: Any) -> float:
        if data is True or data is False:
            self.fail("invalid")
        return super().to_internal_value(data)


