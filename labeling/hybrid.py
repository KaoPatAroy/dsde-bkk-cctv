"""Hybrid labeling plan -> labeling/eval_set/assignments_hybrid.csv (stdlib only, deterministic).

Design (decided by the project lead):
* An AI labeler (Codex CLI, see ``ai_label.py``) counts all 600 manifest frames.
* Humans blind-label only 100 of those frames, to measure the AI labeler (``validate_ai.py``).
* 100 human frames = 40 ``kao_only`` + 40 ``boomudm_only`` + 20 ``shared`` (both people, independent).
  Each person labels 60 frames. 20 of the 100 are box-set frames (8 / 8 / 4 over the three groups),
  drawn blind (no YOLO pre-fill, ever); the rest are count-only.
* Frames come from the existing 600-frame manifest (no resampling). The 20 shared frames are taken from
  the manifest's overlap frames; the 80 single-labeler frames from its non-overlap frames.
* Each group is stratified (day / rain_prov / night / dusk / dawn, same shares as ``sample.py``) and
  spread over cameras (least-used camera first, over all 100 picks).
* Active plan (``ACTIVE_PLAN``, changed 2026-11-12 before any human label existed): ``kao_solo`` -
  Kao labels all 100 frames (the 40 ``boomudm_only`` frames move to Kao and become ``kao_only``);
  Boomudm labels only the 20 ``shared`` frames (optional, ~7 min) so human-human agreement can still be
  measured. Frame selection, strata and box frames are unchanged; only who labels changes.

    python -m labeling.hybrid
"""

from __future__ import annotations

import csv
import random
from collections import Counter, defaultdict
from pathlib import Path

from labeling.common import EVAL_DIR, LABELER_NAMES, read_manifest

ASSIGNMENTS = EVAL_DIR / "assignments_hybrid.csv"
SEED = 20261112
GROUPS = ("shared", "kao_only", "boomudm_only")
GROUP_SIZE = {"shared": 20, "kao_only": 40, "boomudm_only": 40}
GROUP_BOX = {"shared": 4, "kao_only": 8, "boomudm_only": 8}
# Same stratum shares as labeling/sample.py (a test checks they stay equal).
STRATUM_SHARE = {"day": 0.40, "rain_prov": 1 / 6, "night": 0.20, "dusk": 2 / 15, "dawn": 0.10}
FIELDS = ["frame_id", "labeler", "group", "in_box_set"]
PLANS = ("split", "kao_solo")
ACTIVE_PLAN = "kao_solo"


def largest_remainder(weights: dict[str, float], k: int) -> dict[str, int]:
    tot = sum(weights.values())
    raw = {s: w * k / tot for s, w in weights.items()}
    out = {s: int(v) for s, v in raw.items()}
    for s in sorted(raw, key=lambda s: (-(raw[s] - out[s]), s))[: k - sum(out.values())]:
        out[s] += 1
    return out


def _pick_spread(pool: list[dict], k_by_stratum: dict[str, int], rng: random.Random,
                 used_cams: Counter) -> list[dict]:
    """Per stratum, pick frames preferring the least-used camera (used_cams is updated)."""
    chosen: list[dict] = []
    for s in sorted(k_by_stratum):
        avail = [r for r in pool if r["stratum"] == s]
        if len(avail) < k_by_stratum[s]:
            raise ValueError(f"stratum {s}: need {k_by_stratum[s]}, only {len(avail)} frames")
        for _ in range(k_by_stratum[s]):
            m = min(used_cams[r["camera_id"]] for r in avail)
            r = rng.choice([r for r in avail if used_cams[r["camera_id"]] == m])
            avail.remove(r)
            used_cams[r["camera_id"]] += 1
            chosen.append(r)
    return chosen


def build_assignments(manifest: list[dict], seed: int = SEED, sizes: dict[str, int] | None = None,
                      box: dict[str, int] | None = None,
                      labelers: tuple[str, str] = LABELER_NAMES) -> list[dict]:
    sizes, box = sizes or GROUP_SIZE, box or GROUP_BOX
    rng = random.Random(seed)
    rows = sorted(manifest, key=lambda r: r["frame_id"])
    pools = {"shared": [r for r in rows if len(r["labelers"]) > 1]}
    singles = [r for r in rows if len(r["labelers"]) == 1]
    pools["kao_only"] = pools["boomudm_only"] = singles
    taken: set[str] = set()
    used_cams: Counter = Counter()
    out: list[dict] = []
    for g in GROUPS:  # shared first: its pool is the scarcest
        pool = [r for r in pools[g] if r["frame_id"] not in taken]
        picked = _pick_spread(pool, largest_remainder(STRATUM_SHARE, sizes[g]), rng, used_cams)
        n_by_s = Counter(r["stratum"] for r in picked)
        box_ids = {r["frame_id"] for r in _pick_spread(
            picked, largest_remainder(dict(n_by_s), box[g]), rng, Counter())}
        for r in sorted(picked, key=lambda r: r["frame_id"]):
            taken.add(r["frame_id"])
            who = labelers if g == "shared" else (labelers[0] if g == "kao_only" else labelers[1],)
            for name in who:
                out.append({"frame_id": r["frame_id"], "labeler": name, "group": g,
                            "in_box_set": r["frame_id"] in box_ids})
    return out


def apply_plan(rows: list[dict], plan: str = ACTIVE_PLAN,
               labelers: tuple[str, str] = LABELER_NAMES) -> list[dict]:
    """Reassign labelers without changing which frames are in the study.

    ``split``: as built (40 / 40 / 20). ``kao_solo``: the second labeler's single frames go to the first
    labeler (group becomes ``kao_only``); shared frames keep both labelers.
    """
    if plan not in PLANS:
        raise ValueError(f"unknown plan {plan!r}; choose from {PLANS}")
    if plan == "split":
        return [dict(r) for r in rows]
    first = labelers[0]
    return [{**r, "labeler": first, "group": "kao_only"} if r["group"] == "boomudm_only"
            else dict(r) for r in rows]


def write_assignments(rows: list[dict], path: Path = ASSIGNMENTS) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, FIELDS, lineterminator="\n")
        w.writeheader()
        for r in rows:
            w.writerow({**r, "in_box_set": str(r["in_box_set"]).lower()})


def read_assignments(path: Path = ASSIGNMENTS) -> list[dict]:
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        r["in_box_set"] = r["in_box_set"].lower() in ("true", "1")
    return rows


def hybrid_manifest(manifest: list[dict], assignments: list[dict]) -> list[dict]:
    """Manifest rows restricted to the hybrid frames, with the hybrid box flag and labelers.

    ``labelers`` lists everyone who labels the frame in the hybrid plan (both for shared frames);
    ``no_prefill`` is always set: hybrid frames never show YOLO boxes.
    """
    by_frame: dict[str, list[dict]] = defaultdict(list)
    for a in assignments:
        by_frame[a["frame_id"]].append(a)
    out = []
    for r in manifest:
        a = by_frame.get(r["frame_id"])
        if a:
            out.append({**r, "in_box_set": a[0]["in_box_set"], "group": a[0]["group"],
                        "labelers": [x["labeler"] for x in a], "no_prefill": True})
    return out


def summarize(rows: list[dict], manifest: list[dict] | None = None) -> str:
    frames = {r["frame_id"]: r for r in rows}
    lines = [f"human frames: {len(frames)}, rows: {len(rows)}"]
    for g in GROUPS:
        fr = [r for r in frames.values() if r["group"] == g]
        lines.append(f"{g}: {len(fr)} frames, {sum(r['in_box_set'] for r in fr)} box")
    for name in LABELER_NAMES:
        mine = [r for r in rows if r["labeler"] == name]
        lines.append(f"{name}: {len(mine)} frames, {sum(r['in_box_set'] for r in mine)} box")
    if manifest:
        st = {r["frame_id"]: r["stratum"] for r in manifest}
        lines.append("strata: " + str(dict(sorted(Counter(st[f] for f in frames).items()))))
        cams = Counter(r["frame_id"].split("_")[0] for r in frames.values())
        lines.append(f"cameras: {len(cams)}, max frames/camera: {max(cams.values())}")
    return "\n".join(lines)


def main() -> None:
    manifest = read_manifest()
    rows = apply_plan(build_assignments(manifest))
    write_assignments(rows)
    print(summarize(rows, manifest))
    print("written", ASSIGNMENTS)


if __name__ == "__main__":
    main()
