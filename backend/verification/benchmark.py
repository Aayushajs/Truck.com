"""Server time per trip plan, original against current code, with the outside services faked.

    .venv/bin/python -m verification.benchmark [--rounds 3] [--original DIR]

Measures everything the server itself does: route comparison, checkpoints, reading the forecasts,
rating, the heatmap and the JSON. The fakes answer at once, so network time is not included.
The two versions take turns, and the median of the rounds is reported.
"""

import argparse
import math
import statistics
import time

from verification.original_code import download_original, load, remove_download

MIAMI, SEATTLE = (25.7617, -80.1918), (47.6062, -122.3321)


def winding(line):
    """Real roads are not straight: sways the inner points by up to about 2 km."""
    inner = [(lat + 0.02 * math.sin(i / 90), lon + 0.02 * math.cos(i / 70)) for i, (lat, lon) in enumerate(line)]
    return [line[0], *inner[1:-1], line[-1]]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--original", help="a folder holding the original `planner` package; default: downloaded from GitHub")
    options = parser.parse_args()
    original_path = options.original or download_original()
    try:
        load(original_path)
        import django

        django.setup()
        compare(options.rounds)
    finally:
        if not options.original:
            remove_download(original_path)


