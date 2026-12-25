"""Heatmap grid around the routes, its weather-location budget, and the 49 hourly frames."""

import math
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from weather_routing.geography.coordinates import METERS_IN_MILE, METERS_PER_DEGREE_LATITUDE, short_distance_m
from weather_routing.geography.polyline import Polyline
from weather_routing.planning.heatmap_grid import (
    FORECAST_LOCATION_TARGET,
    GRID_OPTIONS,
    GRID_SAMPLE_SPACING_M,
    MIN_CELL_BUDGET,
    Lattice,
    cell_budget,
    finest_affordable_grid,
)
from weather_routing.planning.placed_checkpoints import checkpoint_offsets_m
from weather_routing.planning.risk_heatmap import rate_cells, slider_hours
from weather_routing.risk.weather_risk import rate_weather
from weather_routing.weather.forecast_hours import ForecastHours
from weather_routing.weather.hourly_forecast import HourlyForecast, forecast_location

MI = METERS_IN_MILE
UNFORECAST = HourlyForecast({})


def east_west_route(miles_long: float, lat: float = 36.0, wiggle_mi: float = 0.0) -> list[tuple[float, float]]:
    deg = miles_long * MI / (METERS_PER_DEGREE_LATITUDE * math.cos(math.radians(lat)))
    wiggle_deg = wiggle_mi * MI / METERS_PER_DEGREE_LATITUDE
    return [(lat + wiggle_deg * math.sin(i / 20), -100.0 + deg * i / 400) for i in range(401)]


def samples(line):
    return Polyline(line).sampled_every(GRID_SAMPLE_SPACING_M)


def center(cell):
    return ((cell.south + cell.north) / 2, (cell.west + cell.east) / 2)


def test_budget_keeps_a_default_plan_near_300_weather_locations():
    assert FORECAST_LOCATION_TARGET == 300
    assert cell_budget(110) == 190
    assert cell_budget(299) == MIN_CELL_BUDGET  # the heatmap may always use this many
    assert cell_budget(1000) == MIN_CELL_BUDGET


def test_grid_options_go_from_fine_to_coarse():
    sizes = [size for size, _ in GRID_OPTIONS]
    assert sizes == sorted(sizes)
    assert GRID_OPTIONS[0] == (0.25, 30.0)
    assert GRID_OPTIONS[-1][1] == 0  # last resort: only the cells the routes pass through


def test_the_cells_along_a_route_includes_every_cell_a_route_passes_through():
    grid_cells = Lattice(0.5).cells_along([[(36.05, -99.95), (36.95, -98.05)]], 0.0)
    assert grid_cells is not None
    assert {(72, -200), (73, -197)} <= grid_cells


def test_a_route_that_cuts_a_cells_corner_keeps_that_cell():
    # Between two 2-mile samples the route clips the corner of cell (36, -101).
    line = [(35.965, -100.06), (36.025, -99.96)]
    assert Lattice(1.0).cells_along([samples(line)], 0.0) == {(35, -101), (36, -101), (36, -100)}


@pytest.mark.parametrize("sample", [(36.0, -100.0), (36.13, -99.91), (47.2, -122.3), (-33.9, 151.2)])
def test_the_cells_along_a_route_keeps_exactly_the_cells_whose_centre_is_within_the_band(sample):
    size, band = 0.25, 30 * MI
    grid_cells = Lattice(size).cells_along([[sample]], band)
    assert grid_cells is not None
    home = (math.floor(sample[0] / size), math.floor(sample[1] / size))
    for row in range(home[0] - 6, home[0] + 7):
        for col in range(home[1] - 9, home[1] + 10):
            centre = ((row + 0.5) * size, (col + 0.5) * size)
            expected = (row, col) == home or short_distance_m(sample, centre) <= band
            assert ((row, col) in grid_cells) == expected


def test_the_cells_along_a_route_gives_up_when_over_the_limit():
    line = [(36.0, -100.0 + i * 0.01) for i in range(500)]
    assert Lattice(0.25).cells_along([line], 30 * MI, stop_above=10) is None


@pytest.mark.parametrize("budget", [10_000, 400, 200, 120, 60, 30, 12, 5])
def test_the_finest_grid_that_fits_is_chosen_for_the_budget(budget):
    lines = [east_west_route(600, wiggle_mi=10)]
    grid = finest_affordable_grid([Polyline(line) for line in lines], budget)
    counts = [
        len(Lattice(size).cells_along([samples(line) for line in lines], band * MI) or ())
        for size, band in GRID_OPTIONS
    ]
    fitting = [i for i, count in enumerate(counts) if count <= budget]
    expected = GRID_OPTIONS[fitting[0]] if fitting else GRID_OPTIONS[-1]
    assert (grid.cell_size_deg, grid.band_width_miles) == expected
    if fitting:
        assert len(grid.grid_cells) <= budget


def test_a_three_route_trip_of_900_miles_stays_within_300_weather_locations():
    lines = [east_west_route(900, lat) for lat in (35.0, 36.2, 37.4)]
    checkpoint_locations = set()
    for line in lines:
        route = Polyline(line)
        for d in checkpoint_offsets_m(route.road_length_m, 25):
            checkpoint_locations.add(forecast_location(route.point_at(d)))
    grid = finest_affordable_grid([Polyline(line) for line in lines], cell_budget(len(checkpoint_locations)))
    assert len(checkpoint_locations) + len(grid.grid_cells) <= FORECAST_LOCATION_TARGET


def test_the_coarsest_option_is_the_last_resort():
    lines = [east_west_route(2800, lat=lat) for lat in (34.0, 37.0, 40.0)]
    grid = finest_affordable_grid([Polyline(line) for line in lines], max_cells=5)
    assert (grid.cell_size_deg, grid.band_width_miles) == GRID_OPTIONS[-1]
    assert len(grid.grid_cells) > 5


@pytest.mark.parametrize(("lat", "budget"), [(25.0, 40), (36.0, 40), (47.5, 40), (36.0, 3)])
def test_every_route_sample_lies_in_a_kept_cell(lat, budget):
    line = east_west_route(300, lat=lat, wiggle_mi=15)
    grid = finest_affordable_grid([Polyline(line)], max_cells=budget)
    for lat, lon in samples(line):
        assert any(c.south <= lat <= c.north and c.west <= lon <= c.east for c in grid.grid_cells)


def test_cells_are_squares_on_a_fixed_lattice():
    grid = finest_affordable_grid([Polyline([(36.1, -99.9), (36.12, -99.9)])], max_cells=1_000)
    assert grid.cell_size_deg == 0.25
    home = next(c for c in grid.grid_cells if c.south <= 36.1 < c.north and c.west <= -99.9 < c.east)
    assert (home.west, home.south, home.east, home.north) == (-100.0, 36.0, -99.75, 36.25)


def test_a_cell_a_route_crosses_takes_its_forecast_on_the_road_nearest_its_centre():
    # On 2-degree cells (long trips) a route along a cell's southern edge runs about 55 miles from its centre.
    line = east_west_route(900, lat=34.2)
    grid = finest_affordable_grid([Polyline(line)], max_cells=5)
    assert grid.cell_size_deg == 2.0
    road = samples(line)
    for cell in grid.grid_cells:
        assert cell.forecast_point in road  # a route sample, on the road
        inside = [p for p in road if cell.south <= p[0] < cell.north and cell.west <= p[1] < cell.east]
        assert cell.forecast_point in inside
        from_center = short_distance_m(cell.forecast_point, center(cell))
        assert from_center == min(short_distance_m(p, center(cell)) for p in inside)
        assert from_center > 50 * MI  # the centre is far off the road


def test_a_cell_kept_for_the_band_takes_its_forecast_at_its_centre():
    line = east_west_route(60, lat=36.0)
    grid = finest_affordable_grid([Polyline(line)], max_cells=1_000)
    road = samples(line)
    band_only = [
        c for c in grid.grid_cells if not any(c.south <= p[0] < c.north and c.west <= p[1] < c.east for p in road)
    ]
    assert band_only
    assert all(cell.forecast_point == pytest.approx(center(cell)) for cell in band_only)


def test_frames_start_at_departure_and_step_one_hour_to_48_hours():
    departs_at = datetime(2026, 10, 25, 14, 20, tzinfo=UTC)
    hours = slider_hours(departs_at)
    assert len(hours) == 49
    assert hours[0] == datetime(2026, 10, 25, 14, 0, tzinfo=UTC)  # nearest forecast hour
    assert hours[48] == datetime(2026, 10, 27, 14, 0, tzinfo=UTC)
    assert all(b - a == timedelta(hours=1) for a, b in zip(hours, hours[1:]))
    assert slider_hours(datetime(2026, 10, 25, 14, 30, tzinfo=UTC))[0].hour == 15  # half past rounds up


def test_frames_step_in_utc_across_a_daylight_saving_change():
    departs_at = datetime(2026, 10, 31, 12, 0, tzinfo=ZoneInfo("America/New_York"))  # 16:00 UTC
    hours = slider_hours(departs_at)
    assert all(b - a == timedelta(hours=1) for a, b in zip(hours, hours[1:]))
    assert hours[0] == datetime(2026, 10, 31, 16, 0, tzinfo=UTC)
    assert hours[48] == datetime(2026, 11, 2, 16, 0, tzinfo=UTC)


def test_rate_cells_apply_the_same_rules_and_load_as_checkpoints():
    t0 = int(datetime(2026, 10, 25, 14, 0, tzinfo=UTC).timestamp())
    # Wind at 14:00 and 15:00; the rain and snow of 14:00-15:00 are stamped 15:00, those of 15:00-16:00 16:00.
    windy = HourlyForecast.from_columns(
        unix_times=[t0, t0 + 3600, t0 + 7200],
        sustained_wind_mph=[47.0, 10.0, 10.0],
        peak_gust_mph=[60.0, 15.0, 15.0],
        rain_in=[0.0, 0.0, 0.3],
        showers_in=[0.0, 0.0, 0.0],
        snow_in=[0.0, 0.0, None],
    )
    hours = [datetime(2026, 10, 25, 14, tzinfo=UTC), datetime(2026, 10, 25, 15, tzinfo=UTC)]
    light_load = rate_cells([windy, UNFORECAST], hours, load_weight_lb=20_000)
    heavy_load = rate_cells([windy, UNFORECAST], hours, load_weight_lb=35_000)
    assert light_load == [[3, None], [None, None]]  # Severe wind; then snow is missing -> No data
    assert heavy_load == [[4, None], [None, None]]  # load rule: 45-55 mph and > 30,000 lb -> No Travel


def test_rate_cells_are_no_data_past_the_end_of_the_forecast():
    t0 = int(datetime(2026, 10, 25, 14, 0, tzinfo=UTC).timestamp())
    series = HourlyForecast.from_columns([t0, t0 + 3600], [5.0, 5.0], [8.0, 8.0], [0.0, 0.0], [0.0, 0.0], [0.0, 0.0])
    hours = [datetime(2026, 10, 25, 14, tzinfo=UTC), datetime(2026, 10, 25, 15, tzinfo=UTC)]
    assert rate_cells([series], hours, load_weight_lb=0) == [[0], [None]]  # 15:00 needs the rain stamped 16:00


def test_a_square_reads_the_same_forecast_hours_as_a_dot_at_that_moment():
    # Heavy rain from 14:00 to 15:00 (stamped 15:00), none in the hour before (stamped 14:00).
    t0 = int(datetime(2026, 10, 25, 14, 0, tzinfo=UTC).timestamp())
    series = HourlyForecast.from_columns([t0, t0 + 3600], [5.0, 5.0], [8.0, 8.0], [0.0, 1.5], [0.0, 0.0], [0.0, 0.0])
    moment = datetime(2026, 10, 25, 14, tzinfo=UTC)  # a trip leaving at 14:00: the slider's +0 h
    at_dot = series.conditions_during(ForecastHours.for_moment(moment))
    dot_level = rate_weather(at_dot.sustained_wind_mph, at_dot.rain_rate_in_hr, at_dot.snow_rate_in_hr, 0).level
    assert dot_level is not None
    assert rate_cells([series], [moment], load_weight_lb=0) == [[int(dot_level)]] == [[4]]  # No Travel rain, as the dot
