#!/usr/bin/env python
"""Django's commands for this backend, e.g. `python manage.py runserver`."""

import os
import sys

from django.core.management import execute_from_command_line

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "server.settings")

if __name__ == "__main__":
    execute_from_command_line(sys.argv)
