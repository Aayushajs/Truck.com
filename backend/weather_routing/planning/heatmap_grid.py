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


