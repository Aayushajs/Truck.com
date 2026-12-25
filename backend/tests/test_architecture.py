"""The dependency rules in ARCHITECTURE.md, checked on the imports themselves."""

import ast
from pathlib import Path

PACKAGE = Path(__file__).parents[1] / "weather_routing"

# What each part may import from weather_routing. `failures` is open to every part.
ALLOWED_IMPORTS = {
    "failures": set(),
    "geography": set(),
    "places": {"geography"},
    "risk": {"geography"},
    "weather": {"geography", "risk"},
    "routing": {"geography", "places"},
    "planning": {"geography", "places", "risk", "weather", "routing"},
    "integrations": {"geography", "places", "weather", "routing"},
    "web": {"geography", "places", "risk", "weather", "planning", "integrations"},
}
FRAMEWORK_FREE = {"failures", "geography", "places", "risk", "weather", "routing", "planning"}


def imported_modules(path: Path) -> set[str]:
    """Absolute names of the modules a file imports."""
    package = ("weather_routing", *path.relative_to(PACKAGE).parent.parts)
    modules = set()
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            modules |= {alias.name for alias in node.names}
        elif isinstance(node, ast.ImportFrom):
            base = package[: len(package) - node.level + 1] if node.level else ()
            modules.add(".".join([*base, *([node.module] if node.module else [])]))
    return modules


def part_of(path: Path) -> str:
    return path.relative_to(PACKAGE).parts[0].removesuffix(".py")


def sources() -> list[Path]:
    return [path for path in PACKAGE.rglob("*.py") if path != PACKAGE / "__init__.py"]


def test_each_part_only_imports_what_it_may():
    broken = []
    for path in sources():
        allowed = ALLOWED_IMPORTS[part_of(path)] | {part_of(path), "failures"}
        for module in imported_modules(path):
            if module.startswith("weather_routing.") and module.split(".")[1] not in allowed:
                broken.append(f"{path.relative_to(PACKAGE)} imports {module}")
    assert broken == []


def test_business_rules_do_not_know_the_web_framework_or_http():
    broken = [
        f"{path.relative_to(PACKAGE)} imports {module}"
        for path in sources()
        if part_of(path) in FRAMEWORK_FREE
        for module in imported_modules(path)
        if module.split(".")[0] in {"django", "rest_framework", "requests"}
    ]
    assert broken == []


def test_only_the_wiring_names_the_outside_services():
    importers = {
        path.name
        for path in sources()
        if part_of(path) == "web"
        for module in imported_modules(path)
        if module.startswith("weather_routing.integrations")
    }
    assert importers == {"service_wiring.py"}
