"""A18 (exploratory): night road-visibility audit, no detector.

Question: which cameras pass the quality gate at night but show little of the road?
Plan fixed on 16 Nov 2026 (issue #73) before any result was looked at; not changed afterwards.

Road region (fixed): bottom 55 % of the frame (rows >= 45 % of height), central 80 % of the width
(columns 10 %..90 %). Resolution-independent, so it works for the 352x288 majority and for the
larger cameras alike. The per-camera median daytime image (day 1 = 2026-08-25, 10:00-13:59, ok
slots) is computed inside the same region only as a day reference (``day_*`` columns); the score
does not use it. A hand-drawn polygon for the 20 worst cameras was optional ("if time allows") and
was not done.

Night frames: ``ok`` slots in the study window at 19:00-20:59 (all 7 days).

Per frame, inside the region (gray = OpenCV BGR2GRAY, 0..255):
  mean_lum   mean gray
  contrast   RMS contrast = std(gray) / 255
  glare      fraction of pixels >= 250
  black      fraction of pixels <= 20

Per camera: median over its night frames of each metric, then

    night_visibility_score = contrast * (1 - black) * (1 - glare)

i.e. the RMS contrast of the road region, scaled down by the share of it that is crushed to black
or blown out. Range 0..~0.5; higher = more of the road is visible in the snapshot. It measures
road visibility in snapshots, not vehicle presence, traffic, or camera "quality" in general.

    python -m pipeline.night_visibility                  # score all cameras, write gold + sheet
    python -m pipeline.night_visibility --eye eye.json   # also Spearman(score, eye rank)

Writes (under ``--out``, default repo root): data/gold/night_visibility.parquet,
data/gold/night_visibility_summary.json, docs/findings/figures/night_visibility_sheet.png,
docs/findings/figures/night_visibility_sheet_key.json (answer key), night_visibility.png.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np
import polars as pl

from pipeline import config
from pipeline.ingest import decode_bytes

ROW_FRAC = 0.45  # region starts at 45 % of the height (bottom 55 %)
COL_FRAC = 0.10  # region spans 10 %..90 % of the width (central 80 %)
GLARE_LEVEL = 250
BLACK_LEVEL = 20
NIGHT_HOURS = (19, 20)
DAY_HOURS = (10, 11, 12, 13)
SHEET_SEED = 20261116
N_PERM = 10000


def road_region(gray: np.ndarray) -> np.ndarray:
    h, w = gray.shape
    return gray[int(h * ROW_FRAC):, int(w * COL_FRAC):round(w * (1 - COL_FRAC))]


def frame_metrics(gray: np.ndarray) -> dict[str, float]:
    roi = road_region(gray)
    return {
        "mean_lum": float(roi.mean()),
        "contrast": float(roi.std() / 255.0),
        "glare": float((roi >= GLARE_LEVEL).mean()),
        "black": float((roi <= BLACK_LEVEL).mean()),
    }


def visibility_score(contrast: float, black: float, glare: float) -> float:
    """contrast * (1 - black) * (1 - glare); see module docstring."""
    return float(contrast * (1.0 - black) * (1.0 - glare))


def load_gray(rel: str, root: Path | None = None) -> np.ndarray | None:
    img, _fmt, _trailer, _err = decode_bytes(((root or config.IMAGES_DIR) / rel).read_bytes())
    return None if img is None else cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)


def ranks(x: np.ndarray) -> np.ndarray:
    """Average ranks (1 = smallest), ties share the mean rank."""
    order = np.argsort(x, kind="stable")
    r = np.empty(len(x))
    r[order] = np.arange(1, len(x) + 1)
    for v in np.unique(x):
        m = x == v
        if m.sum() > 1:
            r[m] = r[m].mean()
    return r


def spearman(a, b, n_perm: int = N_PERM, seed: int = SHEET_SEED) -> dict:
    """Spearman rho with a two-sided permutation p-value. n < 3 or a constant input -> nulls."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    n = len(a)
    if n < 3 or np.ptp(a) == 0 or np.ptp(b) == 0:
        return {"n": n, "rho": None, "p_perm": None}
    ra, rb = ranks(a), ranks(b)
    rho = float(np.corrcoef(ra, rb)[0, 1])
    rng = np.random.default_rng(seed)
    hits = sum(abs(np.corrcoef(ra, rng.permutation(rb))[0, 1]) >= abs(rho) - 1e-12
               for _ in range(n_perm))
    return {"n": n, "rho": round(rho, 3), "p_perm": round((hits + 1) / (n_perm + 1), 4)}


def _slots() -> pl.DataFrame:
    q = pl.read_parquet(config.BRONZE / "frame_quality.parquet").filter(pl.col("status") == "ok")
    return q.select("camera_id", "ts", "path", "hour", "date")


def camera_row(nm: list[dict]) -> dict:
    """Per-camera aggregate: median of each metric over the camera's night frames, then the score
    from those medians. No night frames -> all None (reported as missing, never as zero)."""
    row: dict = {"n_night_frames": len(nm)}
    for k in ("mean_lum", "contrast", "glare", "black"):
        row[k] = float(np.median([m[k] for m in nm])) if nm else None
    row["night_visibility_score"] = (
        visibility_score(row["contrast"], row["black"], row["glare"]) if nm else None)
    return row


def score_cameras(max_cams: int | None = None) -> tuple[pl.DataFrame, pl.DataFrame]:
    """Returns (per-camera table, per-night-frame table)."""
    ok = _slots()
    day1 = ok["date"].min()
    cams = sorted(ok["camera_id"].unique().to_list(), key=lambda c: (len(c), c))[:max_cams]
    cam_rows, frame_rows_ = [], []
    for cam in cams:
        g = ok.filter(pl.col("camera_id") == cam)
        night = g.filter(pl.col("hour").is_in(NIGHT_HOURS))
        day = g.filter((pl.col("date") == day1) & pl.col("hour").is_in(DAY_HOURS))
        nm = []
        for path, ts in night.select("path", "ts").iter_rows():
            gray = load_gray(path)
            if gray is None:
                continue
            m = frame_metrics(gray)
            m["score"] = visibility_score(m["contrast"], m["black"], m["glare"])
            nm.append(m)
            frame_rows_.append({"camera_id": cam, "ts": ts, "path": path, **m})
        # day reference: pixelwise median of day-1 10-14h frames, same region (sizes must agree)
        dref = {"day_n_frames": 0, "day_mean_lum": None, "day_contrast": None}
        stack = [x for x in (load_gray(p) for p in day["path"].to_list()) if x is not None]
        if stack:
            shape = stack[0].shape
            stack = [x for x in stack if x.shape == shape]
            med = np.median(np.stack(stack), axis=0).astype(np.uint8)
            dm = frame_metrics(med)
            dref = {"day_n_frames": len(stack), "day_mean_lum": dm["mean_lum"],
                    "day_contrast": dm["contrast"]}
        row = {"camera_id": cam, **camera_row(nm), **dref}
        cam_rows.append(row)
        print(f"{cam}: night n={len(nm)} score={row['night_visibility_score']}", file=sys.stderr)
    schema = {"camera_id": pl.String, "n_night_frames": pl.Int64, "day_n_frames": pl.Int64,
              "day_mean_lum": pl.Float64, "day_contrast": pl.Float64, "mean_lum": pl.Float64,
              "contrast": pl.Float64, "glare": pl.Float64, "black": pl.Float64,
              "night_visibility_score": pl.Float64}
    cdf = pl.DataFrame(cam_rows, schema=schema).with_columns(
        pl.col("night_visibility_score").rank("min", descending=True).alias("rank_high_is_1"))
    fdf = pl.DataFrame(frame_rows_) if frame_rows_ else pl.DataFrame()
    return cdf, fdf


def make_sheet(cdf: pl.DataFrame, fdf: pl.DataFrame, out_png: Path, out_key: Path) -> list[dict]:
    """20 night frames (10 highest + 10 lowest camera scores), shuffled, lettered A..T.

    Each camera is shown by the night frame whose own score is closest to the camera's median
    score (deterministic). Only the letter is drawn; the key file holds camera, frame and score.
    """
    scored = cdf.filter(pl.col("night_visibility_score").is_not_null()).sort("night_visibility_score")
    pick = pl.concat([scored.head(10), scored.tail(10)])
    items = []
    for cam, sc in pick.select("camera_id", "night_visibility_score").iter_rows():
        f = fdf.filter(pl.col("camera_id") == cam).with_columns(
            (pl.col("score") - sc).abs().alias("d")).sort("d", "ts").row(0, named=True)
        items.append({"camera_id": cam, "path": f["path"], "ts": str(f["ts"]), "camera_score": sc})
    rng = np.random.default_rng(SHEET_SEED)
    order = rng.permutation(len(items))
    items = [items[i] for i in order]
    tw, th, cols = 352, 288, 5
    rows = (len(items) + cols - 1) // cols
    sheet = np.full((rows * th, cols * tw, 3), 255, np.uint8)
    for i, it in enumerate(items):
        it["letter"] = chr(ord("A") + i)
        data = (config.IMAGES_DIR / it["path"]).read_bytes()
        img, *_ = decode_bytes(data)
        h, w = img.shape[:2]
        s = min(tw / w, th / h)
        img = cv2.resize(img, (max(1, int(w * s)), max(1, int(h * s))))
        r, c = divmod(i, cols)
        y0, x0 = r * th, c * tw
        sheet[y0:y0 + img.shape[0], x0:x0 + img.shape[1]] = img
        cv2.rectangle(sheet, (x0, y0), (x0 + 34, y0 + 30), (255, 255, 255), -1)
        cv2.putText(sheet, it["letter"], (x0 + 5, y0 + 24), cv2.FONT_HERSHEY_SIMPLEX, 0.9,
                    (0, 0, 0), 2, cv2.LINE_AA)
        cv2.rectangle(sheet, (x0, y0), (x0 + tw - 1, y0 + th - 1), (255, 255, 255), 1)
    out_png.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_png), sheet)
    out_key.write_text(json.dumps(items, indent=1, ensure_ascii=False), encoding="utf-8")
    return items


def eye_agreement(items: list[dict], eye: dict[str, int]) -> dict:
    """Spearman between camera score and eye rank (1 = most visible road) over the 20 frames."""
    letters = [it["letter"] for it in items]
    score = [it["camera_score"] for it in items]
    eye_rank = [eye[letter] for letter in letters]
    # eye rank 1 = most visible -> negate so a higher number means more visible, like the score
    out = spearman(score, [-r for r in eye_rank])
    out["n_frames"] = len(letters)
    return out


def night_ratio_spearman(cdf: pl.DataFrame) -> dict:
    """Spearman (camera level) between night score and night motorcycle measures, cameras that
    have a human-labelled night frame (hour >= 19). Measures, each pooled over the camera's
    labelled night frames: AI/human motorcycle count ratio (undefined if the human count is 0),
    human motorcycle share, AI motorcycle share (share of car+motorcycle+bus+truck)."""
    from analysis.rq1_figure import VEHICLES, frame_rows  # lazy: pulls in matplotlib

    m = VEHICLES.index("motorcycle")
    per: dict[str, dict] = {}
    for r in frame_rows():
        if r["band"] != "night":
            continue
        d = per.setdefault(r["camera_id"], {"H": np.zeros(4), "Y": np.zeros(4), "n": 0})
        d["H"] += r["H"]
        d["Y"] += r["Y"]
        d["n"] += 1
    sc = dict(cdf.select("camera_id", "night_visibility_score").iter_rows())
    cams = sorted(c for c in per if sc.get(c) is not None)
    table = []
    for c in cams:
        h, y = per[c]["H"], per[c]["Y"]
        table.append({
            "camera_id": c, "n_labelled_night_frames": per[c]["n"], "score": sc[c],
            "human_moto": float(h[m]), "ai_moto": float(y[m]),
            "ai_over_human": float(y[m] / h[m]) if h[m] else None,
            "human_share": float(h[m] / h.sum()) if h.sum() else None,
            "ai_share": float(y[m] / y.sum()) if y.sum() else None})
    out: dict = {"n_cameras_with_labelled_night_frame": len(cams), "cameras": table}
    for key in ("ai_over_human", "human_share", "ai_share"):
        t = [r for r in table if r[key] is not None]
        out[key] = spearman([r["score"] for r in t], [r[key] for r in t])
    return out


def _clean(o):
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean(v) for v in o]
    if isinstance(o, float) and not np.isfinite(o):
        return None
    return o


def plot(cdf: pl.DataFrame, out_png: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    d = cdf.filter(pl.col("night_visibility_score").is_not_null()).sort("night_visibility_score")
    fig, ax = plt.subplots(1, 2, figsize=(11, 4.2), gridspec_kw={"width_ratios": [1.1, 1]})
    ax[0].bar(range(len(d)), d["night_visibility_score"], color="#2a78d6", width=1.0)
    ax[0].set_xlabel("cameras, sorted by score (lowest first)")
    ax[0].set_ylabel("night visibility score")
    ax[0].set_title("Road visibility in night snapshots, per camera", fontsize=10)
    ax[1].scatter(d["black"], d["glare"], s=14, c=d["night_visibility_score"], cmap="viridis")
    ax[1].set_xlabel("median black fraction (<=20) in road region")
    ax[1].set_ylabel("median glare fraction (>=250)")
    ax[1].set_title("What lowers the score (colour = score)", fontsize=10)
    for a in ax:
        a.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    out_png.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_png, dpi=130)


def run(out: Path, eye_path: Path | None, max_cams: int | None = None) -> dict:
    gold, figs = out / "data" / "gold", out / "docs" / "findings" / "figures"
    gold.mkdir(parents=True, exist_ok=True)
    cdf, fdf = score_cameras(max_cams)
    cdf.write_parquet(gold / "night_visibility.parquet")
    items = make_sheet(cdf, fdf, figs / "night_visibility_sheet.png",
                       figs / "night_visibility_sheet_key.json")
    plot(cdf, figs / "night_visibility.png")
    s = cdf["night_visibility_score"].drop_nulls()
    summary: dict = {
        "status": "exploratory", "plan_fixed": "2026-11-16", "generated": datetime.now().isoformat(
            timespec="seconds"),
        "region": {"rows_from_frac": ROW_FRAC, "cols_frac": [COL_FRAC, 1 - COL_FRAC]},
        "formula": "contrast * (1 - black) * (1 - glare); contrast = std(gray)/255",
        "n_cameras": cdf.height, "n_cameras_scored": len(s),
        "n_cameras_without_night_frames": cdf.height - len(s),
        "score_quantiles": {q: float(s.quantile(q)) for q in (0.0, 0.1, 0.25, 0.5, 0.75, 0.9, 1.0)}
        if len(s) else None,
        "lowest_10": cdf.sort("night_visibility_score").head(10).select(
            "camera_id", "night_visibility_score", "n_night_frames").to_dicts(),
        "highest_10": cdf.sort("night_visibility_score", descending=True).head(10).select(
            "camera_id", "night_visibility_score", "n_night_frames").to_dicts(),
    }
    try:
        summary["night_motorcycle_ratio_spearman"] = night_ratio_spearman(cdf)
    except (ImportError, OSError, KeyError, pl.exceptions.PolarsError) as e:  # label/eval inputs absent (e.g. CI) -> null, never silently dropped
        summary["night_motorcycle_ratio_spearman"] = {"error": repr(e)}
    if eye_path and eye_path.exists():
        eye = json.loads(eye_path.read_text(encoding="utf-8"))
        eye = eye.get("ranks", eye)
        summary["eye_agreement"] = eye_agreement(items, {k: int(v) for k, v in eye.items()})
    (gold / "night_visibility_summary.json").write_text(
        json.dumps(_clean(summary), indent=1, allow_nan=False), encoding="utf-8")
    return summary


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=config.ROOT)
    ap.add_argument("--eye", type=Path, default=None, help="JSON {letter: eye rank 1..20}")
    ap.add_argument("--max-cams", type=int, default=None)
    a = ap.parse_args()
    try:
        import psutil

        psutil.Process().nice(psutil.BELOW_NORMAL_PRIORITY_CLASS)
    except (ImportError, OSError, AttributeError):
        print("psutil priority change unavailable", file=sys.stderr)
    s = run(a.out, a.eye, a.max_cams)
    print(json.dumps(_clean(s), indent=1)[:4000])


if __name__ == "__main__":
    main()
