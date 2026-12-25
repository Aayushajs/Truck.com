"""One location's hourly forecast and what it says about a moment."""

from datetime import UTC, datetime, timedelta, timezone

from weather_routing.weather.forecast_hours import ForecastHours
from weather_routing.weather.hourly_forecast import HourlyForecast, WeatherConditions, forecast_location

T0 = 1_792_886_400  # 2026-10-25T00:00Z


def forecast() -> HourlyForecast:
    return HourlyForecast.from_columns(
        unix_times=[T0, T0 + 3600],
        sustained_wind_mph=[12.0, None],
        peak_gust_mph=[20.0, 25.0],
        rain_in=[0.010, 0.2],
        showers_in=[0.090, 0.0],
        snow_in=[0.0, 0.0],
    )


def met_at(arrives_at: datetime) -> tuple[datetime, datetime, WeatherConditions]:
    hours = ForecastHours.for_moment(arrives_at)
    return hours.sustained_wind_hour, hours.hourly_totals_hour, forecast().conditions_during(hours)


def test_values_are_looked_up_by_utc_hour_and_rain_includes_showers():
    hour = forecast().stamped(datetime(2026, 10, 25, 0, 0, tzinfo=UTC))
    assert hour == WeatherConditions(
        sustained_wind_mph=12.0, peak_gust_mph=20.0, rain_rate_in_hr=0.1, snow_rate_in_hr=0.0
    )


def test_missing_values_stay_missing():
    hour = forecast().stamped(datetime(2026, 10, 25, 1, 0, tzinfo=UTC))
    assert hour is not None and hour.sustained_wind_mph is None and hour.rain_rate_in_hr == 0.2


def test_hours_outside_the_forecast_have_no_data():
    assert forecast().stamped(datetime(2026, 10, 25, 5, 0, tzinfo=UTC)) is None


