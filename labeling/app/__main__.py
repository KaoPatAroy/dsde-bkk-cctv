"""Local labeling tool for the A5 eval set.

    python -m labeling.app --labeler <name>     # name as in labeling/eval_set/manifest.csv

Serves http://localhost:8077 (stdlib only; polars only if a detections file is used to pre-fill boxes).
"""

import argparse

from labeling.app.server import serve

p = argparse.ArgumentParser(description="Local labeling tool for the A5 eval set")
p.add_argument("--labeler", required=True, help="your name as in the manifest (kao | boomudm)")
p.add_argument("--port", type=int, default=8077)
p.add_argument("--no-browser", action="store_true")
a = p.parse_args()
serve(a.labeler.lower(), a.port, not a.no_browser)
