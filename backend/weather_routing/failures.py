"""Ways planning a trip can fail, in business terms. The web layer decides what each means in HTTP
(weather_routing/web/error_responses.py). Every message is written for the driver."""

from typing import Literal

TripEnd = Literal["origin", "destination"]


class TripPlanningError(Exception):
    def __init__(self, explanation: str) -> None:
        super().__init__(explanation)
        self.message = explanation


class InvalidTrip(TripPlanningError):
    """Something the driver can fix; `field_messages` maps trip fields to what is wrong with them."""

    def __init__(self, explanation: str, field_messages: dict[str, str] | None = None) -> None:
        super().__init__(explanation)
        self.field_messages = field_messages or {}


class NoTruckRoute(TripPlanningError):
    """No truck route exists. `unreachable_end` is the end no truck road leads to, when that is why."""

    def __init__(self, explanation: str, unreachable_end: TripEnd | None = None) -> None:
        super().__init__(explanation)
        self.unreachable_end: TripEnd | None = unreachable_end


class ProviderError(TripPlanningError):
    """An outside service failed or answered with something unusable."""


class ProviderTimeout(ProviderError):
    """An outside service did not answer in time."""


class ProviderBusy(TripPlanningError):
    """An outside service is rate limiting this server; the trip can be planned later."""

    def __init__(self, explanation: str, retry_in_s: int | None = None) -> None:
        super().__init__(explanation)
        self.retry_in_s = retry_in_s


class ServerNotConfigured(TripPlanningError):
    """This deployment lacks a setting that planning needs."""
