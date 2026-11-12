"""Run the whole A8 analysis in dependency order: typology -> context -> rain -> priority -> figures.

Usage: python -m analysis.run [--data-root DIR] [--out DIR] [--figures DIR] [--no-figures]
Re-run after the final detector config lands (silver/frame_counts + gold tables regenerated).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from analysis import common as C
from analysis import context, priority, rain, typology


def main() -> None:
    ap = argparse.ArgumentParser()
    C.add_common_args(ap)
    ap.add_argument("--figures", type=Path, default=Path(__file__).resolve().parents[1] / "docs" / "reports" / "figures")
    ap.add_argument("--no-figures", action="store_true")
    a = ap.parse_args()
    typ = typology.run(a.data_root, a.out)
    print(f"typology: k={typ['detail']['chosen_k']}, sizes={[c['n_cameras'] for c in typ['detail']['clusters']]}")
    context.run(a.data_root, a.out)
    print("context, representativeness, OTP benchmark: done")
    rd = rain.run(a.data_root, a.out)
    print(f"rain: diff {rd['primary']['diff_pp']} pp")
    pr = priority.run(a.data_root, a.out)
    print("priority top5:", [r["camera_id"] for r in pr["top"][:5]])
    if not a.no_figures:
        from analysis import figures

        figures.make_all(a.data_root, a.out, a.figures)
        print(f"figures -> {a.figures}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
