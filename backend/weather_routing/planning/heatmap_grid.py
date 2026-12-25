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


