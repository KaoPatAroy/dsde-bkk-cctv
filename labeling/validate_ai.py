"""Validate the AI labeler (Codex) against the 100 blind human frames -> eval_set/ai_validation.json.

PRE-REGISTERED PASS RULE (fixed 2026-11-12, before any human or AI label exists; do not change after):

    On the 100 human hybrid frames (human truth = the single labeler's count, or the mean of both
    people's counts on the 20 shared frames; frames either side marks unusable are excluded and
    reported), AI labels are ACCEPTED for a class iff
      * ICC(2,1) between AI count and human truth >= 0.9, AND
      * for the vehicle classes (car, motorcycle, bus, truck): |share bias| <= 2 percentage points,
        where share = class total / (car + motorcycle + bus + truck totals), pooled over the frames,
        and share bias = AI share - human share.
    person and bicycle are judged on ICC alone. A class whose ICC is undefined is NOT accepted.
    The motorcycle class must be accepted for AI labels to be used in any motorcycle claim.
    The evaluation needs all 100 human frames done and all their AI labels; otherwise the decision is
    "incomplete" and no class is accepted. If a class is not accepted, detector scoring for it uses
    only the 100 human frames. Human-human agreement on the 20 shared frames is reported alongside
    (reference ceiling for the AI, not part of the rule).

Also reported per class: MAE, bias (AI - human), quadratic-weighted kappa (human truth rounded half up).

    python -m labeling.validate_ai
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from labeling import agreement
from labeling.common import CLASSES, EVAL_DIR, LABELER_NAMES, LABELS_DIR, load_label
from labeling.hybrid import ASSIGNMENTS, read_assignments

VEHICLES = ("car", "motorcycle", "bus", "truck")
ICC_MIN = 0.9
SHARE_BIAS_MAX_PP = 2.0
OUT = EVAL_DIR / "ai_validation.json"


def share_pp(counts: dict[str, float]) -> dict[str, float | None]:
    tot = sum(counts[c] for c in VEHICLES)
    return {c: (100 * counts[c] / tot if tot else None) for c in VEHICLES}


def class_metrics(ai: np.ndarray, human: np.ndarray) -> dict:
    return {
        "n": len(ai),
        "icc2_1": agreement.icc2_1(ai, human),
        "weighted_kappa": agreement.weighted_kappa(ai, np.floor(human + 0.5).astype(int)),
        "mae": float(np.abs(ai - human).mean()),
        "bias_ai_minus_human": float((ai - human).mean()),
        "mean_ai": float(ai.mean()),
        "mean_human": float(human.mean()),
    }


def evaluate(ai: dict[str, dict], human: dict[str, dict[str, dict]], n_expected: int = 100) -> dict:
    """ai: frame_id -> {counts, unusable}; human: frame_id -> {labeler -> {counts, unusable, done}}."""
    rows, excluded = [], {"human_unusable": 0, "ai_unusable": 0, "missing_human": 0, "missing_ai": 0}
    for fid, labs in sorted(human.items()):
        done = [lab for lab in labs.values() if lab and lab.get("done")]
        if len(done) < len(labs):
            excluded["missing_human"] += 1
            continue
        a = ai.get(fid)
        if not a or a.get("failed") or a.get("counts") is None:
            excluded["missing_ai"] += 1
            continue
        if any(lab["unusable"] for lab in done):
            excluded["human_unusable"] += 1
            continue
        if a["unusable"]:
            excluded["ai_unusable"] += 1
            continue
        truth = {c: float(np.mean([lab["counts"][c] for lab in done])) for c in CLASSES}
        rows.append((fid, a["counts"], truth))
    complete = len(human) >= n_expected and not excluded["missing_human"] and not excluded["missing_ai"]
    res: dict = {"frames_expected": n_expected, "frames_in_plan": len(human), "frames_compared": len(rows),
                 "excluded": excluded, "classes": {}, "rule": {
                     "icc_min": ICC_MIN, "share_bias_max_pp": SHARE_BIAS_MAX_PP,
                     "vehicle_classes": list(VEHICLES)}}
    if rows:
        tot_ai = {c: float(sum(r[1][c] for r in rows)) for c in CLASSES}
        tot_h = {c: float(sum(r[2][c] for r in rows)) for c in CLASSES}
        sa, sh = share_pp(tot_ai), share_pp(tot_h)
        for c in CLASSES:
            m = class_metrics(np.array([r[1][c] for r in rows], float), np.array([r[2][c] for r in rows]))
            if c in VEHICLES and sa[c] is not None and sh[c] is not None:
                m.update(share_ai_pct=sa[c], share_human_pct=sh[c], share_bias_pp=sa[c] - sh[c])
            icc_ok = m["icc2_1"] is not None and m["icc2_1"] >= ICC_MIN
            share_ok = c not in VEHICLES or (
                m.get("share_bias_pp") is not None and abs(m["share_bias_pp"]) <= SHARE_BIAS_MAX_PP)
            m.update(icc_ok=icc_ok, share_ok=share_ok, accepted=bool(complete and icc_ok and share_ok))
            res["classes"][c] = m
    res["decision"] = "incomplete" if not complete else "evaluated"
    acc = [c for c, m in res["classes"].items() if m["accepted"]]
    res["accepted_classes"] = acc
    res["ai_labels_usable_for_motorcycle_claims"] = "motorcycle" in acc
    return res


def load_ai(frame_ids, ai_dir: Path) -> dict[str, dict]:
    out = {}
    for fid in frame_ids:
        p = ai_dir / f"{fid}.json"
        if p.exists():
            out[fid] = json.loads(p.read_text(encoding="utf-8"))
    return out


def compute(assignments: list[dict] | None = None, labels_dir: Path = LABELS_DIR,
            ai_dir: Path | None = None) -> dict:
    assignments = assignments if assignments is not None else read_assignments(ASSIGNMENTS)
    ai_dir = ai_dir or labels_dir / "ai_codex"
    human: dict[str, dict[str, dict]] = {}
    for a in assignments:
        human.setdefault(a["frame_id"], {})[a["labeler"]] = load_label(a["labeler"], a["frame_id"], labels_dir)
    res = evaluate(load_ai(human, ai_dir), human, n_expected=len({a["frame_id"] for a in assignments}))
    shared = [{"frame_id": f, "labelers": list(L), "in_box_set": False}
              for f, L in human.items() if len(L) > 1]
    res["human_human_shared"] = agreement.compute(*LABELER_NAMES, labels_dir=labels_dir, manifest=shared)
    return res


def main() -> None:
    res = compute()
    EVAL_DIR.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=2) + "\n", encoding="utf-8")
    print(f"decision: {res['decision']}; compared {res['frames_compared']}/{res['frames_in_plan']} frames; "
          f"excluded {res['excluded']}")
    f = lambda v: "  n/a" if v is None else f"{v:5.2f}"
    print(f"{'class':<11}{'ICC':>6}{'MAE':>6}{'bias':>7}{'share pp':>9}  accepted")
    for c, m in res["classes"].items():
        print(f"{c:<11}{f(m['icc2_1'])}{m['mae']:6.2f}{m['bias_ai_minus_human']:7.2f}"
              f"{m.get('share_bias_pp', float('nan')):9.2f}  {m['accepted']}")
    print("accepted:", res["accepted_classes"], "| motorcycle usable:",
          res["ai_labels_usable_for_motorcycle_claims"])
    print("written", OUT)


if __name__ == "__main__":
    main()
