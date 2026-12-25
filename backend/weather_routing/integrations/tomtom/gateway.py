"""HTTP access to TomTom: the API key, the per-second rate limit, and failures in planning's terms.

The key is part of every URL, and `requests` puts the URL in its error messages. So its exceptions are
dropped here, not chained, or a traceback would show the key. Nothing TomTom answers is cached: its
terms allow that only where an answer says so, and these don't.
"""

import logging
import time
from collections.abc import Sequence
from enum import StrEnum

import requests

from weather_routing.failures import NoTruckRoute, ProviderBusy, ProviderError, ProviderTimeout, TripPlanningError

log = logging.getLogger(__name__)

TOMTOM_HOST = "https://api.tomtom.com"
THROTTLE_PAUSE_S = 1.0  # TomTom's free tier allows 5 requests a second
SHORTEST_RETRY_S = 1.0  # a rate-limited request is retried only if at least this much time is left

UNREACHABLE_ROAD, NO_ROUTE, TOO_SLOW = "MAP_MATCHING_FAILURE", "NO_ROUTE_FOUND", "COMPUTE_TIME_LIMIT_EXCEEDED"


class TomTomService(StrEnum):
    """TomTom's services, as messages to the driver name them."""

    PLACE_SEARCH = "place search"
    ROUTING = "routing"


class TomTomGateway:
    def __init__(
        self, access_key: str, session: requests.Session | None = None, throttle_pause_s: float = THROTTLE_PAUSE_S
    ) -> None:
        self._access_key = access_key
        self._http_session = session or requests.Session()
        self._throttle_pause_s = throttle_pause_s

    def get(
        self,
        tomtom_service: TomTomService,
        path: str,
        query_pairs: Sequence[tuple[str, str]],
        time_limit_s: float,
        retry_when_rate_limited: bool = True,
    ) -> requests.Response:
        """A successful answer; every failure is raised as a TripPlanningError."""
        try:
            reply = self._ask(f"{TOMTOM_HOST}{path}", query_pairs, time_limit_s, retry_when_rate_limited)
        except requests.Timeout:
            raise ProviderTimeout(f"The {tomtom_service} service took too long to answer.") from None
        except requests.RequestException:
            raise ProviderError(f"The {tomtom_service} service could not be reached. Please try again.") from None
        if reply.status_code != 200:
            raise _failure(tomtom_service, reply)
        return reply

    def _ask(
        self, request_url: str, query_pairs: Sequence[tuple[str, str]], time_limit_s: float, may_retry: bool
    ) -> requests.Response:
        """TomTom's answer, asked for once more after a short pause when the rate limit was hit and
        enough time is left: both attempts together stay within about `time_limit_s`."""
        signed_pairs = [("key", self._access_key), *query_pairs]
        asked_at = time.monotonic()
        reply = self._http_session.get(request_url, params=signed_pairs, timeout=time_limit_s)
        if reply.status_code != 429 or not may_retry:
            return reply
        time_left = time_limit_s - (time.monotonic() - asked_at) - self._throttle_pause_s
        if time_left < SHORTEST_RETRY_S:
            return reply
        time.sleep(self._throttle_pause_s)
        return self._http_session.get(request_url, params=signed_pairs, timeout=time_left)


def _failure(tomtom_service: TomTomService, reply: requests.Response) -> TripPlanningError:
    http_status = reply.status_code
    failure_code, explanation = _stated_failure(reply)
    log.warning("TomTom %s failed: HTTP %s %s %s", tomtom_service, http_status, failure_code, explanation)
    if http_status == 400 and failure_code == NO_ROUTE:
        return NoTruckRoute(explanation)
    if http_status == 400 and failure_code == UNREACHABLE_ROAD:
        return NoTruckRoute(explanation, unreachable_end="destination" if "Destination" in explanation else "origin")
    if http_status == 429:
        return ProviderBusy(
            f"The {tomtom_service} service is busy, or this server's free TomTom quota is used up. Please try again shortly.",
            retry_in_s=10,
        )
    if http_status in (401, 403):
        return ProviderError(
            f"TomTom refused the {tomtom_service} request: the server's API key is invalid or its quota is used up."
        )
    if failure_code == TOO_SLOW or http_status == 504:
        return ProviderTimeout(f"The {tomtom_service} service took too long to answer.")
    return ProviderError(f"The {tomtom_service} service failed (HTTP {http_status}). Please try again.")


def _stated_failure(reply: requests.Response) -> tuple[str, str]:
    """The code and message of a TomTom error. Most are JSON objects; some are plain text or XML."""
    try:
        payload = reply.json()
    except requests.JSONDecodeError:
        payload = None
    if not isinstance(payload, dict):
        failure_code, explanation = "", reply.text[:300]
    else:
        stated = payload.get("detailedError")
        stated = stated if isinstance(stated, dict) else {}
        failure_code, explanation = (str(stated.get(part, "")) for part in ("code", "message"))
    # The routing service names the real cause only in its message: "...: MAP_MATCHING_FAILURE: Origin (...)"
    causes = [cause for cause in (UNREACHABLE_ROAD, NO_ROUTE, TOO_SLOW) if cause in explanation]
    return (causes[-1] if causes else failure_code), explanation
