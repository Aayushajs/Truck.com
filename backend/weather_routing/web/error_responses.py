"""Every API error as {"error": "..."}, plus `fields` when form fields are the problem (README "API")."""

import logging
from collections.abc import Mapping
from typing import Any

from django.core.exceptions import SuspiciousOperation
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.views import exception_handler

from weather_routing.failures import (
    InvalidTrip,
    NoTruckRoute,
    ProviderBusy,
    ProviderError,
    ProviderTimeout,
    TripPlanningError,
)

log = logging.getLogger(__name__)

# The most specific class an error belongs to decides.
STATUS_BY_FAILURE: dict[type, int] = {
    InvalidTrip: 400,
    NoTruckRoute: 400,
    ProviderError: 502,
    ProviderBusy: 503,
    ProviderTimeout: 504,
    TripPlanningError: 500,
}


def error_response(failure: Exception, context: Mapping[str, Any]) -> Response | None:
    """DRF's exception handler for the whole API. None leaves the error to Django."""
    if isinstance(failure, SuspiciousOperation):  # e.g. a body over the size limit: Django answers 400
        return None
    if isinstance(failure, TripPlanningError):
        return _planning_failure_response(failure)
    if isinstance(failure, ValidationError) and isinstance(failure.detail, dict):
        return _invalid_fields_response(failure.detail)
    reply = exception_handler(failure, dict(context))
    if reply is None:  # a bug
        view = context.get("view")
        log.error("%s failed unexpectedly", type(view).__name__, exc_info=failure)
        explanation = getattr(view, "unexpected_error_message", "Something went wrong. Please try again.")
        return Response({"error": explanation}, status=500)
    if isinstance(reply.data, dict) and "detail" in reply.data:
        reply.data = {"error": str(reply.data["detail"])}
    return reply


def _invalid_fields_response(errors: Mapping[Any, Any]) -> Response:
    """The serializer's complaints about a trip request."""
    general_messages = errors.get(api_settings.NON_FIELD_ERRORS_KEY)
    if general_messages:  # not about one field, e.g. a JSON list was sent instead of an object
        return Response({"error": " ".join(str(explanation) for explanation in general_messages)}, status=400)
    return Response({"error": "Please correct the highlighted fields.", "fields": errors}, status=400)


def _planning_failure_response(failure: TripPlanningError) -> Response:
    http_status = next(STATUS_BY_FAILURE[cls] for cls in type(failure).__mro__ if cls in STATUS_BY_FAILURE)
    payload: dict[str, Any] = {"error": failure.message}
    headers = {}
    if isinstance(failure, InvalidTrip) and failure.field_messages:
        payload["fields"] = {field: [explanation] for field, explanation in failure.field_messages.items()}
    if isinstance(failure, ProviderBusy) and failure.retry_in_s:
        payload["retry_after_seconds"] = failure.retry_in_s
        headers["Retry-After"] = str(failure.retry_in_s)
    return Response(payload, status=http_status, headers=headers)
