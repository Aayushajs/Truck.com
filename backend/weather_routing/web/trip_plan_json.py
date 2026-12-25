"""How a trip plan looks as JSON (README "API"). This is the public contract: the frontend reads it."""

from datetime import datetime
from typing import Any

from weather_routing.geography.coordinates import METERS_IN_MILE, GeoPoint
from weather_routing.geography.polyline import simplified
from weather_routing.places.place_directory import LocatedPlace
from weather_routing.planning.risk_heatmap import Heatmap
from weather_routing.planning.trip_plan import RatedCheckpoint, RatedRoute, TripPlan
from weather_routing.risk.route_exposure import RiskExposure
from weather_routing.weather.forecast_hours import in_utc

ROUTE_LINE_TOLERANCE_M = 15.0  # route lines sent to the map are simplified to within 15 m


def trip_plan_json(finished_plan: TripPlan) -> dict[str, Any]:
    return {
        "origin": _render_place(finished_plan.trip_origin),
        "destination": _render_place(finished_plan.trip_destination),
        "departure": utc_timestamp(finished_plan.request.departs_at),
        "load_lb": finished_plan.request.load_weight_lb,
        "interval_miles": finished_plan.request.checkpoint_spacing_miles,
        "routes": [_render_route(found_route, finished_plan) for found_route in finished_plan.routes],
        "recommendation": {
            "route_id": finished_plan.recommendation.route_letter,
            "warnings": list(finished_plan.recommendation.cautions),
        },
        "warnings": finished_plan.cautions,
        "heatmap": _render_heatmap(finished_plan.risk_heatmap),
    }


def utc_timestamp(moment: datetime) -> str:
    """For example 2026-10-25T14:00:00Z."""
    return in_utc(moment).strftime("%Y-%m-%dT%H:%M:%SZ")


def _render_place(place: LocatedPlace) -> dict[str, Any]:
    latitude, longitude = place.position
    return dict(query=place.query, name=place.name, country_code=place.country_iso, lat=latitude, lon=longitude)


def _render_route(rated: RatedRoute, finished_plan: TripPlan) -> dict[str, Any]:
    route_letter, found_route = rated.option.route_letter, rated.option.route
    return {
        "id": route_letter,
        "source": rated.option.found_by.value,
        "distance_miles": round(found_route.road_length_m / METERS_IN_MILE, 1),
        "travel_time_s": round(found_route.duration_s),
        "arrival": utc_timestamp(finished_plan.arrival(rated)),
        "geometry": [
            _map_coordinate(geo_point) for geo_point in simplified(found_route.line.points, ROUTE_LINE_TOLERANCE_M)
        ],
        "checkpoints": [_render_checkpoint(route_checkpoint) for route_checkpoint in rated.placed_checkpoints],
        "summary": _render_exposure(rated.exposure),
        "rank": finished_plan.recommendation.route_letters_by_rank.index(route_letter) + 1,
        "recommended": route_letter == finished_plan.recommendation.route_letter,
    }


def _render_checkpoint(rated: RatedCheckpoint) -> dict[str, Any]:
    route_checkpoint, conditions, risk = rated.checkpoint, rated.conditions, rated.risk
    return {
        "mile": round(route_checkpoint.along_m / METERS_IN_MILE, 1),
        "lat": round(route_checkpoint.position[0], 5),
        "lon": round(route_checkpoint.position[1], 5),
        "eta": utc_timestamp(route_checkpoint.arrives_at),
        "forecast_time": utc_timestamp(
            rated.forecast_hours.sustained_wind_hour
        ),  # sustained wind, at the hour nearest the ETA
        "totals_time": utc_timestamp(
            rated.forecast_hours.hourly_totals_hour
        ),  # rain, snow and gusts of the hour ending then
        "wind_mph": conditions.sustained_wind_mph,
        "gust_mph": conditions.peak_gust_mph,
        "rain_in_hr": conditions.rain_rate_in_hr,
        "snow_in_hr": conditions.snow_rate_in_hr,
        "wind_level": risk.wind,
        "rain_level": risk.rain,
        "snow_level": risk.snow,
        "load_rule_applied": risk.raised_by_load,
        "level": risk.level,
        "covered_miles": round(route_checkpoint.covered_m / METERS_IN_MILE, 2),
    }


def _render_exposure(exposure: RiskExposure) -> dict[str, Any]:
    return {
        "miles_by_level": {
            "low": exposure.low_miles,
            "moderate": exposure.moderate_miles,
            "high": exposure.high_miles,
            "severe": exposure.severe_miles,
            "no_travel": exposure.no_travel_miles,
            "no_data": exposure.no_data_miles,
        },
        "average_risk": exposure.mean_risk,
        "unsafe": exposure.is_unsafe,
    }


def _render_heatmap(risk_heatmap: Heatmap) -> dict[str, Any]:
    return {
        "cell_deg": risk_heatmap.grid.cell_size_deg,
        "band_miles": risk_heatmap.grid.band_width_miles,
        "cells": [
            [heat_cell.west, heat_cell.south, heat_cell.east, heat_cell.north]
            for heat_cell in risk_heatmap.grid.grid_cells
        ],
        "hours": [
            utc_timestamp(shown_hour) for shown_hour in risk_heatmap.hours
        ],  # forecast hour shown at slider position h
        "levels": risk_heatmap.levels,  # [hour][cell], 0 (Low) to 4 (No Travel) or null (No data)
    }


def _map_coordinate(geo_point: GeoPoint) -> list[float]:
    return [round(geo_point[1], 5), round(geo_point[0], 5)]
