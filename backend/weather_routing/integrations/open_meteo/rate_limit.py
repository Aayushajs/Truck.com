"""Open-Meteo's rate limits: which one was hit and when to try again.

Each location in a request counts as one call against the free API's limits: 600 a minute, 5,000 an
hour, 10,000 a day per IP address. Open-Meteo resets its counts on the minute, hour and day.
"""

import math
from datetime import UTC, datetime

from weather_routing.failures import ProviderBusy

LIMIT_RESET_MARGIN_S = 2  # retry just after the count resets
MAX_WAIT_S = 15 + LIMIT_RESET_MARGIN_S


class RateLimited(ProviderBusy):
    """`resets_soon` when waiting it out once on the server beats failing the trip."""

    def __init__(self, explanation: str, retry_in_s: int, resets_soon: bool = False) -> None:
        super().__init__(explanation, retry_in_s)
        self.wait_s = retry_in_s
        self.resets_soon = resets_soon


def rate_limited(stated_reason: str, current_time: datetime) -> RateLimited:
    """What Open-Meteo's `stated_reason` for refusing a request at `current_time` means for the driver."""
    current_time = current_time.astimezone(UTC)
    if stated_reason.startswith("Hourly"):
        wait_time_s = 3600 - (current_time.minute * 60 + current_time.second) + LIMIT_RESET_MARGIN_S
        return RateLimited(
            f"The free weather service's hourly limit was reached. Please try again in {_about(wait_time_s)}.",
            wait_time_s,
        )
    if stated_reason.startswith("Daily"):
        wait_time_s = (
            86400 - (current_time.hour * 3600 + current_time.minute * 60 + current_time.second) + LIMIT_RESET_MARGIN_S
        )
        return RateLimited(
            "The free weather service's daily limit was reached. Please try again after midnight UTC.", wait_time_s
        )
    if "concurrent" in stated_reason.lower():  # it serves one request per IP address at a time
        return RateLimited("The weather service is busy. Please try again in a few seconds.", 5, resets_soon=True)
    wait_time_s = 60 - current_time.second + LIMIT_RESET_MARGIN_S
    return RateLimited(
        f"The free weather service's per-minute limit was reached. Please try again in about {wait_time_s} seconds.",
        wait_time_s,
        resets_soon=wait_time_s <= MAX_WAIT_S,
    )


def _about(wait_seconds: int) -> str:
    whole_minutes = math.ceil(wait_seconds / 60)
    return "about a minute" if whole_minutes == 1 else f"about {whole_minutes} minutes"
