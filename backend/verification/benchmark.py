"""Server time per trip plan, original against current code, with the outside services faked.

    .venv/bin/python -m verification.benchmark [--rounds 3] [--original DIR]

Measures everything the server itself does: route comparison, checkpoints, reading the forecasts,
rating, the heatmap and the JSON. The fakes answer at once, so network time is not included.
The two versions take turns, and the median of the rounds is reported.
"""

import argparse
import math
import statistics
import time

from verification.original_code import download_original, load, remove_download

MIAMI, SEATTLE = (25.7617, -80.1918), (47.6062, -122.3321)


def winding(line):
    """Real roads are not straight: sways the inner points by up to about 2 km."""
    inner = [(lat + 0.02 * math.sin(i / 90), lon + 0.02 * math.cos(i / 70)) for i, (lat, lon) in enumerate(line)]
    return [line[0], *inner[1:-1], line[-1]]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--original", help="a folder holding the original `planner` package; default: downloaded from GitHub")
    options = parser.parse_args()
    original_path = options.original or download_original()
    try:
        load(original_path)
        import django

        django.setup()
        compare(options.rounds)
    finally:
        if not options.original:
            remove_download(original_path)


def compare(rounds: int) -> None:
    import responses
    from django.core.cache import cache
    from rest_framework.renderers import JSONRenderer

    from planner.clients.openmeteo import OpenMeteoClient
    from planner.clients.tomtom import TomTomRoute
    from planner.logic.sampling import RouteTrack
    from planner.services.plan import PlanRequest
    from planner.services.plan import plan_trip as original_plan_trip
    from planner.tests import fakes as original_fakes
    from tests import fakes
    from weather_routing.integrations.open_meteo.forecast_api import OpenMeteoForecastApi
    from weather_routing.integrations.open_meteo.forecast_provider import OpenMeteoForecastProvider
    from weather_routing.planning.build_trip_plan import build_trip_plan
    from weather_routing.planning.trip_plan import TripRequest, TripServices
    from weather_routing.routing.truck_route import TimedPath, TruckRoute
    from weather_routing.web.trip_plan_json import trip_plan_json

    def now():
        return fakes.NOW

    print(f"{'trip':32} {'forecasts':10} {'original':>10} {'current':>10} {'change':>8}")
    for label, start, end in (("Dallas-Denver, 3 x 10,700 points", fakes.DALLAS, fakes.DENVER), ("Miami-Seattle, 3 x 44,000 points", MIAMI, SEATTLE)):
        middle = ((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
        bows = [(), ((middle[0] + 1, middle[1] + 1),), ((middle[0] - 1, middle[1] - 1),)]
        roads = [winding(fakes.road(start, *bow, end, step_km=0.1)) for bow in bows]
        trip = ("o", "d", fakes.DEPARTURE, 35_000, 25)

        # The routes' lines and timings are the same every round, but the objects are built anew for each
        # plan, as from a response: they remember what they measured.
        old_routes = [original_fakes.tomtom_route(road, progress_every=60) for road in roads]
        new_routes = [fakes.truck_route(road, progress_every=60) for road in roads]
        weather_client = OpenMeteoClient(now=now)
        forecasts = OpenMeteoForecastProvider(OpenMeteoForecastApi(current_time=now), current_time=now)

        def original():
            routes = [TomTomRoute(RouteTrack(r.points, r.track.progress), r.length_m, r.travel_time_s) for r in old_routes]
            places = {"o": original_fakes.place("o", start), "d": original_fakes.place("d", end)}
            tomtom = original_fakes.StubTomTom(routes, places=places)
            began = time.perf_counter()
            body = JSONRenderer().render(original_plan_trip(PlanRequest(*trip), tomtom, weather_client, now=now()))
            return time.perf_counter() - began, body

        def current():
            routes = [TruckRoute(TimedPath(r.line.points, r.path.marks), r.road_length_m, r.duration_s) for r in new_routes]
            places = fakes.StubPlaces({"o": fakes.place("o", start), "d": fakes.place("d", end)})
            services = TripServices(places, fakes.StubRoutes(routes), forecasts)
            began = time.perf_counter()
            body = JSONRenderer().render(trip_plan_json(build_trip_plan(TripRequest(*trip), services, current_time=now())))
            return time.perf_counter() - began, body

        seconds: dict[tuple[str, str], list[float]] = {}
        with responses.mock:
            fakes.answer_open_meteo()
            for _ in range(rounds):
                bodies = set()
                for version in (original, current):
                    cache.clear()
                    for source in ("fetched", "cached"):  # the second plan finds the first one's forecasts
                        elapsed, body = version()
                        seconds.setdefault((version.__name__, source), []).append(elapsed)
                        bodies.add(body)
                assert len(bodies) == 1, "the two versions answered differently"
        for source in ("fetched", "cached"):
            before, after = (statistics.median(seconds[name, source]) for name in ("original", "current"))
            print(f"{label:32} {source:10} {before * 1000:7.0f} ms {after * 1000:7.0f} ms {(after / before - 1) * 100:+7.0f}%")


if __name__ == "__main__":
    main()
