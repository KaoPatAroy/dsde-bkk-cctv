"""A6c: EXPLORATORY count calibration of the detector candidates (post-hoc, NOT pre-registered).

Why: the pre-registered check (``analysis.eval_detector``, issue #6) found that no detector meets the
rule. This asks a narrower, clearly post-hoc question: can a simple calibration, fitted on the TUNE
half of the human labels, make detector counts pass the same rule on the TEST half?

Leakage guard: every fitted quantity (variant, per-class threshold, per-class scale) uses TUNE DAY
frames only; TEST frames are touched once, for the verdict. Same reference frames, same 50/50 split
(``split_manifest`` on the full manifest) and same pass rule (|share bias| <= 5 pp AND count MAE <=
30 % on day frames) as the pre-registered evaluation. AI labels are not used (they were not accepted).

Calibration (few parameters: the tune half is ~50 frames):
  1. ``truck_as_car``: count detector "truck" as car. Labelers count pickups as car (GUIDE), while
     COCO detectors call most pickups "truck"; humans recorded almost no trucks. Variant "plain"
     keeps the classes. The variant is chosen on TUNE.
  2. One confidence threshold per vehicle class (grid 0.10..0.90), chosen on TUNE.
  3. One scale factor per class: tune human total / tune detector total. This forces tune share bias
     to 0, so the threshold is chosen to minimise tune count MAE% of the scaled counts.

The pre-registered verdict and ``model_eval.json`` are NOT changed by this module.

    python -m analysis.calibrate_detector [--data-root D] [--labels-dir L]
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np

from analysis import eval_detector as E
from labeling.common import LABELS_DIR, read_manifest
from labeling.hybrid import read_assignments

VARIANTS = ("plain", "truck_as_car")
OUT = E.OUT_DIR / "calibration.json"
REPORT = E.config.ROOT / "docs" / "reports" / "A6c_calibration_exploratory.md"
NV = E.NV
CAR, TRUCK = E.VEHICLES.index("car"), E.VEHICLES.index("truck")


def vehicle_counts(cand: E.Candidates, ids: list[str], thr: np.ndarray, variant: str) -> np.ndarray:
    """[n, 4] vehicle counts with a per-class threshold; ``truck_as_car`` folds trucks into cars."""
    Y = np.zeros((len(ids), NV))
    for j in range(NV):
        Y[:, j] = cand.counts(ids, float(thr[j]))[:, j]
    if variant == "truck_as_car":
        Y[:, CAR] += Y[:, TRUCK]
        Y[:, TRUCK] = 0.0
    return Y


def fit_scale(H: np.ndarray, Y: np.ndarray) -> np.ndarray:
    """Per-class human total / detector total (1.0 where the detector found nothing)."""
    th, ty = H.sum(axis=0), Y.sum(axis=0)
    return np.where(ty > 0, th / np.where(ty > 0, ty, 1.0), 1.0)


def mae_pct(H: np.ndarray, Y: np.ndarray) -> np.ndarray:
    """Per-class count MAE as % of max(mean human count, SPARSE_MEAN) (the tune objective's floor)."""
    return 100 * np.abs(Y - H).mean(axis=0) / np.maximum(H.mean(axis=0), E.SPARSE_MEAN)


def fit_config(cand: E.Candidates, ids_tune: list[str], H_tune: np.ndarray,
               grid: list[float] = E.CONF_GRID) -> dict:
    """Choose variant, per-class thresholds and scales on TUNE frames only."""
    best = None
    for variant in VARIANTS:
        thr = np.zeros(NV)
        # per-class search; the scale makes the class's tune total match, so MAE decides
        for j in range(NV):
            scores = []
            for t in grid:
                tj = np.full(NV, t)
                Y = vehicle_counts(cand, ids_tune, tj, variant)
                Ys = Y * fit_scale(H_tune, Y)
                scores.append((mae_pct(H_tune, Ys)[j], t))
            thr[j] = min(scores)[1]
        Y = vehicle_counts(cand, ids_tune, thr, variant)
        scale = fit_scale(H_tune, Y)
        obj = float(mae_pct(H_tune, Y * scale).sum())
        if best is None or obj < best["tune_objective"]:
            best = {"variant": variant, "thresholds": thr.tolist(), "scale": scale.tolist(),
                    "tune_objective": obj}
    return best


def apply(cand: E.Candidates, ids: list[str], fit: dict) -> np.ndarray:
    """[n, 6] calibrated counts (vehicle classes scaled; person/bicycle left at 0 = not scored)."""
    Y = vehicle_counts(cand, ids, np.array(fit["thresholds"]), fit["variant"]) * np.array(fit["scale"])
    return np.hstack([Y, np.zeros((len(ids), len(E.CLASSES) - NV))])


def evaluate(cand: E.Candidates, frames: list[dict], H_all: np.ndarray, avail_all: np.ndarray,
             test_all: np.ndarray) -> dict:
    keep = [i for i, f in enumerate(frames) if f["frame_id"] in cand.ok_ids]
    if not keep:
        return {"status": "no_frames"}
    fr = [frames[i] for i in keep]
    ids = np.array([f["frame_id"] for f in fr])
    H, avail, test = H_all[keep], avail_all[keep], test_all[keep]
    day = np.array([f["band"] == "day" for f in fr])
    tune_day = ~test & day
    fit = fit_config(cand, list(ids[tune_day]), H[tune_day, :NV])
    Yc = apply(cand, list(ids), fit)
    avail_v = avail.copy()
    avail_v[:, NV:] = False  # calibration covers vehicle classes only

    def block(rows):
        cm = E.count_metrics(H, Yc, avail_v, rows)
        cm["pass"] = E.decisions(cm)
        return cm

    out = {"status": "ok", "fit": fit, "n_tune_day": int(tune_day.sum()),
           "n_test_day": int((test & day).sum()),
           "tune_day": block(tune_day), "test_day": block(test & day),
           "test_by_lighting": {b: block(test & np.array([f["band"] == b for f in fr]))
                                for b in E.BANDS}}
    out["test_day_pass"] = out["test_day"]["pass"]
    out["valid_classes_test_day"] = [c for c in E.VEHICLES if out["test_day_pass"][c]]
    return out


def run(data_root: Path = E.config.DATA, labels_dir: Path = LABELS_DIR, out: Path | None = OUT,
        report: Path | None = REPORT, configs: list[str] | None = None) -> dict:
    manifest = read_manifest(E.MANIFEST)
    frames, excl = E.build_reference(manifest, read_assignments(E.ASSIGNMENTS), labels_dir, [])
    if excl.pop("synthetic"):
        raise SystemExit("synthetic labels: refusing to calibrate")
    H, avail = E.counts_matrix(frames), E.availability(frames, [])
    test_map = E.split_manifest(manifest)
    test = np.array([test_map[f["frame_id"]] for f in frames], bool)
    results = {}
    for name in configs or E.CONFIGS:
        cand = E.load_candidates(data_root, name)
        results[name] = {"status": "missing_candidates"} if cand is None else evaluate(
            cand, frames, H, avail, test)
    res = {"generated": datetime.now().isoformat(timespec="seconds"),
           "exploratory": True, "pre_registered": False,
           "note": "Post-hoc calibration fitted on TUNE day frames, verdict on TEST day frames with "
                   "the pre-registered rule. Does not change the pre-registered verdict.",
           "n_reference_frames": len(frames), "excluded": excl, "configs": results}
    if out:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(res, indent=1, default=E._json_default) + "\n", encoding="utf-8")
    if report:
        report.write_text(render(res), encoding="utf-8")
    return res


def render(res: dict) -> str:
    f = E._f
    lines = ["# A6c: count calibration (EXPLORATORY, post-hoc)", "",
             ("Not pre-registered. Fitted on TUNE day frames (variant, per-class confidence threshold, "
              "per-class scale = tune human total / tune detector total); verdict on TEST day frames "
              "with the pre-registered rule (|share bias| <= 5 pp AND count MAE <= 30 %). The "
              "pre-registered verdict (no detector meets the rule) stands; this only asks whether a "
              "simple tune-fitted correction transfers to unseen frames."), "",
             f"Reference frames: {res['n_reference_frames']} (human only).", ""]
    rows = []
    for name, r in res["configs"].items():
        if r.get("status") != "ok":
            rows.append([name, r.get("status"), "", "", "", "", ""])
            continue
        td = r["test_day"]["classes"]
        rows.append([name, r["fit"]["variant"], f"{r['n_tune_day']}/{r['n_test_day']}",
                     f"{f(td['motorcycle']['share_bias_pp'], 1)} / {f(td['motorcycle']['mae_pct'], 0)}",
                     f"{f(td['car']['share_bias_pp'], 1)} / {f(td['car']['mae_pct'], 0)}",
                     ", ".join(r["valid_classes_test_day"]) or "none",
                     " ".join(f"{t:.2f}" for t in r["fit"]["thresholds"])])
    lines += [E.md_table(["config", "variant", "tune/test day frames",
                          "moto bias pp / MAE % (test)", "car bias pp / MAE % (test)",
                          "pass on test", "thr car/moto/bus/truck"], rows), "",
              ("Small sample: about 25-30 test day frames; a pass here is a hypothesis to confirm on "
               "new labels, not a validated measurement."), ""]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--data-root", type=Path, default=E.config.DATA)
    ap.add_argument("--labels-dir", type=Path, default=LABELS_DIR)
    ap.add_argument("--configs", nargs="*", default=None)
    ap.add_argument("--out", type=Path, default=OUT, help="calibration json to write")
    ap.add_argument("--report", type=Path, default=REPORT, help="markdown report to write")
    a = ap.parse_args(argv)
    res = run(a.data_root, a.labels_dir, out=a.out, report=a.report, configs=a.configs)
    for name, r in res["configs"].items():
        if r.get("status") == "ok":
            td = r["test_day"]["classes"]
            print(f"{name:22s} {r['fit']['variant']:13s} test-day moto bias "
                  f"{E._f(td['motorcycle']['share_bias_pp'], 1)} pp MAE {E._f(td['motorcycle']['mae_pct'], 0)}% | "
                  f"car bias {E._f(td['car']['share_bias_pp'], 1)} MAE {E._f(td['car']['mae_pct'], 0)}% | "
                  f"pass: {r['valid_classes_test_day'] or 'none'}")
        else:
            print(name, r.get("status"))
    print("written", a.out, "and", a.report)
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
