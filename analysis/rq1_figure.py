"""RQ1 figure: motorcycle share of visible vehicles, human labels vs the dashboard detector.

Human = Kao's 100 blind frames (labeling/labels/kao). Detector = yolo26m-640 at conf 0.25, the setting
the current dashboard numbers come from (data/silver/eval_candidates/yolo26m-640.parquet).
Writes docs/findings/figures/rq1_moto_gap.png and prints the table behind it.

    python -m analysis.rq1_figure
"""

from __future__ import annotations

import json
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import polars as pl

from labeling.common import LABELS_DIR, read_manifest
from labeling.sample import lighting_band
from pipeline import config

VEHICLES = ["car", "motorcycle", "bus", "truck"]
BANDS = ["day", "dusk", "night", "dawn"]
CONF = 0.25
HUMAN, DETECTOR = "#2a78d6", "#eb6834"  # categorical slots 1-2 (validated, light surface)
SURFACE, INK, INK2 = "#fcfcfb", "#0b0b0b", "#52514e"
OUT = config.ROOT / "docs" / "findings" / "figures" / "rq1_moto_gap.png"


def table() -> list[dict]:
    man = {r["frame_id"]: r for r in read_manifest()}
    labs = {}
    for p in (LABELS_DIR / "kao").glob("*.json"):
        r = json.loads(p.read_text(encoding="utf-8"))
        if r.get("done") and not r.get("unusable"):
            labs[r["frame_id"]] = r["counts"]
    det = pl.read_parquet(config.SILVER / "eval_candidates" / "yolo26m-640.parquet").filter(
        (pl.col("conf") >= CONF) & pl.col("class_name").is_in(VEHICLES))
    per_path = det.group_by("path", "class_name").len()
    cnt: dict[str, dict[str, int]] = {}
    for p, c, n in per_path.iter_rows():
        cnt.setdefault(p, {})[c] = n
    rows = []
    for band in [*BANDS, "all"]:
        fids = [f for f in labs if band == "all" or lighting_band(int(f.split("_")[2][:2])) == band]
        h = {c: sum(labs[f][c] for f in fids) for c in VEHICLES}
        y = {c: sum(cnt.get(man[f]["path"], {}).get(c, 0) for f in fids) for c in VEHICLES}
        rows.append({"band": band, "n_frames": len(fids),
                     "human_moto_per_frame": h["motorcycle"] / len(fids),
                     "detector_moto_per_frame": y["motorcycle"] / len(fids),
                     "human_moto_share_pct": 100 * h["motorcycle"] / sum(h.values()),
                     "detector_moto_share_pct": 100 * y["motorcycle"] / sum(y.values())})
    return rows


def plot(rows: list[dict]) -> None:
    rows = [r for r in rows if r["band"] in BANDS]
    fig, ax = plt.subplots(figsize=(8, 4.2), dpi=150)
    fig.patch.set_facecolor(SURFACE)
    ax.set_facecolor(SURFACE)
    x = range(len(rows))
    w = 0.36
    for k, (key, col, name) in enumerate([("human_moto_share_pct", HUMAN, "Human count (100 frames)"),
                                          ("detector_moto_share_pct", DETECTOR,
                                           "AI detector (yolo26m, conf 0.25)")]):
        xs = [i + (k - 0.5) * (w + 0.02) for i in x]
        vals = [r[key] for r in rows]
        ax.bar(xs, vals, width=w, color=col, label=name, edgecolor=SURFACE, linewidth=2)
        for xi, v in zip(xs, vals, strict=True):
            ax.text(xi, v + 0.8, f"{v:.0f}%", ha="center", va="bottom", fontsize=9, color=INK)
    ax.set_xticks(list(x), [f"{r['band']}\n({r['n_frames']} frames)" for r in rows], color=INK2)
    ax.set_ylabel("Motorcycle share of visible vehicles (%)", color=INK2)
    ax.set_ylim(0, 50)
    ax.yaxis.grid(True, color="#e6e5e0", linewidth=0.8)
    ax.set_axisbelow(True)
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color("#c9c8c2")
    ax.tick_params(colors=INK2, length=0)
    ax.legend(frameon=False, loc="upper left", fontsize=9, labelcolor=INK)
    ax.set_title("The AI detector sees about a third of the motorcycles people count",
                 loc="left", fontsize=11, color=INK)
    fig.tight_layout()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUT, facecolor=SURFACE)


def main() -> int:
    rows = table()
    for r in rows:
        print(f"{r['band']:6s} n={r['n_frames']:3d}  moto/frame human {r['human_moto_per_frame']:.2f} "
              f"AI {r['detector_moto_per_frame']:.2f}  share human {r['human_moto_share_pct']:.1f}% "
              f"AI {r['detector_moto_share_pct']:.1f}%")
    plot(rows)
    print("written", OUT)
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
