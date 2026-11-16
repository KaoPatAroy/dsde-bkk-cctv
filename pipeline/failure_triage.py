"""A19 failure triage: how much photo loss is network-wide, how much is single cameras.

Plan fixed on 16 Nov 2026 (issue #74), before running:

- a slot is *lost* if its ``frame_quality.status`` is not ``ok`` (so ``missing``, ``blank``,
  ``corrupt``, ``frozen`` and ``blur`` all count; frozen-but-``ok`` is not a thing here, A13 covers
  frozen streaks per camera);
- time is floored to 10-minute bins (slot times carry second-level jitter);
- a *network event* is a bin where >= 20 % of the cameras that have an expected slot in that bin
  are lost (sensitivity: 10 % and 30 %); adjacent event bins are merged into one event;
- a lost slot is *shared* if its bin is an event bin, else *camera-specific*.

    python -m pipeline.failure_triage --data-root <data> --out data/gold/failure_triage.json \
        --figure docs/findings/figures/failure_triage.png

Association only. Missing image is not zero traffic. Reads bronze only.
"""

from __future__ import annotations

import argparse
import json
import math
from datetime import timedelta
from pathlib import Path

import polars as pl

from pipeline import config

THRESHOLDS = (0.10, 0.20, 0.30)
MAIN_THRESHOLD = 0.20
BIN = "10m"
TOP_CAMERAS = 15


def clean(o):
    """Replace NaN/inf by None so the JSON is strict."""
    if isinstance(o, float):
        return None if (math.isnan(o) or math.isinf(o)) else o
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [clean(v) for v in o]
    return o


def bin_table(fq: pl.DataFrame) -> pl.DataFrame:
    """One row per 10-min bin: cameras with an expected slot, lost cameras, share lost."""
    d = fq.select(
        "camera_id", pl.col("ts").dt.truncate(BIN).alias("bin"), (pl.col("status") != "ok").alias("lost")
    )
    # a camera counts once per bin; lost if any of its slots in the bin is lost
    per_cam = d.group_by("bin", "camera_id").agg(pl.col("lost").any())
    return (
        per_cam.group_by("bin")
        .agg(n_expected=pl.len(), n_lost=pl.col("lost").sum())
        .with_columns(share_lost=pl.col("n_lost") / pl.col("n_expected"))
        .sort("bin")
    )


def merge_events(bins: pl.DataFrame, fq: pl.DataFrame, thr: float) -> list[dict]:
    """Merge adjacent event bins (share >= thr) into events with start/end/cameras affected."""
    ev = bins.filter(pl.col("share_lost") >= thr).sort("bin")
    if ev.is_empty():
        return []
    step = timedelta(minutes=10)
    groups: list[list] = []
    for b in ev["bin"].to_list():
        if groups and b - groups[-1][-1] == step:
            groups[-1].append(b)
        else:
            groups.append([b])
    lost = fq.filter(pl.col("status") != "ok").with_columns(pl.col("ts").dt.truncate(BIN).alias("bin"))
    out = []
    for g in groups:
        sub = lost.filter(pl.col("bin").is_in(g))
        sb = ev.filter(pl.col("bin").is_in(g))
        stat = sub.group_by("status").len().sort("len", descending=True)
        out.append(
            {
                "start": g[0].isoformat(sep=" "),
                "end": (g[-1] + step).isoformat(sep=" "),
                "n_bins": len(g),
                "n_cameras_affected": sub["camera_id"].n_unique(),
                "camera_ids": sorted(sub["camera_id"].unique().to_list(), key=lambda c: (len(c), c)),
                "n_cameras_expected_in_event_bins": {
                    "min": int(sb["n_expected"].min()), "max": int(sb["n_expected"].max())},
                "n_lost_slots": sub.height,
                "peak_share_lost": float(sb["share_lost"].max()),
                "mean_share_lost": float(sb["share_lost"].mean()),
                "lost_by_status": {r["status"]: r["len"] for r in stat.to_dicts()},
            }
        )
    return out


def classify(fq: pl.DataFrame, bins: pl.DataFrame, thr: float) -> pl.DataFrame:
    """Lost slots with a ``kind`` column: shared (event bin) or specific."""
    event_bins = bins.filter(pl.col("share_lost") >= thr).select("bin").with_columns(shared=True)
    lost = fq.filter(pl.col("status") != "ok").with_columns(pl.col("ts").dt.truncate(BIN).alias("bin"))
    return (
        lost.join(event_bins, on="bin", how="left")
        .with_columns(kind=pl.when(pl.col("shared").fill_null(False)).then(pl.lit("shared")).otherwise(pl.lit("specific")))
        .drop("shared")
    )


def run(fq: pl.DataFrame) -> dict:
    bins = bin_table(fq)
    total_slots = fq.height
    n_lost = fq.filter(pl.col("status") != "ok").height
    res: dict = {
        "plan_fixed": "2026-11-16",
        "status": "exploratory",
        "definition": {
            "lost": "frame_quality.status != 'ok' (missing, blank, corrupt, frozen, blur)",
            "bin": "ts floored to 10 min",
            "network_event": "bin where >= threshold of cameras with an expected slot are lost",
            "shared": "lost slot in an event bin",
            "specific": "lost slot outside event bins",
        },
        "main_threshold": MAIN_THRESHOLD,
        "n_slots": total_slots,
        "n_lost_slots": n_lost,
        "n_cameras": fq["camera_id"].n_unique(),
        "n_bins": bins.height,
        "bin_cameras_expected": {
            "min": int(bins["n_expected"].min()),
            "median": float(bins["n_expected"].median()),
            "max": int(bins["n_expected"].max()),
            "bins_with_fewer_than_20": bins.filter(pl.col("n_expected") < 20).height,
        },
        "share_lost_per_bin": {
            "median": float(bins["share_lost"].median()),
            "p90": float(bins["share_lost"].quantile(0.9)),
            "max": float(bins["share_lost"].max()),
        },
        "thresholds": {},
    }
    for thr in THRESHOLDS:
        c = classify(fq, bins, thr)
        events = merge_events(bins, fq, thr)
        n_shared = c.filter(pl.col("kind") == "shared").height
        by = c.group_by("status", "kind").len()
        table = {
            s: {
                "shared": int(by.filter((pl.col("status") == s) & (pl.col("kind") == "shared"))["len"].sum()),
                "specific": int(by.filter((pl.col("status") == s) & (pl.col("kind") == "specific"))["len"].sum()),
            }
            for s in sorted(c["status"].unique().to_list())
        }
        spec = c.filter(pl.col("kind") == "specific")
        n_cams = fq["camera_id"].n_unique()
        top = (
            spec.group_by("camera_id")
            .agg(n_specific_lost=pl.len())
            .join(fq.group_by("camera_id").agg(n_slots=pl.len()), on="camera_id")
            .with_columns(share_of_slots=pl.col("n_specific_lost") / pl.col("n_slots"))
            .sort("n_specific_lost", "camera_id", descending=[True, False])
        )
        top_list = [
            {
                "camera_id": r["camera_id"],
                "n_specific_lost": r["n_specific_lost"],
                "n_slots": r["n_slots"],
                "share_of_slots": r["share_of_slots"],
                "by_status": {
                    x["status"]: x["len"]
                    for x in spec.filter(pl.col("camera_id") == r["camera_id"])
                    .group_by("status")
                    .len()
                    .sort("len", descending=True)
                    .to_dicts()
                },
            }
            for r in top.head(TOP_CAMERAS).to_dicts()
        ]
        cam_counts = top["n_specific_lost"].to_list()
        top10_total = sum(sorted(cam_counts, reverse=True)[:10])
        res["thresholds"][f"{round(thr * 100)}"] = {
            "threshold": thr,
            "n_event_bins": bins.filter(pl.col("share_lost") >= thr).height,
            "n_events": len(events),
            "n_lost_shared": n_shared,
            "n_lost_specific": n_lost - n_shared,
            "share_shared": n_shared / n_lost,
            "share_specific": (n_lost - n_shared) / n_lost,
            "lost_by_status": table,
            "events": events,
            "cameras_with_specific_loss": len(cam_counts),
            "cameras_without_specific_loss": n_cams - len(cam_counts),
            "top10_cameras_share_of_specific": top10_total / max(n_lost - n_shared, 1),
            "top_cameras_specific": top_list,
        }
    return clean(res)


def figure(fq: pl.DataFrame, path: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    bins = bin_table(fq)
    # one point per bin; gaps (night) are drawn as breaks
    ts = bins["bin"].to_list()
    y = (bins["share_lost"] * 100).to_list()
    xs: list = []
    ys: list = []
    for i, (t, v) in enumerate(zip(ts, y)):
        if i and t - ts[i - 1] > timedelta(minutes=10):
            xs.append(t)
            ys.append(float("nan"))
        xs.append(t)
        ys.append(v)
    fig, ax = plt.subplots(figsize=(11, 3.6))
    ax.plot(xs, ys, lw=0.8, color="#3b6ea5")
    for thr, ls in ((10, ":"), (20, "-"), (30, "--")):
        ax.axhline(thr, color="#b04a3a", ls=ls, lw=1, label=f"{thr}% threshold")
    ax.set_ylabel("% of cameras lost in the 10-min bin")
    ax.set_title("Share of cameras with a lost photo per 10-min bin (A19, 25-31 Aug 2026, Bangkok time)")
    ax.legend(loc="upper right", fontsize=8)
    ax.grid(alpha=0.2)
    fig.autofmt_xdate()
    fig.tight_layout()
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=130)
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--data-root", type=Path, default=config.DATA)
    ap.add_argument("--out", type=Path, default=config.GOLD / "failure_triage.json")
    ap.add_argument("--figure", type=Path, default=None)
    a = ap.parse_args()
    fq = pl.read_parquet(a.data_root / "bronze" / "frame_quality.parquet", columns=["camera_id", "ts", "status"])
    res = run(fq)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(res, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    if a.figure:
        figure(fq, a.figure)
    for k, t in res["thresholds"].items():
        print(f"{k}%: events={t['n_events']} shared={t['n_lost_shared']} specific={t['n_lost_specific']}")


if __name__ == "__main__":
    main()
