"""POST /api/plan/ (see README "API")."""

from django.utils.decorators import method_decorator
from django.views.decorators.gzip import gzip_page
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from weather_routing.planning.build_trip_plan import build_trip_plan

from .service_wiring import trip_services
from .trip_plan_json import trip_plan_json
from .trip_request_validation import read_trip_request


@method_decorator(gzip_page, name="dispatch")
class TripPlanEndpoint(APIView):
    name = "Plan"  # what OPTIONS answers
    unexpected_error_message = "Something went wrong while planning the trip. Please try again."

    def post(self, request: Request) -> Response:
        trip_request = read_trip_request(request.data)
        return Response(trip_plan_json(build_trip_plan(trip_request, trip_services())))
