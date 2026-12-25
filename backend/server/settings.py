"""Django's settings: no database, no accounts, one JSON API and one page.

Values that depend on the deployment are read in server/environment.py.
"""

from pathlib import Path

from dotenv import load_dotenv

from server.environment import Deployment

BACKEND_FOLDER = Path(__file__).resolve().parents[1]
FRONTEND_BUILD = BACKEND_FOLDER.with_name("frontend") / "dist"

load_dotenv(BACKEND_FOLDER / ".env")  # local development; a deployment has no such file
_deployment = Deployment.from_environment()

DEBUG, SECRET_KEY = _deployment.is_local, _deployment.secret_key
ALLOWED_HOSTS = _deployment.host_names
TOMTOM_API_KEY = _deployment.tomtom_key

# The application
ROOT_URLCONF, WSGI_APPLICATION = "server.urls", "server.wsgi.application"
INSTALLED_APPS = ["django.contrib.staticfiles", "rest_framework", "weather_routing"]
MIDDLEWARE = [
    f"django.middleware.{name}"
    for name in (
        "security.SecurityMiddleware",
        "common.CommonMiddleware",
        "csrf.CsrfViewMiddleware",
        "clickjacking.XFrameOptionsMiddleware",  # no other site may show the page in a frame
    )
]
REST_FRAMEWORK = dict(
    DEFAULT_AUTHENTICATION_CLASSES=[],
    UNAUTHENTICATED_USER=None,
    DEFAULT_PERMISSION_CLASSES=["rest_framework.permissions.AllowAny"],
    DEFAULT_PARSER_CLASSES=["weather_routing.web.json_body.NestingSafeJSONParser"],
    DEFAULT_RENDERER_CLASSES=["rest_framework.renderers.JSONRenderer"],
    EXCEPTION_HANDLER="weather_routing.web.error_responses.error_response",
)

# Data: only forecasts are kept, in each process's own memory, for later requests to the same instance
DATABASES: dict = {}
_forecast_cache = dict(
    BACKEND="django.core.cache.backends.locmem.LocMemCache",
    TIMEOUT=60 * 60,
    OPTIONS=dict(MAX_ENTRIES=20_000, CULL_FREQUENCY=4),
)
CACHES = dict(default=_forecast_cache)

# Times are UTC throughout; the page shows them in the driver's time zone
USE_TZ, TIME_ZONE = True, "UTC"
USE_I18N, LANGUAGE_CODE = False, "en-us"

# The React build. Its hashed files are in dist/assets and are served under /static/assets/
STATIC_URL, STATIC_ROOT = "/static/", BACKEND_FOLDER / "staticfiles"
_built_assets = FRONTEND_BUILD / "assets"
STATICFILES_DIRS = [("assets", _built_assets)] if _built_assets.is_dir() else []

# HTTPS. Vercel ends it in front of Django, redirects plain HTTP and sends Strict-Transport-Security, so
# the two deployment checks that ask Django to do so (W004 and W008) don't apply.
SECURE_PROXY_SSL_HEADER = "HTTP_X_FORWARDED_PROTO", "https"
SILENCED_SYSTEM_CHECKS = [f"security.{check}" for check in ("W004", "W008")]
CSRF_COOKIE_SECURE = True  # there are no forms, so the cookie is never sent; check W016 wants it anyway


def _to_console(level: str) -> dict:
    return dict(handlers=["console"], level=level, propagate=False)  # else Vercel's root handler repeats it


LOGGING = dict(
    version=1,
    disable_existing_loggers=False,
    handlers=dict(console={"class": "logging.StreamHandler"}),
    loggers={
        "weather_routing": _to_console("INFO"),
        "django.request": _to_console("ERROR"),  # Django itself prints server errors only in debug mode
    },
)
