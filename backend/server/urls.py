"""Every URL the server answers is listed in weather_routing/web/urls.py."""

from django.urls import include, path

urlpatterns = [path("", include("weather_routing.web.urls"))]
