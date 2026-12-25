"""Reading JSON request bodies safely. Django refuses bodies over 2.5 MB before they are parsed."""

from typing import Any

from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser


class NestingSafeJSONParser(JSONParser):
    """Answers a body with thousands of nested brackets with a 400. In DRF it would be a server error."""

    def parse(self, *body: Any, **context: Any) -> Any:
        try:
            return super().parse(*body, **context)
        except RecursionError:
            raise ParseError("JSON parse error - the body is nested too deeply.") from None
