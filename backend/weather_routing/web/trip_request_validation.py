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


LOAD_MESSAGES = {
    **dict.fromkeys(("required", "invalid"), "Enter the load weight in pounds."),
    "min_value": "The load weight can't be negative.",
    "max_value": f"The load weight must be at most {HEAVIEST_LOAD_LB:,} lb.",
}


class TripRequestSerializer(serializers.Serializer):
    origin = _typed_place_field("Enter where the trip starts.")
    destination = _typed_place_field("Enter where the trip ends.")
    departure = serializers.CharField(error_messages=_all_missing("Enter the departure date and time."))
    load_lb = LoadWeightField(min_value=0, max_value=HEAVIEST_LOAD_LB, error_messages=LOAD_MESSAGES)
    interval_miles = serializers.ChoiceField(
        ALLOWED_SPACINGS_MILES, default=25, error_messages=dict(invalid_choice=UNKNOWN_SPACING)
    )

    def validate_departure(self, raw_value: str) -> datetime:
        departs_at = _moment_with_offset(raw_value)
        current_time = timezone.now()
        if departs_at < current_time - LATE_PLANNING_GRACE:
            raise serializers.ValidationError(ALREADY_DEPARTED)
        if departs_at > current_time + timedelta(days=LATEST_DEPARTURE_DAYS):
            raise serializers.ValidationError(BEYOND_THE_FORECAST)
        return departs_at


def _moment_with_offset(raw_value: str) -> datetime:
    """An ISO 8601 date and time with its offset, in UTC."""
    try:
        moment = parse_datetime(raw_value)
    except ValueError:
        moment = None  # looks like a date but isn't one, such as month 13
    if moment is None or moment.tzinfo is None:
        raise serializers.ValidationError(NOT_A_MOMENT if moment is None else NO_OFFSET)
    try:
        moment_utc = moment.astimezone(UTC)
    except OverflowError:  # Python's calendar has no year 0 or 10000, which the offset can lead to
        raise serializers.ValidationError(BEYOND_THE_FORECAST if moment.year > 1 else ALREADY_DEPARTED) from None
    return moment_utc


def read_trip_request(payload: Any) -> TripRequest:
    """The trip a request body describes; raises DRF's ValidationError when it doesn't describe one."""
    submitted = TripRequestSerializer(data=payload)
    submitted.is_valid(raise_exception=True)
    fields = cast(dict[str, Any], submitted.validated_data)
    return TripRequest(
        trip_origin=fields["origin"],
        trip_destination=fields["destination"],
        departs_at=fields["departure"],
        load_weight_lb=fields["load_lb"],
        checkpoint_spacing_miles=fields["interval_miles"],
    )
