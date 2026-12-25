"""GET /: the React app's page. The scripts and styles it loads come from /static/."""

from django.conf import settings
from django.http import HttpRequest, HttpResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe

NOT_BUILT = b"The front end is not built yet. Run `npm run build` in frontend/."


@require_safe
@never_cache  # an old copy would ask for script files that a new build has replaced
def planner_page(_request: HttpRequest) -> HttpResponse:
    try:
        html = (settings.FRONTEND_BUILD / "index.html").read_bytes()
    except FileNotFoundError:
        return HttpResponse(NOT_BUILT, status=503, content_type="text/plain; charset=utf-8")
    return HttpResponse(html, content_type="text/html; charset=utf-8")
