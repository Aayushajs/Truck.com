"""The settings the tests run with. TomTom would refuse this key, so a test that forgets to fake it fails."""

import os

os.environ.setdefault("DJANGO_SECRET_KEY", "only-for-the-tests")

from server.settings import *  # noqa: E402, F403

TOMTOM_API_KEY = "test-key"
