"""Where a web server enters the backend. Vercel imports this file by its path, so the backend folder
may not be importable yet."""

import os
import sys
from pathlib import Path

backend_folder = str(Path(__file__).resolve().parents[1])
if backend_folder not in sys.path:
    sys.path.insert(0, backend_folder)
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "server.settings")

from django.core import wsgi  # noqa: E402

application = wsgi.get_wsgi_application()
