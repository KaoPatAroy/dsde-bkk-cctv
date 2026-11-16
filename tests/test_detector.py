"""Active detector selection (pipeline.detector) and the export's evaluated/provisional state."""

import json
from datetime import datetime

import polars as pl
import pytest

from pipeline import detector as D
from pipeline import export
from pipeline.detect import SCHEMA


def _det(path="1/a.jpg", x1=-5.0, x2=400.0, model="m"):
    return pl.DataFrame([{
        "camera_id": "1", "ts": datetime(2026, 8, 25, 7), "path": path, "class_name": "car",
        "class_id": 2, "conf": 0.5, "x1": x1, "y1": 10.0, "x2": x2, "y2": 50.0, "model": model,
        "imgsz": 640,
    }], schema=SCHEMA)


def _frames():
    return pl.DataFrame({"camera_id": ["1"], "ts": [datetime(2026, 8, 25, 7)], "path": ["1/a.jpg"],
                         "decode_failed": [False]})


def _candidate(root, name="rtdetr-l-640"):
    d = root / "silver" / "candidates_full" / name
    d.mkdir(parents=True)
    _det(model=name).write_parquet(d / "detections.parquet")
    _frames().write_parquet(d / "frames.parquet")


def _model_eval(root, **over):
    me = {"n_frames_labelled": 600, "config": "rtdetr-l-640", "conf_threshold": 0.3,
          "selected": True, "valid_classes": ["car", "motorcycle"], "synthetic": False,
          "decision": "valid for car, motorcycle"}
    me.update(over)
    p = root / "gold" / "eval" / "model_eval.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(me))
    return p


def test_source_paths_baseline_and_candidate(tmp_path):
    assert D.source_paths(D.BASELINE, tmp_path) == (
        tmp_path / "silver" / "detections.parquet", tmp_path / "silver" / "detections_frames.parquet")
    assert D.source_paths("x", tmp_path)[0] == tmp_path / "silver" / "candidates_full" / "x" / "detections.parquet"


def test_fallback_is_baseline_at_default_conf(tmp_path):
    det, fr, conf = D.active_paths(tmp_path)
    assert det.name == "detections.parquet" and fr.name == "detections_frames.parquet"
    assert conf == D.DEFAULT_COUNT_CONF and D.current(tmp_path) is None


def test_activate_manual_clips_boxes_and_records_selection(tmp_path):
    _candidate(tmp_path)
    info = D.activate(D.resolve("rtdetr-l-640", 0.4, tmp_path), tmp_path)
    det, fr, conf = D.active_paths(tmp_path)
    d = pl.read_parquet(det)
    assert conf == 0.4 and info["source"] == "manual" and not info["evaluated"]
    assert d["x1"][0] == 0.0 and d["x2"][0] == 352.0  # clipped to the default 352x288 frame
    assert pl.read_parquet(fr).height == 1
    assert D.current(tmp_path)["detector"] == "rtdetr-l-640"


def test_activate_missing_source_explains_how_to_build_it(tmp_path):
    with pytest.raises(FileNotFoundError, match="detect_candidates --config nope --full"):
        D.activate(D.resolve("nope", None, tmp_path), tmp_path)


def test_auto_uses_evaluated_winner_and_refuses_synthetic(tmp_path):
    _model_eval(tmp_path)
    sel = D.resolve("auto", None, tmp_path)
    assert (sel.detector, sel.count_conf, sel.evaluated) == ("rtdetr-l-640", 0.3, True)
    assert sel.valid_classes == ("car", "motorcycle")
    with pytest.raises(ValueError, match="conflicts"):
        D.resolve("auto", 0.5, tmp_path)
    _model_eval(tmp_path, synthetic=True)
    with pytest.raises(ValueError, match="synthetic"):
        D.resolve("auto", None, tmp_path)
    (tmp_path / "gold" / "eval" / "model_eval.json").unlink()
    with pytest.raises(FileNotFoundError, match="eval_detector"):
        D.resolve("auto", None, tmp_path)


def test_export_state_pending_without_real_evaluation(tmp_path):
    ev = export.evaluation_state(tmp_path, tmp_path / "missing.json")
    assert ev["pending"] and ev["provisional"] and ev["detector"]["name"] == D.BASELINE
    assert ev["model_eval"]["n_frames_labelled"] is None
    ev = export.evaluation_state(tmp_path, _model_eval(tmp_path, synthetic=True))
    assert ev["pending"] and ev["provisional"]


def test_export_state_evaluated_winner_active_is_not_provisional(tmp_path):
    p = _model_eval(tmp_path)
    _candidate(tmp_path)
    D.activate(D.resolve("auto", None, tmp_path), tmp_path)
    ev = export.evaluation_state(tmp_path, p)
    assert not ev["pending"] and not ev["provisional"] and ev["provisional_reason"] is None
    assert ev["count_conf_threshold"] == 0.3 and ev["model_eval"]["config"] == "rtdetr-l-640"


def test_export_state_stays_provisional_on_mismatch_or_failed_motorcycle(tmp_path):
    p = _model_eval(tmp_path)
    ev = export.evaluation_state(tmp_path, p)  # baseline still active
    assert ev["provisional"] and "--detector auto" in ev["provisional_reason"] and not ev["pending"]
    p = _model_eval(tmp_path, valid_classes=["car"], decision="valid only for car")
    _candidate(tmp_path)
    D.activate(D.resolve("auto", None, tmp_path), tmp_path)
    ev = export.evaluation_state(tmp_path, p)
    assert ev["provisional"] and "motorcycle shares are not validated" in ev["provisional_reason"]


def test_export_state_when_no_detector_meets_the_rule(tmp_path):
    p = _model_eval(tmp_path, selected=False, valid_classes=[],
                    decision="no detector meets the pre-registered rule")
    ev = export.evaluation_state(tmp_path, p)
    assert not ev["pending"] and ev["provisional"]
    assert "no detector meets" in ev["provisional_reason"] and "--detector auto" not in ev["provisional_reason"]
