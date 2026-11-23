"""RQ1 figure: motorcycle share of visible vehicles, human labels vs the dashboard detector.

Human = the 100 blind human frames: Kao's count, or on the 20 shared frames the mean of both labellers
(the same reference as the pre-registered verdict in analysis.eval_detector). Detector = yolo26m-640 at conf 0.25, the setting
the current dashboard numbers come from (data/silver/eval_candidates/yolo26m-640.parquet).
Writes docs/findings/figures/rq1_moto_gap.png, data/gold/eval/rq1_bootstrap.json (camera-level bootstrap
95% intervals: cameras are resampled, not frames, so the interval reflects camera-to-camera variation)
and prints the tables behind them.

    python -m analysis.rq1_figure
"""

from __future__ import annotations

import json
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import polars as pl

from labeling.common import LABELER_NAMES, LABELS_DIR, read_manifest
from labeling.sample import lighting_band
from pipeline import config

VEHICLES = ["car", "motorcycle", "bus", "truck"]
BANDS = ["day", "dusk", "night", "dawn"]
CONF = 0.25
HUMAN, DETECTOR = "#2a78d6", "#eb6834"  # categorical slots 1-2 (validated, light surface)
SURFACE, INK, INK2 = "#fcfcfb", "#0b0b0b", "#52514e"
OUT = config.ROOT / "docs" / "findings" / "figures" / "rq1_moto_gap.png"
BOOT_OUT = config.GOLD / "eval" / "rq1_bootstrap.json"
N_BOOT, SEED = 4000, 20261116


def human_counts(labels_dir=LABELS_DIR) -> dict[str, dict[str, float]]:
    """Per frame: the mean count over every labeller who finished it; a frame anyone marks unusable is dropped."""
    done: dict[str, list[dict]] = {}
    for name in LABELER_NAMES:
        for p in (labels_dir / name).glob("*.json"):
            r = json.loads(p.read_text(encoding="utf-8"))
            if r.get("done"):
                done.setdefault(r["frame_id"], []).append(r)
    return {f: {c: float(np.mean([r["counts"][c] for r in rs])) for c in rs[0]["counts"]}
            for f, rs in done.items() if not any(r["unusable"] for r in rs)}


def frame_rows() -> list[dict]:
    """Per human-labelled frame: camera, lighting band, human and detector vehicle counts [car, moto, bus, truck]."""
    man = {r["frame_id"]: r for r in read_manifest()}
    labs = human_counts()
    det = pl.read_parquet(config.SILVER / "eval_candidates" / "yolo26m-640.parquet").filter(
        (pl.col("conf") >= CONF) & pl.col("class_name").is_in(VEHICLES))
    cnt: dict[str, dict[str, int]] = {}
    for p, c, n in det.group_by("path", "class_name").len().iter_rows():
        cnt.setdefault(p, {})[c] = n
    return [{"frame_id": f, "camera_id": f.split("_")[0], "band": lighting_band(int(f.split("_")[2][:2])),
             "H": np.array([labs[f][c] for c in VEHICLES], float),
             "Y": np.array([cnt.get(man[f]["path"], {}).get(c, 0) for c in VEHICLES], float)}
            for f in sorted(labs)]


def group_boot(sel: list[dict], rng: np.random.Generator, n_boot: int = N_BOOT) -> dict:
    """Camera-cluster bootstrap for one group of frame rows: motorcycle share (human, AI), their
    difference (pp) and the AI/human motorcycle count ratio, with 95% percentile intervals."""
    M = VEHICLES.index("motorcycle")
    cams = sorted({r["camera_id"] for r in sel})
    if not cams:
        return {"n_frames": 0, "n_cameras": 0}
    H = np.array([sum((r["H"] for r in sel if r["camera_id"] == c), np.zeros(4)) for c in cams])
    Y = np.array([sum((r["Y"] for r in sel if r["camera_id"] == c), np.zeros(4)) for c in cams])

    def stats(h, y):
        hs = 100 * h[M] / h.sum() if h.sum() else np.nan
        ys = 100 * y[M] / y.sum() if y.sum() else np.nan
        return hs, ys, ys - hs, (y[M] / h[M] if h[M] else np.nan)

    point = stats(H.sum(0), Y.sum(0))
    boots = np.array([stats(H[i].sum(0), Y[i].sum(0))
                      for i in (rng.integers(0, len(cams), len(cams)) for _ in range(n_boot))])

    def ci(j, b=boots):
        col = b[:, j][~np.isnan(b[:, j])]
        if not len(col):
            return [None, None]
        return [round(float(np.percentile(col, 2.5)), 2), round(float(np.percentile(col, 97.5)), 2)]

    def rd(x, nd):
        return None if np.isnan(x) else round(float(x), nd)

    return {"n_frames": len(sel), "n_cameras": len(cams),
            "human_moto_share_pct": rd(point[0], 1), "human_ci95": ci(0),
            "ai_moto_share_pct": rd(point[1], 1), "ai_ci95": ci(1),
            "diff_pp": rd(point[2], 1), "diff_ci95": ci(2),
            "ai_over_human_moto_count": rd(point[3], 2), "ratio_ci95": ci(3)}


def bootstrap(rows: list[dict], n_boot: int = N_BOOT, seed: int = SEED) -> list[dict]:
    """Camera-cluster bootstrap per band (see group_boot)."""
    rng = np.random.default_rng(seed)
    out = []
    for band in [*BANDS, "all"]:
        sel = [r for r in rows if band == "all" or r["band"] == band]
        g = group_boot(sel, rng, n_boot)
        out.append({"band": band, **g})
    return out


def table() -> list[dict]:
    man = {r["frame_id"]: r for r in read_manifest()}
    labs = human_counts()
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
    ax.set_title("The AI shows a far smaller motorcycle share than people count (finds ~1 in 4)",
                 loc="left", fontsize=11, color=INK)
    fig.tight_layout()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUT, facecolor=SURFACE)


def main() -> int:
    boot = bootstrap(frame_rows())
    BOOT_OUT.parent.mkdir(parents=True, exist_ok=True)
    BOOT_OUT.write_text(json.dumps({"method": "camera-cluster bootstrap, percentile 95% CI",
                                    "n_boot": N_BOOT, "seed": SEED, "detector": "yolo26m-640",
                                    "count_conf": CONF, "bands": boot}, indent=1) + "\n", encoding="utf-8")
    for b in boot:
        print(f"{b['band']:6s} n={b['n_frames']:3d} cams={b['n_cameras']:3d}  human {b['human_moto_share_pct']:.1f}% "
              f"{b['human_ci95']}  AI {b['ai_moto_share_pct']:.1f}% {b['ai_ci95']}  diff {b['diff_pp']:+.1f} pp "
              f"{b['diff_ci95']}  AI/human count {b['ai_over_human_moto_count']:.2f} {b['ratio_ci95']}")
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
