"""The heatmap's grid: square cells around the routes, as fine as the weather budget allows.

Cells sit on a fixed latitude/longitude lattice, so routes that share road share cells. A trip at the
default 25-mile interval should need about 300 forecast locations in total, half of Open-Meteo's free
per-minute limit, so two trips can be planned back to back.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import chain, pairwise
from typing import NamedTuple

from weather_routing.geography.coordinates import (
    METERS_IN_MILE,
    METERS_PER_DEGREE_LATITUDE,
    GeoPoint,
    longitude_scale,
    short_distance_m,
)
from weather_routing.geography.polyline import Polyline

FORECAST_LOCATION_TARGET = 300  # forecast locations per trip at the 25-mile interval
MIN_CELL_BUDGET = 80  # the heatmap may always use this many cells
GRID_SAMPLE_SPACING_M = 2 * METERS_IN_MILE

LatticeCell = tuple[int, int]  # (row, column), counted in cells from latitude 0, longitude 0


class GridOption(NamedTuple):
    """A cell is kept when a route passes through it or its center is within the band of a route."""

    cell_size_deg: float
    band_width_miles: float


# Finest first. The coarsest options keep only the cells the routes pass through: at that size a
# 30-mile band adds almost nothing.
GRID_OPTIONS = (
    *(GridOption(size, 30.0) for size in (0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.75, 1.0)),
    GridOption(1.5, 0.0),
    GridOption(2.0, 0.0),
)


@dataclass(frozen=True, slots=True)
class HeatCell:
    west: float
    south: float
    east: float
    north: float
    # Where the cell's forecast is taken: on the road, at the route sample nearest its center, when a
    # route passes through it, so the cell describes the road it holds (a 2-degree cell's center can be
    # 80 miles from it); otherwise, for cells kept for the band, its center.
    forecast_point: GeoPoint


@dataclass(frozen=True, slots=True)
class HeatmapGrid:
    cell_size_deg: float
    band_width_miles: float
    grid_cells: tuple[HeatCell, ...]


def cell_budget(checkpoint_forecast_points: int) -> int:
    """What is left of the forecast locations for the heatmap after the 25-mile checkpoints took theirs."""
    return max(MIN_CELL_BUDGET, FORECAST_LOCATION_TARGET - checkpoint_forecast_points)


def finest_affordable_grid(route_lines: Sequence[Polyline], max_cells: int) -> HeatmapGrid:
    """The finest of GRID_OPTIONS that needs at most `max_cells` cells (else the coarsest)."""
    sampled_routes = [line.sampled_every(GRID_SAMPLE_SPACING_M) for line in route_lines]
    *affordable_options, last_resort = GRID_OPTIONS
    for option in affordable_options:
        lattice = Lattice(option.cell_size_deg)
        kept = lattice.cells_along(sampled_routes, option.band_width_miles * METERS_IN_MILE, stop_above=max_cells)
        if kept is not None:
            return HeatmapGrid(*option, lattice.heat_cells(kept, sampled_routes))
    lattice = Lattice(last_resort.cell_size_deg)
    kept = lattice.cells_along(sampled_routes, last_resort.band_width_miles * METERS_IN_MILE)
    return HeatmapGrid(*last_resort, lattice.heat_cells(kept or set(), sampled_routes))


class Lattice:
    """Square cells of one size, at the same places on the map for every trip."""

    def __init__(self, cell_size_deg: float) -> None:
        self.cell_size_deg = cell_size_deg

    def cell_containing(self, geo_point: GeoPoint) -> LatticeCell:
        return (math.floor(geo_point[0] / self.cell_size_deg), math.floor(geo_point[1] / self.cell_size_deg))

    def center_of(self, lattice_cell: LatticeCell) -> GeoPoint:
        return ((lattice_cell[0] + 0.5) * self.cell_size_deg, (lattice_cell[1] + 0.5) * self.cell_size_deg)

    def cells_along(
        self, sampled_routes: Sequence[Sequence[GeoPoint]], band_width_m: float, stop_above: int | None = None
    ) -> set[LatticeCell] | None:
        """Cells the routes pass through, plus cells whose center is within `band_width_m` of a route.

        The routes are sampled at a spacing much smaller than a cell. Returns None as soon as more than
        `stop_above` cells are needed.
        """
        kept: set[LatticeCell] = set()
        for sampled_points in sampled_routes:
            for step_start, step_end in pairwise([sampled_points[0], *sampled_points]):
                kept.update(self._cells_crossed(step_start, step_end))
                if band_width_m > 0:
                    self._add_band(kept, step_end, band_width_m)
                if stop_above is not None and len(kept) > stop_above:
                    return None
        return kept

    def heat_cells(self, kept: set[LatticeCell], sampled_routes: Sequence[Sequence[GeoPoint]]) -> tuple[HeatCell, ...]:
        road_points = self._road_point_by_cell(sampled_routes)
        return tuple(self._heat_cell(lattice_cell, road_points.get(lattice_cell)) for lattice_cell in sorted(kept))

    def _cells_crossed(self, step_start: GeoPoint, step_end: GeoPoint) -> tuple[LatticeCell, ...]:
        """The cell a step between two samples ends in and, when that lies diagonally from the one it
        starts in, the cell it cuts through on the way."""
        ends_in = self.cell_containing(step_end)
        starts_in = self.cell_containing(step_start)
        if starts_in[0] == ends_in[0] or starts_in[1] == ends_in[1]:
            return (ends_in,)
        row_share, column_share = (  # how much of the step is driven when it enters the new row and column
            (max(starts_in[axis], ends_in[axis]) * self.cell_size_deg - step_start[axis])
            / (step_end[axis] - step_start[axis])
            for axis in (0, 1)
        )
        if row_share == column_share:  # exactly through the corner
            return (ends_in,)
        cut_through = (ends_in[0], starts_in[1]) if row_share < column_share else (starts_in[0], ends_in[1])
        return (ends_in, cut_through)

    def _add_band(self, kept: set[LatticeCell], geo_point: GeoPoint, band_width_m: float) -> None:
        home_row, home_column = self.cell_containing(geo_point)
        cell_height_m = self.cell_size_deg * METERS_PER_DEGREE_LATITUDE
        rows_away = math.ceil(band_width_m / cell_height_m) + 1
        columns_away = math.ceil(band_width_m / (cell_height_m * longitude_scale(geo_point[0]))) + 1
        for lattice_row in range(home_row - rows_away, home_row + rows_away + 1):
            for lattice_column in range(home_column - columns_away, home_column + columns_away + 1):
                nearby = (lattice_row, lattice_column)
                if nearby not in kept and short_distance_m(geo_point, self.center_of(nearby)) <= band_width_m:
                    kept.add(nearby)

    def _road_point_by_cell(self, sampled_routes: Sequence[Sequence[GeoPoint]]) -> dict[LatticeCell, GeoPoint]:
        """For every cell with a route in it, the route sample nearest its center."""
        nearest_found: dict[LatticeCell, tuple[float, GeoPoint]] = {}
        for geo_point in chain.from_iterable(sampled_routes):
            lattice_cell = self.cell_containing(geo_point)
            from_center_m = short_distance_m(geo_point, self.center_of(lattice_cell))
            if lattice_cell not in nearest_found or from_center_m < nearest_found[lattice_cell][0]:
                nearest_found[lattice_cell] = (from_center_m, geo_point)
        return {lattice_cell: geo_point for lattice_cell, (_, geo_point) in nearest_found.items()}

    def _heat_cell(self, lattice_cell: LatticeCell, road_point: GeoPoint | None) -> HeatCell:
        south, west = (round(position * self.cell_size_deg, 6) for position in lattice_cell)
        north, east = (round((position + 1) * self.cell_size_deg, 6) for position in lattice_cell)
        latitude, longitude = self.center_of(lattice_cell)
        return HeatCell(west, south, east, north, road_point or (round(latitude, 6), round(longitude, 6)))
