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

