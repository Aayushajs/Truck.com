"""Which forecast hours describe a moment. All time math in the app is done in UTC.

Forecasts stamp each hour H with the sustained wind at H, and with the strongest gust and the rain,
showers and snowfall of the hour before H.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from functools import cached_property

ONE_HOUR = timedelta(hours=1)


@dataclass(frozen=True)
class ForecastHours:
    """The two forecast hours a moment is rated on: sustained wind at the hour nearest to it, and the
    rain, snow and strongest gust of the hour it falls in, which are stamped at that hour's end."""

    sustained_wind_hour: datetime
    hourly_totals_hour: datetime

    @classmethod
    def for_moment(cls, moment: datetime) -> "ForecastHours":
        return cls(sustained_wind_hour=closest_hour(moment), hourly_totals_hour=closing_hour(moment))

    # Forecasts are keyed by Unix time. Kept here because the heatmap looks up the same hours in every cell.
    @cached_property
    def wind_unix_time(self) -> int:
        return unix_time(self.sustained_wind_hour)

    @cached_property
    def totals_unix_time(self) -> int:
        return unix_time(self.hourly_totals_hour)


def in_utc(moment: datetime) -> datetime:
    """The moment in UTC. One without a time zone is a mistake of the caller, not local time."""
    if moment.utcoffset() is None:
        raise ValueError(f"{moment} has no time zone")
    return moment.astimezone(UTC)


def unix_time(moment: datetime) -> int:
    return int(in_utc(moment).timestamp())


def start_of_hour(moment: datetime) -> datetime:
    return in_utc(moment).replace(minute=0, second=0, microsecond=0)


def closing_hour(moment: datetime) -> datetime:
    """When the hour that `moment` is in ends. At exactly 8:00 the hour from 8:00 to 9:00 has begun."""
    return start_of_hour(moment) + ONE_HOUR


def closest_hour(moment: datetime) -> datetime:
    """The full hour nearest to `moment`; from half past it is the next one."""
    return start_of_hour(in_utc(moment) + ONE_HOUR / 2)
