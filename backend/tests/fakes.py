"""Synthetic routes, forecasts and TomTom / Open-Meteo responses for tests.

Everything here is generated; no real TomTom results are stored (TomTom's terms forbid it).
"""

import json
import math
import threading
from collections.abc import Callable, Iterable, Sequence
from datetime import UTC, date, datetime, timedelta
from urllib.parse import parse_qs

import responses

from weather_routing.failures import ProviderTimeout, TripPlanningError
from weather_routing.geography.coordinates import METERS_PER_DEGREE_LATITUDE, GeoPoint, great_circle_distance_m
from weather_routing.geography.polyline import distances_along_m
from weather_routing.integrations.open_meteo.forecast_api import FORECAST_ENDPOINT
from weather_routing.integrations.open_meteo.forecast_provider import OpenMeteoForecastProvider
from weather_routing.places.place_directory import CitySuggestion, LocatedPlace
from weather_routing.routing.route_provider import DetourArea, RouteQuery
from weather_routing.routing.truck_route import TimedPath, TimingMark, TruckRoute
from weather_routing.weather.hourly_forecast import HourlyForecast, WeatherConditions

SPEED_MPS = 25.0  # about 56 mph
DALLAS = (32.7780, -96.7962)
DENVER = (39.7385, -104.9849)
DEPARTURE = datetime(2026, 10, 25, 14, 20, tzinfo=UTC)
NOW = datetime(2026, 10, 24, 18, 0, tzinfo=UTC)
CALM = WeatherConditions(sustained_wind_mph=8.0, peak_gust_mph=15.0, rain_rate_in_hr=0.0, snow_rate_in_hr=0.0)


def km_east(start: GeoPoint, km: float) -> GeoPoint:
    return (start[0], start[1] + km * 1000 / (METERS_PER_DEGREE_LATITUDE * math.cos(math.radians(start[0]))))


def km_north(start: GeoPoint, km: float) -> GeoPoint:
    return (start[0] + km * 1000 / METERS_PER_DEGREE_LATITUDE, start[1])


def road(*waypoints: GeoPoint, step_km: float = 1.0) -> list[GeoPoint]:
    """Straight legs through the waypoints, with a point every `step_km`."""
    points = [waypoints[0]]
    for a, b in zip(waypoints, waypoints[1:]):
        steps = max(1, round(great_circle_distance_m(a, b) / (step_km * 1000)))
        points += [(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps) for i in range(1, steps + 1)]
    return points


def three_roads(start: GeoPoint = DALLAS, end: GeoPoint = DENVER, bow_km: float = 100.0) -> list[list[GeoPoint]]:
    """A direct road and two roads bowing `bow_km` to either side of it at the middle."""
    middle = ((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
    east = (end[1] - start[1]) * math.cos(math.radians(middle[0]))
    north = end[0] - start[0]
    length = math.hypot(east, north)
    side_east, side_north = north / length, -east / length  # perpendicular to the direction of travel
    return [
        road(start, end),
        road(start, km_north(km_east(middle, bow_km * side_east), bow_km * side_north), end),
        road(start, km_north(km_east(middle, -bow_km * side_east), -bow_km * side_north), end),
    ]


def truck_route(points: Sequence[GeoPoint], speed_mps: float = SPEED_MPS, progress_every: int = 10) -> TruckRoute:
    cumulative = distances_along_m(points)
    indices = sorted(set(range(0, len(points), progress_every)) | {len(points) - 1})
    progress = [TimingMark(i, cumulative[i], cumulative[i] / speed_mps) for i in indices]
    return TruckRoute(TimedPath(points, progress), cumulative[-1], cumulative[-1] / speed_mps)


def route_json(points: Sequence[GeoPoint], speed_mps: float = SPEED_MPS, progress_every: int = 10) -> dict:
    """One entry of a TomTom Calculate Route response's "routes". It has two legs that share their
    junction point, as around a waypoint; progress indexes count the points of the joined legs."""
    split = len(points) // 2
    legs = [list(points[: split + 1]), list(points[split:])]
    route = truck_route(legs[0] + legs[1], speed_mps, progress_every)
    return {
        "summary": {"lengthInMeters": round(route.road_length_m), "travelTimeInSeconds": round(route.duration_s)},
        "legs": [{"points": [{"latitude": lat, "longitude": lon} for lat, lon in leg]} for leg in legs],
        "sections": [],
        "progress": [
            {"pointIndex": e.point_index, "distanceInMeters": e.along_m, "travelTimeInSeconds": e.elapsed_s}
            for e in route.path.marks
        ],
    }


def geocode_json(
    name: str, position: GeoPoint, country: str | None = "US", country_name: str = "United States"
) -> dict:
    return {
        "summary": {"numResults": 1},
        "results": [
            {
                "type": "Geography",
                "position": {"lat": position[0], "lon": position[1]},
                "address": {"freeformAddress": name, "countryCode": country, "country": country_name},
            }
        ],
    }


def search_json(*places: str | tuple[str, ...]) -> dict:
    """A Search API answer listing cities: a US name ("Denver, CO") or (name, country code, country),
    plus optionally the state or province in full: ("Toronto ON", "CA", "Canada", "Ontario")."""
    results = []
    for place in places:
        name, code, country, *full = (place, "US", "United States") if isinstance(place, str) else place
        address = {"freeformAddress": name, "countryCode": code, "country": country}
        if full:  # TomTom gives the code and, for the US and Canada, the full name
            address["countrySubdivision"] = name.replace(",", " ").split()[-1]
            address["countrySubdivisionName"] = full[0]
        results.append(
            {
                "type": "Geography",
                "entityType": "Municipality",
                "position": {"lat": 0.0, "lon": 0.0},
                "address": address,
            }
        )
    return {"summary": {"numResults": len(results)}, "results": results}


def open_meteo_json(times: Sequence[int], weather: Callable[[int], tuple] | None = None) -> dict:
    """One location of an Open-Meteo response; `weather(t)` gives (wind, gust, rain, showers, snow)."""
    rows = [weather(t) if weather else (8.0, 15.0, 0.0, 0.0, 0.0) for t in times]
    columns = list(zip(*rows)) if rows else [(), (), (), (), ()]
    return {
        "latitude": 0.0,
        "longitude": 0.0,
        "hourly_units": {
            "time": "unixtime",
            "wind_speed_10m": "mp/h",
            "wind_gusts_10m": "mp/h",
            "rain": "inch",
            "showers": "inch",
            "snowfall": "inch",
        },
        "hourly": {
            "time": list(times),
            "wind_speed_10m": list(columns[0]),
            "wind_gusts_10m": list(columns[1]),
            "rain": list(columns[2]),
            "showers": list(columns[3]),
            "snowfall": list(columns[4]),
        },
    }


def answer_open_meteo(
    weather: Callable[[int], tuple] | None = None,
    minute_limit: int | None = None,
    add_callback: Callable[..., object] = responses.add_callback,
) -> None:
    """Makes `responses` answer every Open-Meteo request with one forecast per requested place for
    every hour of the requested days. With `minute_limit`, it limits like Open-Meteo within one
    minute: a request is refused once that many places were used, otherwise it is served in full."""
    used = 0

    def callback(request):
        nonlocal used
        form = {key: values[0] for key, values in parse_qs(request.body).items()}
        latitudes = form["latitude"].split(",")
        if minute_limit is not None:
            if used >= minute_limit:
                return 429, {}, json.dumps({"error": True, "reason": "Minutely API request limit exceeded."})
            used += len(latitudes)
        first, last = date.fromisoformat(form["start_date"]), date.fromisoformat(form["end_date"])
        start = datetime(first.year, first.month, first.day, tzinfo=UTC)
        times = [int((start + timedelta(hours=h)).timestamp()) for h in range(24 * ((last - first).days + 1))]
        places = [open_meteo_json(times, weather) for _ in latitudes]
        return 200, {}, json.dumps(places[0] if len(places) == 1 else places)

    add_callback(responses.POST, FORECAST_ENDPOINT, callback=callback)


def place(name: str, position: GeoPoint, country: str = "US") -> LocatedPlace:
    return LocatedPlace(query=name, name=name, position=position, country_iso=country)


class FakeClock:
    """A monotonic clock that only moves when told to."""

    def __init__(self, start: float = 1000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now


class StubPlaces:
    """Answers like TomTomPlaceDirectory from a list of known places."""

    def __init__(self, places: dict[str, LocatedPlace] | None = None) -> None:
        self.places = places or {"Dallas, TX": place("Dallas, TX", DALLAS), "Denver, CO": place("Denver, CO", DENVER)}

    def find_place(self, typed_place: str) -> LocatedPlace | None:
        return self.places.get(typed_place)

    def search_cities(self, typed_text: str) -> list[CitySuggestion]:
        return []


class StubRoutes:
    """Answers like TomTomTruckRoutes. Main queries return `routes`; queries through a detour area
    are answered by `detour(area)`, which returns a route or raises. Records (query, timeout) calls."""

    def __init__(
        self,
        routes: Sequence[TruckRoute],
        detour: Callable[[DetourArea], TruckRoute] | None = None,
        clock: FakeClock | None = None,
        seconds_per_call: float = 0.0,
        main_error: TripPlanningError | None = None,
    ) -> None:
        self.routes = list(routes)
        self.detour = detour
        self.clock = clock
        self.seconds_per_call = seconds_per_call
        self.main_error = main_error
        self.calls: list[tuple[RouteQuery, float]] = []
        self._clock_lock = threading.Lock()  # detour queries arrive from several threads at once

    @property
    def detour_calls(self) -> list[tuple[RouteQuery, float]]:
        return [
            (route_query, time_limit_s) for route_query, time_limit_s in self.calls if route_query.through is not None
        ]

    def request_routes(self, route_query: RouteQuery, time_limit_s: float) -> list[TruckRoute]:
        self.calls.append((route_query, time_limit_s))
        if self.clock is not None:
            with self._clock_lock:
                self.clock.now += self.seconds_per_call
        if route_query.through is not None:
            if self.detour is None:
                raise TripPlanningError("no detours in this test")
            return [self.detour(route_query.through)]
        if self.main_error is not None:
            error, self.main_error = self.main_error, None  # fail once
            if isinstance(error, ProviderTimeout) and self.clock is not None:
                self.clock.now += time_limit_s  # a timeout means the whole timeout went by
            raise error
        return self.routes[: route_query.alternatives_wanted + 1]


class StubForecasts:
    """Answers like OpenMeteoForecastProvider, with `weather(point, hour)` for every hour asked for."""

    def __init__(self, weather: Callable[[GeoPoint, datetime], WeatherConditions | None] | None = None) -> None:
        self.weather = weather or (lambda _point, _hour: CALM)
        self.requests: list[tuple[list[GeoPoint], datetime, datetime]] = []

    def last_forecast_hour(self, current_time: datetime) -> datetime:
        return OpenMeteoForecastProvider().last_forecast_hour(current_time)

    def hourly_forecasts(
        self, forecast_spots: Iterable[GeoPoint], first_hour: datetime, last_hour: datetime
    ) -> dict[GeoPoint, HourlyForecast]:
        forecast_spots = list(dict.fromkeys(forecast_spots))
        self.requests.append((forecast_spots, first_hour, last_hour))
        first = first_hour.replace(minute=0, second=0, microsecond=0)
        hours = [first + timedelta(hours=h) for h in range(int((last_hour - first) / timedelta(hours=1)) + 1)]
        return {
            location: HourlyForecast(
                {
                    int(hour.timestamp()): conditions
                    for hour in hours
                    if (conditions := self.weather(location, hour)) is not None
                }
            )
            for location in forecast_spots
        }
