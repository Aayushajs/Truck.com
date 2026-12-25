"""What this deployment is told through environment variables; backend/.env.example lists them all."""

import os
from dataclasses import dataclass, field

from django.core.exceptions import ImproperlyConfigured

LOCAL_SECRET = "django-insecure-local-development-only"


@dataclass(frozen=True)
class Deployment:
    is_local: bool
    secret_key: str = field(repr=False)
    host_names: list[str]
    tomtom_key: str = field(repr=False)  # may be empty: only planning a trip needs it, not a build or a test

    @classmethod
    def from_environment(cls) -> "Deployment":
        is_local = os.getenv("DJANGO_DEBUG") == "1"
        secret_key = os.getenv("DJANGO_SECRET_KEY") or (LOCAL_SECRET if is_local else "")
        if not secret_key:
            raise ImproperlyConfigured("Set DJANGO_SECRET_KEY, or DJANGO_DEBUG=1 when developing locally.")
        listed_hosts = os.getenv("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")
        host_names = [host for host in map(str.strip, listed_hosts) if host]
        if os.getenv("VERCEL"):
            host_names.append(".vercel.app")
        return cls(is_local, secret_key, host_names, os.getenv("TOMTOM_API_KEY", ""))
