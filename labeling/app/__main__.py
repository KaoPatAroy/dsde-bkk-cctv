"""Local labeling tool for the A5 eval set.

    python -m labeling.app --labeler <name>     # hybrid plan (default): 60 blind frames
    python -m labeling.app --labeler <name> --plan full   # old 600-frame plan

Serves http://localhost:8077 (stdlib only; polars only if a detections file is used to pre-fill boxes).
"""

import argparse

from labeling.app.server import serve

p = argparse.ArgumentParser(description="Local labeling tool for the A5 eval set")
p.add_argument("--labeler", required=True, help="your name as in the manifest (kao | boomudm)")
p.add_argument("--plan", choices=("hybrid", "full"), default="hybrid",
               help="hybrid (default): your 60 blind frames; full: the old 600-frame plan")
p.add_argument("--port", type=int, default=8077)
p.add_argument("--no-browser", action="store_true")
a = p.parse_args()
serve(a.labeler.lower(), a.port, not a.no_browser, plan=a.plan)
