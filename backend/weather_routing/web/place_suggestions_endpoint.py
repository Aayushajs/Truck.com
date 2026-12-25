"""GET /api/places/?q=Denv: city names for the From and To fields (see README "API")."""

from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from weather_routing.places.city_suggestions import suggest_cities

from .service_wiring import trip_services

MIN_TYPED_CHARS = 3  # shorter text matches too many places to be useful
MAX_TYPED_CHARS = 200  # as long as a place in a trip request may be


class PlaceSuggestionsEndpoint(APIView):
    name = "Places"  # what OPTIONS answers, with the description
    description = "City names for the From and To suggestions: GET /api/places/?q=Denv."
    unexpected_error_message = "Something went wrong while looking up places."

    def get(self, request: Request) -> Response:
        typed_text = " ".join(str(request.query_params.get("q", "")).split())
        if not MIN_TYPED_CHARS <= len(typed_text) <= MAX_TYPED_CHARS:
            explanation = f"Type {MIN_TYPED_CHARS} to {MAX_TYPED_CHARS} characters of a place name."
            return Response({"error": explanation}, status=400)
        cities = suggest_cities(trip_services().places, typed_text)
        return Response(
            {"places": [{"name": city_match.name, "also": list(city_match.other_spellings)} for city_match in cities]}
        )
