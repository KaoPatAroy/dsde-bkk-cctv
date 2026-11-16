"""A5 stratified sampling of the human eval set -> labeling/eval_set/manifest.csv.

Population: frames with status ``ok`` in data/bronze/frame_quality.parquet
(regenerate with ``python -m pipeline.ingest && python -m pipeline.quality``).

Design (deterministic, seed below):
* 600 count frames, stratified by lighting band and a provisional rain stratum:
  day 07-17h, dusk 17-19h, night 19h+, dawn 06-07h, and ``rain_prov`` = date+hour windows that
  are only *likely* rain (no rain data yet: 28 Aug 11-16h, 29 Aug 13-18h, 31 Aug 12-17h).
  The rain stratum overrides the lighting band. Replace it with BMA gauge data when it lands.
* every camera is guaranteed 4 frames (one day, one rain, one night, one dusk-or-dawn when
  available; the committed manifest ends up with >= 6 per camera),
  the rest is filled to the stratum quotas, always from the least-used camera first;
  at most one frame per camera per (date, hour).
* 100 box frames (subset, stratum-proportional, spread over cameras).
* 100 overlap frames labelled by both people: 30 from the box set + 70 from the rest.
* the other 500 frames are split evenly between the two labelers.
"""

from __future__ import annotations

import random
from collections import defaultdict
from datetime import datetime

import polars as pl

from labeling.common import LABELER_NAMES, MANIFEST
from pipeline import config

SEED = 20260825
N_TOTAL, N_BOX, N_OVERLAP, N_OVERLAP_BOX = 600, 100, 100, 30
MIN_PER_CAMERA = 4

# Share of the total per stratum (sums to 1).
STRATUM_SHARE = {"day": 0.40, "rain_prov": 1 / 6, "night": 0.20, "dusk": 2 / 15, "dawn": 0.10}

# (date, first hour, last hour inclusive) provisional "likely rain" windows.
RAIN_WINDOWS = [("2026-08-28", 11, 16), ("2026-08-29", 13, 18), ("2026-08-31", 12, 17)]


def lighting_band(hour: int) -> str:
    if hour < 7:
        return "dawn"
    if hour < 17:
        return "day"
    if hour < 19:
        return "dusk"
    return "night"


def stratum_of(ts: datetime) -> str:
    d = ts.strftime("%Y-%m-%d")
    for date, h0, h1 in RAIN_WINDOWS:
        if d == date and h0 <= ts.hour <= h1:
            return "rain_prov"
    return lighting_band(ts.hour)


def frame_id(camera_id: str, ts: datetime) -> str:
    return f"{camera_id}_{ts:%Y%m%d_%H%M%S}"


def largest_remainder(weights: dict[str, float], k: int) -> dict[str, int]:
    """Integer allocation of k proportional to weights (ties broken by key order)."""
    tot = sum(weights.values())
    raw = {s: w * k / tot for s, w in weights.items()}
    out = {s: int(v) for s, v in raw.items()}
    rest = k - sum(out.values())
    for s in sorted(raw, key=lambda s: (-(raw[s] - out[s]), s))[:rest]:
        out[s] += 1
    return out


def _pick_spread(pool: list[dict], k_by_stratum: dict[str, int], rng: random.Random,
                 used_cams: dict[str, int]) -> list[dict]:
    """Pick frames per stratum, preferring cameras not yet used (used_cams is updated)."""
    chosen = []
    for s in sorted(k_by_stratum):
        avail = [r for r in pool if r["stratum"] == s]
        for _ in range(min(k_by_stratum[s], len(avail))):
            m = min(used_cams[r["camera_id"]] for r in avail)
            r = rng.choice([r for r in avail if used_cams[r["camera_id"]] == m])
            avail.remove(r)
            used_cams[r["camera_id"]] += 1
            chosen.append(r)
    return chosen


def _proportional(pool: list[dict], k: int) -> dict[str, int]:
    w: dict[str, float] = defaultdict(float)
    for r in pool:
        w[r["stratum"]] += 1
    a = largest_remainder(w, k)
    return {s: min(v, int(w[s])) for s, v in a.items()}


def build_manifest(
    fq: pl.DataFrame, *, n_total: int = N_TOTAL, n_box: int = N_BOX,
    n_overlap: int = N_OVERLAP, n_overlap_box: int = N_OVERLAP_BOX,
    min_per_camera: int = MIN_PER_CAMERA, seed: int = SEED,
    labelers: tuple[str, str] = LABELER_NAMES,
) -> pl.DataFrame:
    rng = random.Random(seed)
    ok = fq.filter(pl.col("status") == "ok").select("camera_id", "ts", "path")
    ok = ok.sort("camera_id", "ts")
    cands: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    for r in ok.iter_rows(named=True):
        r["stratum"] = stratum_of(r["ts"])
        r["frame_id"] = frame_id(r["camera_id"], r["ts"])
        cands[r["camera_id"]][r["stratum"]].append(r)
    cams = sorted(cands)
    quota = largest_remainder({k: v * n_total for k, v in STRATUM_SHARE.items()}, n_total)
    picked: list[dict] = []
    count: dict[str, int] = defaultdict(int)
    taken: set[tuple] = set()  # (camera, date, hour)
    n_by_stratum: dict[str, int] = defaultdict(int)

    def free(cam: str, s: str) -> list[dict]:
        return [r for r in cands[cam][s] if (cam, r["ts"].date(), r["ts"].hour) not in taken]

    def take(cam: str, s: str) -> bool:
        pool = free(cam, s)
        if not pool:
            return False
        r = rng.choice(pool)
        taken.add((cam, r["ts"].date(), r["ts"].hour))
        picked.append(r)
        count[cam] += 1
        n_by_stratum[s] += 1
        return True

    # 1) guarantee per camera: day, rain, night, dusk-or-dawn (as many as exist).
    for i, cam in enumerate(cams):
        order = ["day", "rain_prov", "night", "dusk" if i % 2 == 0 else "dawn"]
        order += [s for s in ("dusk", "dawn", "day") if s not in order]
        got = 0
        for s in order:
            if got >= min_per_camera:
                break
            if n_by_stratum[s] < quota.get(s, 0) and take(cam, s):
                got += 1
    # 2) fill stratum quotas from the least-used camera.
    for s in sorted(quota, key=lambda s: -quota[s]):
        while n_by_stratum[s] < quota[s]:
            opts = [c for c in cams if free(c, s)]
            if not opts:
                break
            m = min(count[c] for c in opts)
            take(rng.choice([c for c in opts if count[c] == m]), s)
    # 3) shortfall (a stratum ran out): top up from any stratum, least-used camera first.
    while len(picked) < n_total:
        opts = [(c, s) for c in cams for s in sorted(cands[c]) if free(c, s)]
        if not opts:
            break
        m = min(count[c] for c, _ in opts)
        take(*rng.choice([o for o in opts if count[o[0]] == m]))

    picked.sort(key=lambda r: r["frame_id"])
    # 4) box set: stratum-proportional subset, spread over cameras.
    strat_n: dict[str, float] = defaultdict(float)
    for r in picked:
        strat_n[r["stratum"]] += 1
    box = _pick_spread(picked, largest_remainder(strat_n, n_box), rng, defaultdict(int))
    box_ids = {r["frame_id"] for r in box}
    # 5) overlap: n_overlap_box from the box set, the rest from non-box frames.
    non_box = [r for r in picked if r["frame_id"] not in box_ids]
    used: dict[str, int] = defaultdict(int)
    ov = _pick_spread(box, _proportional(box, n_overlap_box), rng, used)
    ov += _pick_spread(non_box, _proportional(non_box, n_overlap - len(ov)), rng, used)
    ov_ids = {r["frame_id"] for r in ov}
    # 6) split the rest evenly (box frames first, so both get half the box work).
    rest = [r for r in picked if r["frame_id"] not in ov_ids]
    rng.shuffle(rest)
    rest.sort(key=lambda r: (r["frame_id"] not in box_ids, r["stratum"]))
    who = {r["frame_id"]: labelers[i % 2] for i, r in enumerate(rest)}
    both = ";".join(labelers)
    rows = [{
        "frame_id": r["frame_id"], "camera_id": r["camera_id"],
        "ts": f"{r['ts']:%Y-%m-%d %H:%M:%S}", "path": r["path"], "stratum": r["stratum"],
        "in_box_set_600plan": r["frame_id"] in box_ids,
        "labelers": both if r["frame_id"] in ov_ids else who[r["frame_id"]],
    } for r in picked]
    return pl.DataFrame(rows)


def summarize(m: pl.DataFrame) -> str:
    lines = [f"frames: {m.height}, cameras: {m['camera_id'].n_unique()}",
             f"min frames/camera: {m.group_by('camera_id').len()['len'].min()}",
             f"box set: {int(m['in_box_set_600plan'].sum())}"]
    lines.append(str(m.group_by("stratum").agg(
        pl.len().alias("n"), pl.col("in_box_set_600plan").sum().alias("box"),
        pl.col("labelers").str.contains(";").sum().alias("overlap")).sort("stratum")))
    for name in LABELER_NAMES:
        mine = m.filter(pl.col("labelers").str.split(";").list.contains(name))
        lines.append(f"{name}: {mine.height} frames, {int(mine['in_box_set_600plan'].sum())} box frames")
    return "\n".join(lines)


def main() -> None:
    fq = pl.read_parquet(config.BRONZE / "frame_quality.parquet")
    m = build_manifest(fq)
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    m.write_csv(MANIFEST)
    print(summarize(m))


if __name__ == "__main__":
    main()
