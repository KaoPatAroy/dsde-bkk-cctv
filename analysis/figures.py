"""Small PNG figures for docs/reports/A8_analysis_provisional.md (provisional numbers)."""

from __future__ import annotations

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import polars as pl

from analysis import common as C

PALETTE = ["#4C78A8", "#F58518", "#54A24B", "#B279A2", "#9D755D", "#72B7B2"]
STAMP = "PROVISIONAL (detector not validated)"


def _save(fig, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.text(0.995, 0.005, STAMP, ha="right", va="bottom", fontsize=7, color="#888")
    fig.savefig(path, dpi=100, bbox_inches="tight")
    plt.close(fig)


def _j(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def fig_k_selection(out: Path, fdir: Path) -> None:
    d = _j(out / "street_types_detail.json")
    t = d["k_table"]
    ks = [x["k"] for x in t]
    fig, ax = plt.subplots(1, 2, figsize=(8, 3))
    ax[0].plot(ks, [x["silhouette_kmeans"] for x in t], "o-", color=PALETTE[0], label="k-means")
    ax[0].plot(ks, [x["silhouette_ward"] for x in t], "s--", color=PALETTE[1], label="Ward")
    ax[0].set(xlabel="k", ylabel="silhouette", title="Cluster separation is weak (<0.4)")
    ax[0].legend(frameon=False)
    ax[1].plot(ks, [x["stability_ari_camera_subsample_median"] for x in t], "o-", color=PALETTE[0],
               label="80% cameras")
    ax[1].plot(ks, [x["stability_ari_date_bootstrap_median"] for x in t], "s--", color=PALETTE[2],
               label="date bootstrap")
    ax[1].axvline(d["chosen_k"], color="#999", lw=0.8)
    ax[1].set(xlabel="k", ylabel="median ARI vs full fit", title=f"Stability (chosen k={d['chosen_k']})",
              ylim=(0, 1))
    ax[1].legend(frameon=False)
    _save(fig, fdir / "a8_k_selection.png")


def fig_typology(data_root, out: Path, fdir: Path) -> None:
    cams = pl.read_parquet(out / "camera_street_type.parquet")
    ctx = C.read_gold(data_root, "camera_context").select("camera_id", "lat", "lon")
    m = cams.join(ctx, on="camera_id")
    d = _j(out / "street_types_detail.json")
    types = [c["street_type"] for c in d["clusters"]]
    col = {t: PALETTE[i] for i, t in enumerate(types)}
    fig, ax = plt.subplots(1, 2, figsize=(10.5, 4.2), gridspec_kw={"width_ratios": [1, 1.1], "wspace": 0.75})
    for t in types:
        s = m.filter(pl.col("street_type") == t)
        ax[0].scatter(s["lon"], s["lat"], s=18, color=col[t], label=f"{t} ({s.height})", alpha=0.85)
    ax[0].set(xlabel="longitude", ylabel="latitude", title="Cameras by street type (no basemap)")
    ax[0].set_aspect(1 / np.cos(np.deg2rad(13.75)))
    ax[0].legend(frameon=False, fontsize=7, loc="upper left")
    bottom = np.zeros(len(types))
    for cls, c in zip(C.VEHICLES, ["#4C78A8", "#F58518", "#54A24B", "#B279A2"]):
        v = np.array([x["pooled_share"][cls] for x in d["clusters"]])
        ax[1].barh(types, v, left=bottom, color=c, label=cls)
        bottom += v
    ax[1].invert_yaxis()
    ax[1].set(xlabel="share of visible vehicles (pooled, daytime)", title="Mix per type")
    ax[1].legend(frameon=False, fontsize=7, ncol=4, loc="lower center", bbox_to_anchor=(0.45, -0.38))
    _save(fig, fdir / "a8_typology.png")


def fig_context(data_root, out: Path, fdir: Path) -> None:
    from analysis.context import camera_table

    t = camera_table(data_root, out)
    fig, ax = plt.subplots(1, 2, figsize=(8, 3.3))
    order = ["primary", "secondary", "other"]
    data = [t.filter(pl.col("road_class3") == o)["share_motorcycle_day"].to_numpy() for o in order]
    ax[0].boxplot(data, tick_labels=[f"{o}\n(n={len(x)})" for o, x in zip(order, data)], widths=0.5)
    for i, x in enumerate(data, 1):
        ax[0].scatter(np.random.default_rng(C.SEED).normal(i, 0.05, len(x)), x, s=6, alpha=0.5, color=PALETTE[0])
    ax[0].set(ylabel="daytime motorcycle share", title="Moto share by OSM road class")
    xt = t.group_by("road_class3", "street_type").len()
    types = sorted(t["street_type"].unique().to_list())
    bottom = np.zeros(3)
    for i, ty in enumerate(types):
        v = np.array([xt.filter((pl.col("road_class3") == o) & (pl.col("street_type") == ty))["len"].sum()
                      for o in order], dtype=float)
        v = v / np.array([max(1, len(x)) for x in data])
        ax[1].bar(order, v, bottom=bottom, color=PALETTE[i], label=ty)
        bottom += v
    ax[1].set(ylabel="share of cameras", title="Street type within road class")
    ax[1].legend(frameon=False, fontsize=6.5)
    _save(fig, fdir / "a8_context.png")


def fig_rain(out: Path, fdir: Path) -> None:
    d = _j(out / "rain_effect_detail.json")
    rows = [("PRIMARY: matched, 13-17h, >=0.5 mm", d["primary"])] + [(s["spec"], s) for s in d["sensitivity"][1:]]
    rows += [(f"type: {s['street_type']}", s) for s in d["by_street_type"]]
    fig, ax = plt.subplots(figsize=(7.5, 0.33 * len(rows) + 0.9))
    for i, (lab, s) in enumerate(rows):
        ci = s["ci_gauge_cluster_boot_pp"]
        ax.plot(ci, [i, i], color=PALETTE[0] if i else "#C0392B", lw=2)
        ax.plot(s["diff_pp"], i, "o", color=PALETTE[0] if i else "#C0392B")
    ax.axvline(0, color="#666", lw=0.8)
    ax.set_yticks(range(len(rows)), [r_[0] for r_ in rows], fontsize=7)
    ax.invert_yaxis()
    ax.set(xlabel="moto share, rain minus dry (pp); 95% CI, gauge-cluster bootstrap",
           title="Within-camera rain association (not causal)")
    _save(fig, fdir / "a8_rain.png")


def fig_priority(out: Path, fdir: Path) -> None:
    a = pl.read_parquet(out / "survey_priority_all.parquet").head(10)
    w = {k: v for k, v in C.json.loads((out / "survey_priority_detail.json").read_text(encoding="utf-8"))["weights"].items()}
    fig, ax = plt.subplots(figsize=(7.5, 3.6))
    left = np.zeros(a.height)
    for i, (k, wt) in enumerate(w.items()):
        v = a[f"c_{k}"].to_numpy() * wt
        ax.barh([f"#{r_}  cam {c}" for r_, c in zip(a["rank"], a["camera_id"])], v, left=left,
                color=PALETTE[i], label=f"{k} (w={wt})")
        left += v
    ax.invert_yaxis()
    ax.set(xlabel="score", title="Top 10 sites for manual counts (for verification)")
    ax.legend(frameon=False, fontsize=7, loc="lower right")
    _save(fig, fdir / "a8_priority.png")


def make_all(data_root, out: Path, fdir: Path) -> None:
    fig_k_selection(out, fdir)
    fig_typology(data_root, out, fdir)
    fig_context(data_root, out, fdir)
    fig_rain(out, fdir)
    fig_priority(out, fdir)
