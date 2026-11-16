"""Tests for analysis.eval_detector (synthetic data only)."""

from __future__ import annotations

import json
from datetime import datetime

import numpy as np
import polars as pl
import pytest

from analysis import eval_detector as E
from labeling.common import CLASSES

# ---- IoU / matching ---------------------------------------------------------------------------

def test_iou_hand_computed():
    assert E.iou_xyxy((0, 0, 10, 10), (0, 0, 10, 10)) == 1.0
    assert E.iou_xyxy((0, 0, 10, 10), (20, 20, 30, 30)) == 0.0
    # overlap 5x10=50, union 100+100-50=150
    assert E.iou_xyxy((0, 0, 10, 10), (5, 0, 15, 10)) == pytest.approx(1 / 3)


def test_greedy_match_highest_conf_first_and_one_to_one():
    gt = [(0, 0, 10, 10)]
    dets = [(0, 0, 10, 10, 0.4), (0, 0, 10, 10, 0.9)]  # duplicates: only one can match
    assert E.match_greedy(gt, dets) == (1, 1, 0)
    # IoU 1/3 < 0.5 -> miss
    assert E.match_greedy(gt, [(5, 0, 15, 10, 0.9)]) == (0, 1, 1)
    # two gts, two dets, each matches its own
    assert E.match_greedy([(0, 0, 10, 10), (50, 50, 60, 60)],
                          [(1, 1, 10, 10, 0.5), (50, 50, 60, 61, 0.6)]) == (2, 0, 0)


def test_prf():
    m = E.prf(6, 2, 4)
    assert m["precision"] == 0.75 and m["recall"] == 0.6
    assert m["f1"] == pytest.approx(2 * 0.75 * 0.6 / 1.35)
    assert E.prf(0, 0, 0)["f1"] is None
    assert E.prf(0, 3, 2)["f1"] == 0.0


# ---- pass/fail rule ---------------------------------------------------------------------------

def test_decide_boundaries_inclusive_and_missing_fails():
    assert E.decide(5.0, 30.0)
    assert E.decide(-5.0, 0.0)
    assert not E.decide(5.01, 10.0)
    assert not E.decide(1.0, 30.01)
    assert not E.decide(None, 10.0)
    assert not E.decide(1.0, None)


def _cm(H, Y):
    H, Y = np.array(H, float), np.array(Y, float)
    avail = np.ones_like(H, bool)
    return E.count_metrics(H, Y, avail, np.ones(len(H), bool))


def test_count_metrics_hand_computed():
    # classes: car, moto, bus, truck, person, bicycle ; two frames
    H = [[6, 3, 1, 0, 0, 0], [4, 1, 1, 0, 0, 0]]
    Y = [[6, 1, 1, 0, 0, 0], [5, 0, 1, 0, 0, 0]]
    cm = _cm(H, Y)
    car, moto = cm["classes"]["car"], cm["classes"]["motorcycle"]
    assert car["mean_human"] == 5.0 and car["mae"] == 0.5 and car["mae_pct"] == pytest.approx(10.0)
    assert moto["mae"] == 1.5 and moto["mae_pct"] == pytest.approx(75.0)
    assert moto["bias"] == -1.5
    # human totals 10/4/2/0 -> moto share 4/16=25%; yolo totals 11/1/2/0 -> 1/14 = 7.142857%
    assert moto["share_human_pct"] == pytest.approx(25.0)
    assert moto["share_bias_pp"] == pytest.approx(100 / 14 - 25)
    assert E.decisions(cm) == {"car": False, "motorcycle": False, "bus": True, "truck": False}
    # car: share human 62.5, yolo 78.57 -> bias 16 pp -> fail even though MAE% = 10
    assert car["share_bias_pp"] == pytest.approx(100 * 11 / 14 - 62.5)


def test_vehicle_share_uses_only_frames_with_all_vehicle_refs():
    H = np.array([[2, 2, 0, 0, 0, 0], [9, 0, 0, 0, 0, 0]], float)
    Y = H.copy()
    avail = np.ones_like(H, bool)
    avail[1, 1] = False  # frame 1 has no motorcycle reference (AI class not accepted)
    cm = E.count_metrics(H, Y, avail, np.ones(2, bool))
    assert cm["classes"]["car"]["n_share_frames"] == 1
    assert cm["classes"]["car"]["share_human_pct"] == pytest.approx(50.0)
    assert cm["classes"]["car"]["n"] == 2  # car MAE still uses both


# ---- reference building -----------------------------------------------------------------------

def _label(counts=None, done=True, unusable=False, boxes=None, prefilled=False):
    base = {c: 0 for c in CLASSES}
    base.update(counts or {})
    return {"done": done, "unusable": unusable, "counts": base, "boxes": boxes, "prefilled": prefilled}


def _write(root, sub, fid, obj):
    p = root / sub / f"{fid}.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj), encoding="utf-8")


def _manifest(fids):
    out = []
    for i, f in enumerate(fids):
        out.append({"frame_id": f, "camera_id": str(100 + i), "ts": "2026-08-25 12:00:00",
                    "stratum": "day", "in_box_set_600plan": False, "labelers": []})
    return out


def test_reference_shared_mean_ai_gating_and_unusable(tmp_path):
    fids = ["a_shared", "b_single", "c_unusable", "d_ai", "e_ai_unusable", "f_ai_missing",
            "g_incomplete"]
    man = _manifest(fids)
    asg = [{"frame_id": "a_shared", "labeler": "kao"}, {"frame_id": "a_shared", "labeler": "boomudm"},
           {"frame_id": "b_single", "labeler": "kao"},
           {"frame_id": "c_unusable", "labeler": "kao"}, {"frame_id": "c_unusable", "labeler": "boomudm"},
           {"frame_id": "g_incomplete", "labeler": "kao"}]
    _write(tmp_path, "kao", "a_shared", _label({"car": 4, "motorcycle": 1}))
    _write(tmp_path, "boomudm", "a_shared", _label({"car": 6, "motorcycle": 2}))
    _write(tmp_path, "kao", "b_single", _label({"car": 3}))
    _write(tmp_path, "kao", "c_unusable", _label({"car": 3}))
    _write(tmp_path, "boomudm", "c_unusable", _label({"car": 3}, unusable=True))
    _write(tmp_path, "kao", "g_incomplete", _label({"car": 3}, done=False))
    _write(tmp_path, "ai_codex", "d_ai", {"counts": {c: 2 for c in CLASSES}, "unusable": False})
    _write(tmp_path, "ai_codex", "e_ai_unusable", {"counts": {c: 2 for c in CLASSES}, "unusable": True})

    frames, excl = E.build_reference(man, asg, tmp_path, accepted=["car", "motorcycle"])
    by = {f["frame_id"]: f for f in frames}
    assert set(by) == {"a_shared", "b_single", "d_ai"}
    assert by["a_shared"]["counts"]["car"] == 5.0 and by["a_shared"]["counts"]["motorcycle"] == 1.5
    assert by["a_shared"]["source"] == "human" and by["d_ai"]["source"] == "ai"
    assert excl["human_unusable"] == 1 and excl["human_incomplete"] == 1
    assert excl["ai_unusable"] == 1 and excl["ai_missing"] == 1
    # availability: AI frame only has the accepted classes
    av = E.availability(frames, ["car", "motorcycle"])
    i = [f["frame_id"] for f in frames].index("d_ai")
    assert av[i].tolist() == [True, True, False, False, False, False]
    assert all(av[k].all() for k, f in enumerate(frames) if f["source"] == "human")


def test_reference_without_accepted_classes_is_human_only(tmp_path):
    man = _manifest(["h", "x"])
    asg = [{"frame_id": "h", "labeler": "kao"}]
    _write(tmp_path, "kao", "h", _label({"car": 1}))
    _write(tmp_path, "ai_codex", "x", {"counts": {c: 1 for c in CLASSES}, "unusable": False})
    frames, excl = E.build_reference(man, asg, tmp_path, accepted=[])
    assert [f["frame_id"] for f in frames] == ["h"]
    assert excl["ai_not_accepted"] == 1


def test_accepted_ai_classes_requires_evaluated_decision(tmp_path):
    p = tmp_path / "v.json"
    assert E.accepted_ai_classes(p) == []
    p.write_text(json.dumps({"decision": "incomplete", "accepted_classes": ["car"]}))
    assert E.accepted_ai_classes(p) == []
    p.write_text(json.dumps({"decision": "evaluated", "accepted_classes": ["car", "bogus"]}))
    assert E.accepted_ai_classes(p) == ["car"]


def test_box_frame_prefers_blind_labeler(tmp_path):
    bx = [{"cls": "car", "x": 0, "y": 0, "w": 5, "h": 5}]
    man = _manifest(["f"])
    asg = [{"frame_id": "f", "labeler": "kao"}, {"frame_id": "f", "labeler": "boomudm"}]
    _write(tmp_path, "kao", "f", _label({"car": 1}, boxes=bx, prefilled=True))
    _write(tmp_path, "boomudm", "f", _label({"car": 1}, boxes=bx, prefilled=False))
    (f,), _ = E.build_reference(man, asg, tmp_path, accepted=[])
    assert sorted((b["labeler"], b["blind"]) for b in f["box_sets"]) == [
        ("boomudm", True), ("kao", False)]


# ---- rain join --------------------------------------------------------------------------------

def test_join_rain_threshold_and_unknown():
    frames = [{"camera_id": "1", "date": "2026-08-25", "hour": 12},
              {"camera_id": "1", "date": "2026-08-25", "hour": 13},
              {"camera_id": "2", "date": "2026-08-25", "hour": 12},
              {"camera_id": "9", "date": "2026-08-25", "hour": 12}]
    rain = pl.DataFrame({"camera_id": ["1", "1", "2"], "date": ["2026-08-25"] * 3,
                         "hour": [12, 13, 12], "rain_mm": [0.5, 0.49, None]})
    E.join_rain(frames, rain)
    assert [f["rain"] for f in frames] == [True, False, None, None]


# ---- split + threshold never touch test labels --------------------------------------------------

def _frames(n_cam=20, per=4):
    out = []
    for c in range(n_cam):
        for k in range(per):
            out.append({"frame_id": f"{c}_{k}", "camera_id": str(c), "stratum": ["day", "night"][k % 2]})
    return out


def test_split_deterministic_balanced_and_label_free():
    fr = _frames()
    a, b = E.split_halves(fr), E.split_halves(fr)
    assert (a == b).all() and a.sum() == len(fr) // 2
    for s in ("day", "night"):  # stratified: each stratum split evenly
        m = np.array([f["stratum"] == s for f in fr])
        assert a[m].sum() == m.sum() // 2


def _cand(rows_by_frame: dict[str, list[tuple[str, float]]]) -> E.Candidates:
    rows = []
    ts = datetime(2026, 8, 25, 12, 0, 0)
    for fid, dets in rows_by_frame.items():
        cam = fid.split("_")[0]
        for cls, conf in dets:
            rows.append({"camera_id": cam, "ts": ts, "class_name": cls, "conf": conf,
                         "x1": 0.0, "y1": 0.0, "x2": 10.0, "y2": 10.0, "fid": fid})
    det = pl.DataFrame(rows, schema_overrides={"ts": pl.Datetime("us")}).drop("fid")
    fr = pl.DataFrame({"camera_id": list({f.split("_")[0] for f in rows_by_frame}),
                       "ts": [ts] * len({f.split("_")[0] for f in rows_by_frame}),
                       "decode_failed": [False] * len({f.split("_")[0] for f in rows_by_frame})},
                      schema_overrides={"ts": pl.Datetime("us")})
    c = E.Candidates(det, fr, "t")
    # Candidates keys frames by camera_id + ts; rebuild by_frame under our own ids for the test.
    c.by_frame = {}
    for fid, dets in rows_by_frame.items():
        cls = np.array([CLASSES.index(d[0]) for d in dets], int)
        c.by_frame[fid] = (np.array([d[1] for d in dets], float), cls,
                           np.tile([0.0, 0.0, 10.0, 10.0], (len(dets), 1)))
    return c


def test_choose_threshold_ignores_everything_but_tune_inputs():
    # 10 frames, 4 true cars each; detector emits 4 confident cars + 4 low-conf FPs per frame.
    ids = [f"{i}_0" for i in range(10)]
    cand = _cand({i: [("car", 0.9)] * 4 + [("car", 0.2)] * 4 for i in ids})
    H = np.tile([4, 0, 0, 0, 0, 0], (10, 1)).astype(float)
    avail = np.ones_like(H, bool)
    thr, _ = E.choose_threshold(cand, ids, H, avail)
    assert thr == 0.25  # first grid value above the 0.2 false positives
    # The function signature only sees tune frames: changing labels elsewhere cannot matter, and the
    # same tune inputs always give the same answer.
    assert E.choose_threshold(cand, ids, H, avail)[0] == thr


def test_evaluate_config_threshold_independent_of_test_labels():
    fr = []
    ids_dets = {}
    for c in range(30):
        for k in range(2):
            fid = f"{c}_{k}"
            fr.append({"frame_id": fid, "camera_id": str(c), "stratum": "day", "band": "day",
                       "rain": None, "box_sets": [], "source": "human",
                       "counts": {cl: 0.0 for cl in CLASSES} | {"car": 4.0, "motorcycle": 2.0}})
            ids_dets[fid] = [("car", 0.9)] * 4 + [("car", 0.2)] * 3 + [("motorcycle", 0.4)] * 2
    cand = _cand(ids_dets)
    cand.ok_ids = set(ids_dets)
    test = E.split_halves(fr)
    avail = E.availability(fr, [])
    H = E.counts_matrix(fr)
    r1 = E.evaluate_config(cand, fr, avail, H, test, n_boot=20)
    H2 = H.copy()
    H2[test] = 99.0  # destroy every TEST label
    r2 = E.evaluate_config(cand, fr, avail, H2, test, n_boot=20)
    assert r1["conf_threshold"] == r2["conf_threshold"]
    assert r1["tune_objective"] == r2["tune_objective"]
    assert r1["test"] != r2["test"]


# ---- ranking ----------------------------------------------------------------------------------

def _res(passes, bias, test_passes=None):
    p = dict(zip(E.VEHICLES, passes, strict=True))
    tp = dict(zip(E.VEHICLES, test_passes or passes, strict=True))
    sel = {"score": sum(E.WEIGHTS[c] for c, v in p.items() if v), "n_pass": sum(passes),
           "motorcycle_pass": p["motorcycle"], "pass": p, "motorcycle_abs_share_bias_pp": bias}
    dec = {"score": sum(E.WEIGHTS[c] for c, v in tp.items() if v), "n_pass": sum(tp.values()),
           "motorcycle_pass": tp["motorcycle"], "pass": tp, "motorcycle_abs_share_bias_pp": 1.0,
           "valid_classes": [c for c, v in tp.items() if v]}
    return {"status": "ok", "conf_threshold": 0.3, "selection": sel, "decision": dec}


def test_rank_motorcycle_weighted_then_bias_tiebreak():
    res = {"many": _res([True, False, True, True], 9.0),   # 3 classes, no moto -> score 3
           "moto": _res([False, True, False, False], 4.0),  # 1 class (moto) -> score 2
           "moto2": _res([True, True, False, False], 1.0),  # score 3
           "moto3": _res([True, True, False, False], 2.0),  # score 3, worse bias
           "gone": {"status": "missing_candidates"}}
    r = E.rank_configs(res)
    assert [x["config"] for x in r] == ["moto2", "moto3", "many", "moto", "gone"]
    assert r[-1]["status"] == "missing_candidates"  # failing/missing configs are never hidden


# ---- bias correction + end to end -------------------------------------------------------------

def test_bias_correction_ratio():
    H = np.array([[10, 6, 0, 0], [10, 4, 0, 0]], float)
    Y = np.array([[10, 2, 0, 0], [10, 2, 0, 0]], float)
    out = E.bias_correction(H, Y, np.array(["a", "b"]), n_boot=50)
    assert out["classes"]["motorcycle"]["ratio_human_over_yolo"] == pytest.approx(2.5)
    assert out["classes"]["motorcycle"]["share_corrected_pct"] == pytest.approx(100 * 10 / 30)
    assert out["classes"]["bus"]["ratio_human_over_yolo"] is None


def test_end_to_end_demo_runs_and_stamps_synthetic(tmp_path):
    from analysis.eval_synthetic import make_synthetic
    make_synthetic(tmp_path)
    full = E.run(tmp_path, tmp_path / "labels", tmp_path / "out", tmp_path / "r.md",
                 ["yolo26m-640", "yolo26m-tile2x2"], tmp_path / "ai_validation.json", n_boot=20)
    assert full["synthetic"] and full["reference"]["n_frames"] == 600
    assert full["winner"]["config"] in ("yolo26m-640", "yolo26m-tile2x2")
    me = json.loads((tmp_path / "out" / "model_eval.json").read_text())
    assert {"n_frames_labelled", "threshold_f1", "by_class", "by_lighting", "inter_annotator"} <= set(me)
    assert "SYNTHETIC" in (tmp_path / "r.md").read_text(encoding="utf-8")
    assert (tmp_path / "out" / "model_eval_full.json").exists()


def test_box_metrics_scored_per_labeler_and_averaged():
    def car(x):
        return {"cls": "car", "x": x, "y": 0, "w": 10, "h": 10}
    # YOLO finds the car at x=0 only. A drew x=0 (R=1); B drew x=0 and x=50 (R=0.5).
    frame = {"frame_id": "f", "box_sets": [
        {"labeler": "a", "boxes": [car(0)], "blind": True},
        {"labeler": "b", "boxes": [car(0), car(50)], "blind": True}]}
    cand = _cand({"f": [("car", 0.9)]})
    m = E.box_metrics([frame], cand, 0.25, blind=True)
    assert m["n_frames"] == 1 and m["n_labelers"] == 2
    assert m["per_labeler"]["a"]["car"]["recall"] == 1.0
    assert m["per_labeler"]["b"]["car"]["recall"] == 0.5
    assert m["classes"]["car"]["recall"] == pytest.approx(0.75)
    assert m["classes"]["car"]["precision"] == 1.0
    assert E.box_metrics([frame], cand, 0.25, blind=False)["n_labelers"] == 0


def test_rank_uses_tune_not_test():
    good_tune = _res([True, True, True, True], 1.0, test_passes=[False] * 4)
    good_test = _res([False] * 4, 1.0, test_passes=[True] * 4)
    r = E.rank_configs({"good_test": good_test, "good_tune": good_tune})
    assert r[0]["config"] == "good_tune"  # selected on tune even though it fails on test
    assert r[0]["test_n_pass"] == 0 and r[0]["test_note"] == "not used for selection"
    assert len(r) == 2  # nothing hidden


def test_verdict_never_implies_validity():
    none = E.verdict(_res([False] * 4, 1.0)["decision"])
    assert none[1] == [] and none[2] is False
    assert none[0].startswith("no detector meets the pre-registered rule for")
    no_moto = E.verdict(_res([True, False, True, True], 1.0)["decision"])
    assert "motorcycle fails" in no_moto[0] and no_moto[1] == ["car", "bus", "truck"]
    ok = E.verdict(_res([True, True, False, False], 1.0)["decision"])
    assert ok[2] is True and ok[1] == ["car", "motorcycle"]
    assert "no detector meets it for bus, truck" in ok[0]


def test_contract_marks_unselected_classes(tmp_path):
    from analysis.eval_synthetic import make_synthetic
    make_synthetic(tmp_path)
    full = E.run(tmp_path, tmp_path / "labels", tmp_path / "out", None, ["yolo26m-640"],
                 tmp_path / "ai_validation.json", n_boot=10)
    me = json.loads((tmp_path / "out" / "model_eval.json").read_text())
    assert isinstance(me["decision"], str) and "valid_classes" in me and "selected" in me
    for row in me["by_class"]:
        if row["class"] in E.VEHICLES:
            assert row["selected"] == (row["class"] in full["winner"]["valid_classes"])


# ---- split stability / partial labels ---------------------------------------------------------

def test_split_manifest_stable_when_other_frames_change():
    rows = [{"frame_id": f"{c}_{k}", "camera_id": str(c), "stratum": "day"}
            for c in range(10) for k in range(3)]
    full = E.split_manifest(rows)
    sub = E.split_manifest([r for r in rows if r["camera_id"] in ("1", "2")])
    assert all(sub[f] == full[f] for f in sub)  # a bucket's assignment ignores other buckets
    assert E.split_manifest(rows) == full


def test_partial_human_labels_are_used(tmp_path):
    man = _manifest(["p"])
    asg = [{"frame_id": "p", "labeler": "kao"}, {"frame_id": "p", "labeler": "boomudm"}]
    _write(tmp_path, "kao", "p", _label({"car": 4}))
    _write(tmp_path, "boomudm", "p", _label({"car": 9}, done=False))
    frames, excl = E.build_reference(man, asg, tmp_path, accepted=[])
    assert frames[0]["counts"]["car"] == 4.0 and excl["human_incomplete"] == 0


# ---- tune objective on day frames, sparse guard -----------------------------------------------

def test_tune_objective_sparse_guard_and_day_rows():
    H = np.zeros((10, 6))
    H[:, 0] = 5
    H[0, 2] = 1  # bus: mean 0.1 human count (< 0.2 floor)
    Y = H.copy()
    Y[0, 2] = 0  # one missed bus
    avail = np.ones_like(H, bool)
    base = E.tune_objective(H, H, avail)
    # bus MAE 0.1 over floored denominator 0.2 -> 50% -> 50/30 plus a share-bias term
    cm = E.count_metrics(H, Y, avail, np.ones(10, bool))
    bus_term = 100 * 0.1 / 0.2 / E.MAE_PCT_MAX
    share_terms = sum(abs(cm["classes"][c]["share_bias_pp"]) / E.SHARE_BIAS_MAX_PP for c in E.VEHICLES
                      if cm["classes"][c]["share_bias_pp"] is not None)
    assert base == 0.0
    assert E.tune_objective(H, Y, avail) == pytest.approx(bus_term + share_terms)
    rows = np.zeros(10, bool)
    rows[5:] = True  # frames without the miss: perfect
    assert E.tune_objective(H, Y, avail, rows) == 0.0


def test_choose_threshold_uses_day_frames_only():
    ids = [f"{i}_0" for i in range(6)]
    # day frames (first 3): 4 confident cars + 3 FPs at 0.2 -> best thr > 0.2.
    # night frames (last 3): human count 7, only reachable with the 0.2 FPs -> would pull thr to 0.10.
    cand = _cand({i: [("car", 0.9)] * 4 + [("car", 0.2)] * 3 for i in ids})
    H = np.array([[4, 0, 0, 0, 0, 0]] * 3 + [[7, 0, 0, 0, 0, 0]] * 3, float)
    avail = np.ones_like(H, bool)
    day = np.array([True] * 3 + [False] * 3)
    assert E.choose_threshold(cand, ids, H, avail, day_tune=day)[0] == 0.25
    assert E.choose_threshold(cand, ids, H, avail)[0] == 0.10


# ---- boxes on the TEST half only ---------------------------------------------------------------

def test_box_metrics_headline_on_test_half_only():
    fr, dets = [], {}
    for c in range(20):
        fid = f"{c}_0"
        box = [{"cls": "car", "x": 0, "y": 0, "w": 10, "h": 10}]
        fr.append({"frame_id": fid, "camera_id": str(c), "stratum": "day", "band": "day",
                   "rain": None, "source": "human",
                   "box_sets": [{"labeler": "kao", "boxes": box, "blind": True}],
                   "counts": {cl: 0.0 for cl in CLASSES} | {"car": 1.0}})
        dets[fid] = [("car", 0.9)]
    cand = _cand(dets)
    cand.ok_ids = set(dets)
    test = E.split_halves(fr)
    r = E.evaluate_config(cand, fr, E.availability(fr, []), E.counts_matrix(fr), test, n_boot=5)
    assert r["box"]["blind"]["all"]["n_frames"] == int(test.sum())
    assert r["box_full_in_sample"]["blind"]["all"]["n_frames"] == 20
    assert r["box"]["blind"]["all"]["n_frames"] < 20
