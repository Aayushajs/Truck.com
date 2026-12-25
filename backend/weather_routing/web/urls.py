from django.urls import path

from .place_suggestions_endpoint import PlaceSuggestionsEndpoint
from .planner_page import planner_page
from .trip_plan_endpoint import TripPlanEndpoint

urlpatterns = [
    path("", planner_page, name="index"),
    path("api/plan/", TripPlanEndpoint.as_view(), name="plan"),
    path("api/places/", PlaceSuggestionsEndpoint.as_view(), name="places"),
]
