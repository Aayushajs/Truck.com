"""Loads the backend as it was before the re-engineering, next to the current one.

The original package is called `planner` and the current one `weather_routing`, so both run in one process.
"""

import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

ORIGINAL_REPOSITORY = "https://github.com/aneesmalikdev/weather-aware-truck-routing.git"
ORIGINAL_COMMIT = "18e3b17"
BACKEND = Path(__file__).resolve().parents[1]


def download_original() -> str:
    """Clones the original project into a new temporary directory. Pass `--original DIR` to avoid it."""
    directory = tempfile.mkdtemp(prefix="original-backend-")
    subprocess.run(["git", "clone", "--quiet", ORIGINAL_REPOSITORY, directory], check=True)
    subprocess.run(["git", "checkout", "--quiet", ORIGINAL_COMMIT], cwd=directory, check=True)
    return str(Path(directory) / "backend")


def remove_download(original_path: str) -> None:
    def make_writable_and_retry(remove, path, _error) -> None:  # git's files are read-only on Windows
        Path(path).chmod(stat.S_IWRITE)
        remove(path)

    shutil.rmtree(Path(original_path).parent, onexc=make_writable_and_retry)


def load(original_path: str) -> None:
    """Makes `planner` and `weather_routing` importable, with Django's cache set up."""
    sys.path[:0] = [str(BACKEND), original_path]
    from django.conf import settings

    if not settings.configured:
        cache = {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "OPTIONS": {"MAX_ENTRIES": 20_000}}
        settings.configure(USE_TZ=True, CACHES={"default": cache})
