"""Which outside services the API plans trips with: the one place that names TomTom and Open-Meteo."""

import requests
from django.conf import settings

from weather_routing.failures import ServerNotConfigured
from weather_routing.integrations.open_meteo.forecast_provider import OpenMeteoForecastProvider
from weather_routing.integrations.tomtom.gateway import TomTomGateway
from weather_routing.integrations.tomtom.place_directory import TomTomPlaceDirectory
from weather_routing.integrations.tomtom.truck_routes import TomTomTruckRoutes
from weather_routing.planning.trip_plan import TripServices

# Shared by all requests: connections are reused, and trips take turns fetching forecasts.
_connections_to_tomtom = requests.Session()
_forecasts = OpenMeteoForecastProvider()


def trip_services() -> TripServices:
    if settings.TOMTOM_API_KEY == "":
        raise ServerNotConfigured("This server has no TomTom API key configured.")
    gateway = TomTomGateway(settings.TOMTOM_API_KEY, session=_connections_to_tomtom)
    return TripServices(places=TomTomPlaceDirectory(gateway), routes=TomTomTruckRoutes(gateway), forecasts=_forecasts)
