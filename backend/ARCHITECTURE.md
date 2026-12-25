# Backend architecture

How the backend is organised, why, and where everything from the original `planner` package went.
The API itself is described in the [README](../README.md#api).

The product behaviour, the API and the planning rules come from the original project,
[weather-aware-truck-routing](https://github.com/aneesmalikdev/weather-aware-truck-routing). In
December 2026 its internals were re-engineered into the structure below. The original code
is in that repository at commit `18e3b17`.

## Structure

```text
backend/
  server/                  Django settings, what the environment says about the deployment, WSGI, root URLs
  weather_routing/
    web/                   HTTP: URLs, endpoints, validation, the JSON contract, error responses, wiring
    integrations/
      tomtom/              gateway (key, rate limit, failures), place directory, truck routes
      open_meteo/          forecast API request, rate limits, cached forecast provider
    planning/              the use case build_trip_plan, checkpoints, the heatmap and its grid
    routing/               routes with timing, route search, overlap, backtracking, detour areas
    weather/               which forecast hours describe a moment, hourly forecasts
    risk/                  the risk and load rules, miles per level, the recommendation
    places/                places, and which cities a typed text may become
    geography/             distances, lines, the proximity index
    failures.py            ways planning can fail, in business terms
  tests/                   mirrors weather_routing/, plus contract, architecture, property and recorded tests
  verification/            comparison with the original code, the recorder of its answers, a benchmark
```

## Rules

Dependencies point one way. `tests/test_architecture.py` checks these on the imports:

```text
web ──► planning ──► routing ──► places ──► geography
 │          ├──────► weather ──► risk ────► geography
 │          └──────► risk
 └─► integrations ─► routing, weather, places   (implements their interfaces)
```

1. **Business rules know no framework.** Only `web` and `integrations` import Django, DRF or `requests`.
2. **Domains own their interfaces.** `PlaceDirectory`, `TruckRouteProvider` and `ForecastProvider`
   say what planning needs. An integration translates that to a provider's format and back.
3. **One module names the providers:** `web/service_wiring.py`. Replacing TomTom means writing two
   classes and changing that file.
4. **Failures carry no HTTP status.** `web/error_responses.py` maps each kind to one.
5. **`web/trip_plan_json.py` is the public contract.** Nothing else decides how a plan looks as JSON.

## A trip request

```text
POST /api/plan/
  web/trip_plan_endpoint     → read_trip_request (400 with field messages)
  planning/build_trip_plan   → PlaceDirectory.find_place, both ends in parallel
                             → DistinctRouteSearch: the service's routes, then detours in parallel rounds
                             → place_checkpoints; finest_affordable_grid within the forecast budget
                             → ForecastProvider.hourly_forecasts: one call for every location
                             → rate_weather per checkpoint and per cell and hour
                             → recommend_route
  web/trip_plan_json         → the response; any failure → web/error_responses
```

## What this backend does not have

It stores nothing, has no accounts and runs no background jobs, so there are no models, migrations,
repositories, authentication or workers, and no empty layers standing in for them. The API is public,
as before. A `/v2/` prefix can be added in `web/urls.py` when a second version exists.

## Why it changed

| Problem in the original | Change |
|---|---|
| `plan_trip` did the planning and also built the JSON | The use case returns a `TripPlan`; `web/trip_plan_json.py` renders it |
| Exceptions carried HTTP statuses | `failures.py` is HTTP-free; the mapping is in the web layer |
| Planning imported the TomTom and Open-Meteo clients | The domains define interfaces and the integrations implement them |
| The route search wrote TomTom syntax (`circle(...)`, `alreadyUsedRoads`) | It asks with `RouteQuery` and `DetourArea`; the TomTom adapter translates |
| `geocode` took the name of a form field | `find_place` returns `None`; the use case knows which field it was |
| `clients/tomtom.py` held HTTP, geocoding, suggestions, routing and name matching | Three TomTom modules; name matching is a rule about places |
| Both views repeated the same error handling | One DRF exception handler |
| Each step measured the same route's distances again | `Polyline` measures once and shares it |
| `via` search passed seven arguments around and changed a list in place | `DistinctRouteSearch` holds one trip's search; `_Shortlist` accepts and letters routes |

## Where everything went

| Original (`planner/`) | Now (`weather_routing/`) |
|---|---|
| `views.py` | `web/trip_plan_endpoint.py`, `web/place_suggestions_endpoint.py`, `web/service_wiring.py`, `web/error_responses.py` |
| `serializers.py` | `web/trip_request_validation.py` |
| `api_errors.py` | `web/json_body.py`, `web/error_responses.py` |
| `errors.py` | `failures.py` |
| `services/plan.py` | `planning/build_trip_plan.py`, `planning/trip_plan.py`, `web/trip_plan_json.py` |
| `services/route_search.py` | `routing/distinct_routes.py`, `routing/route_provider.py` |
| `clients/tomtom.py` | `integrations/tomtom/*`, `places/place_directory.py`, `places/city_suggestions.py` |
| `clients/openmeteo.py` | `integrations/open_meteo/*`, `weather/forecast_provider.py` |
| `logic/geo.py` | `geography/coordinates.py`, `geography/polyline.py`, `geography/proximity.py` |
| `logic/routes.py` | `routing/route_overlap.py`, `routing/backtracking.py`, `routing/detour_areas.py` |
| `logic/sampling.py` | `routing/truck_route.py`, `planning/placed_checkpoints.py` |
| `logic/heatmap.py` | `planning/heatmap_grid.py`, `planning/risk_heatmap.py` |
| `logic/risk.py` | `risk/weather_risk.py` |
| `logic/ranking.py` | `risk/route_exposure.py`, `risk/recommendation.py` |
| `logic/weather.py` | `weather/hourly_forecast.py` |
| `logic/timeutil.py` | `weather/forecast_hours.py` (`iso_utc`: `web/trip_plan_json.py`) |
| `config/views.py` | `web/planner_page.py` |
| `config/urls.py` | the URL list is in `web/urls.py` |
| `config/settings.py`, `config/wsgi.py` | `server/settings.py`, `server/environment.py`, `server/wsgi.py` (beside the package) |
| `tests/` | `backend/tests/`, by domain |

### Functions and classes

**Redesigned**

| Original | Now |
|---|---|
| `plan_trip` (returned a dict) | `build_trip_plan` (returns `TripPlan`) and `trip_plan_json` |
| `find_routes`, `_add_via_routes`, `_routes_through` | `DistinctRouteSearch`, `_Shortlist` |
| `via_candidates`, `ViaCandidate` | `detour_areas`, `DetourArea` |
| `RouteShape`, `is_distinct` | `RouteFootprint.is_distinct_from` (stops counting once the answer is known) |
| `HeatGrid.center`, `.point`, `.bounds` (parallel tuples and indexes) | `HeatCell` with its bounds and `forecast_point` |
| `ForecastSeries.at_eta` (returned three values) | `ForecastHours.for_moment` and `HourlyForecast.conditions_during` |
| `OpenMeteoClient` | `OpenMeteoForecastApi` (one request), `OpenMeteoForecastProvider` (cache, turns, batches) |
| `_ShortLimit`, `_rate_limited` | `RateLimited.resets_soon`, `rate_limited` |
| `_fetch_lock` (module global) | a lock in the one shared `OpenMeteoForecastProvider` |
| `TomTomClient` | `TomTomGateway`, `TomTomPlaceDirectory`, `TomTomTruckRoutes` |
| `choose_grid`, `cells_near` and the helpers that all took `cell_deg` | `finest_affordable_grid`, and `Lattice`, which knows its cell size |
| `Threshold`, `WIND_MPH`, `RAIN_IN_HR`, `SNOW_IN_HR`, and the load rules as `if`s | `LevelStart`, `HazardScale`, and the `LOAD_RULES` table |
| the detour loop in `_add_via_routes` | `_try_detour_areas`, `_sort_in`, `_fill_up_with` |
| `retraced_m`'s loop variables | `_DriveBack` |
| `recommend`, `RouteScore` | `recommend_route` (also returns the ranking), `RouteCandidate` |

**Renamed, same behaviour**

| Original | Now |
|---|---|
| `haversine_m`, `approx_distance_m` | `great_circle_distance_m`, `short_distance_m` |
| `cumulative_distances_m`, `interpolate`, `resample` | `Polyline.offsets_m`, `.point_at`, `.sampled_every` |
| `PointIndex` | `ProximityIndex` |
| `RouteTrack`, `ProgressPoint`, `time_at` | `TimedPath`, `TimingMark`, `elapsed_s_at` |
| `retraced_m`, `has_backtrack` | `longest_backtrack_m`, `backtracks` |
| `build_checkpoints`, `coverage_m` | `place_checkpoints`, `covered_road_m` |
| `frame_hours`, `frame_levels`, `heat_cell_budget` | `slider_hours`, `rate_cells`, `cell_budget` |
| `assess`, `classify_*`, `wind_level_with_load`, `combine_rain` | `rate_weather`, `rate_*`, `rate_wind_with_load`, `total_rain_in_hr` |
| `summarize`, `RiskSummary` | `measure_exposure`, `RiskExposure` |
| `forecast_point`, `require_aware`, `floor_hour` | `forecast_location`, `in_utc`, `start_of_hour` |
| `starts_with_typed`, `suggest_places` | `name_starts_with`, `suggest_cities` |
| `InvalidInput`, `NoRoute`, `ServiceError`, `ServiceTimeout`, `ServiceBusy` | `InvalidTrip`, `NoTruckRoute`, `ProviderError`, `ProviderTimeout`, `ProviderBusy` |

| `RiskLevel`, `RouteOption`, `Place`, `Checkpoint` | `HazardLevel`, `LetteredRoute`, `LocatedPlace`, `RouteCheckpoint` |
| `simplify`, `rank_routes`, `checkpoint_distances_m` | `simplified`, `order_by_preference`, `checkpoint_offsets_m` |
| `nearest_hour`, `end_of_hour` | `closest_hour`, `closing_hour` |
| `LatLon`, `load_lb`, `interval_miles`, `eta`, `departure` (in code, not in the JSON) | `GeoPoint`, `load_weight_lb`, `checkpoint_spacing_miles`, `arrives_at`, `departs_at` |

**Kept, because someone else decides them:** names Django and DRF look up (`get`, `post`, `parse`,
`to_internal_value`, `validate_departure`, the settings), the JSON field names, the texts drivers
read, every threshold, and the requirements' level names (`LOW` to `NO_TRAVEL`).

**Removed, unused outside tests:** `max_tag` in `PointIndex`, `Checkpoint.index`, and
`ViaCandidate.offset_m`, `.fraction` and `.side`.

## Compatibility

URLs, methods, JSON, status codes, headers, validation messages, environment variables, cache keys
and the requests sent to TomTom and Open-Meteo are the same. What differs:

- The logger is called `weather_routing` instead of `planner`, and each plan logs its timings.
- A bug that fails outside planning, for example while a body is read, now gives the documented JSON
  500 instead of Django's HTML page.
- Django is 5.2.20 instead of 5.2.18, for its security fixes.

There is no database, so there is nothing to migrate. The original backend can be
put back from the original repository.

## Evidence

Measured on 25 December 2026 on Windows 11 with Python 3.13.4, except where noted.

| Check | Result |
|---|---|
| Original suite, before any change | 391 passed |
| Suite now | 5,422 passed on 3.13; on 3.14, the version production runs, 5,422 passed too |
| Recorded answers (part of the suite) | 5,000 inputs answered by the original code, each a test of its own, compared exactly |
| Original against current code on the same random input | 133,848 cases, no differences |
| Property tests, thorough profile | 85,090 cases, no failures |
| Golden plans written by the original code | 4 of 4 byte for byte the same |
| HTTP answers of the original and the current server, with headers | 41 requests, mostly unusual or invalid ones: the same |
| pyright, `manage.py check --deploy`, pip-audit | no findings |
| ruff on `weather_routing` and `server`, rules E, F, B, I001, UP, C4, SIM and S, except a few that do not fit | no findings. Its full default rules also report style points, such as `pairwise` instead of `zip` |

The comparison covers every business rule, and 448 of them are whole trips from faked
provider responses to the final JSON or error, including the requests sent. Four bugs were
planted to check the tests: all four are found by the suite.

Server time per plan, with the providers faked (median of 5):

| Trip | Forecasts | Original | Now | |
|---|---|---|---|---|
| Dallas to Denver | fetched | 517 ms | 324 ms | -37 % |
| Dallas to Denver | cached | 459 ms | 274 ms | -40 % |
| Miami to Seattle | fetched | 1,574 ms | 962 ms | -39 % |
| Miami to Seattle | cached | 1,445 ms | 924 ms | -36 % |

This is the server's own work. In a real request, waiting for TomTom (seconds) comes on top and has
not changed. The gain comes from measuring each route once, a tighter simplification loop, stopping
overlap checks early, and looking up forecast hours once per slider position.

To repeat them, from `backend/` with the development requirements installed:

```bash
.venv/bin/python -m pytest
HYPOTHESIS_PROFILE=thorough .venv/bin/python -m pytest tests/test_properties.py
.venv/bin/python -m verification.compare_with_original    # about a minute
.venv/bin/python -m verification.benchmark
```

The verification commands download the original from its public repository; `--original DIR` uses a
local copy of its `backend` folder instead. When a rule changes on purpose, its recorded answers in
`tests/recorded/answers` change with it.

## Known limits

- The new code has not been run against the live TomTom API: no key was available. Its requests were
  compared with the original's, character for character. Live Open-Meteo forecasts were compared and
  were the same.
- The forecast cache and the one-fetch-at-a-time lock are per process, so on Vercel each instance has
  its own. A shared cache would fix that, at the cost of another service.
- Simplifying the route lines is still the largest single cost on coast-to-coast trips.
