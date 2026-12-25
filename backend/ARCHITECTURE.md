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

