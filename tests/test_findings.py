"""findings.json (contract 0.3.0): built only from existing outputs; missing sections are pending."""

import json

import polars as pl

from pipeline import findings, validate_contract


def test_empty_sources_are_pending_not_invented(tmp_path, monkeypatch):
    monkeypatch.setattr(findings, "rq1_by_band", lambda gold=None: [])
    monkeypatch.setattr(findings, "EVAL_DIR", tmp_path / "eval_set")
    f = findings.build(tmp_path / "data", tmp_path / "gold")
    assert f["rq0"] is None and f["rq1_verdict"] is None and f["camera_health"] is None
    assert f["coverage"] is None and f["fix_attempts"] == [] and f["rq1_by_band"] == []
    assert set(f["pending"]) == {"rq0", "rq1_by_band", "rq1_verdict", "fix_attempts", "camera_health",
                                 "coverage", "where_ai_misses", "rain_usable", "human_agreement",
                                 "error_taxonomy", "clock_check"}


def test_rq0_and_health_and_fix_attempts_from_files(tmp_path, monkeypatch):
    monkeypatch.setattr(findings, "rq1_by_band", lambda gold=None: [])
    root, gold = tmp_path / "data", tmp_path / "gold"
    (root / "bronze").mkdir(parents=True)
    pl.DataFrame({"camera_id": ["1", "1", "2", "2"], "status": ["ok", "frozen", "ok", "ok"]}).write_parquet(
        root / "bronze" / "frame_quality.parquet")
    (gold / "eval").mkdir(parents=True)
    pl.DataFrame({"camera_id": [1], "score": [0.5], "reasons": [["frozen 6 h"]]}).write_parquet(
        gold / "camera_health.parquet")
    cal = {"configs": {"m": {"status": "ok", "test_day_pass": {"motorcycle": False},
                             "valid_classes_test_day": ["car"],
                             "test_day": {"classes": {"motorcycle": {"share_bias_pp": -1.5, "mae_pct": 70.0}}}}}}
    (gold / "eval" / "calibration.json").write_text(json.dumps(cal))
    f = findings.build(root, gold)
    assert f["rq0"] == {"usable_pct": 75.0, "n_slots": 4, "n_usable": 3, "worst_camera": "1",
                        "worst_usable_pct": 50.0}
    assert f["camera_health"] == [{"camera_id": "1", "score": 0.5, "reasons": ["frozen 6 h"]}]
    fa = f["fix_attempts"][0]
    assert fa["id"] == "calibration:m" and fa["passes_moto"] is False and fa["moto_mae_pct"] == 70.0
    assert "rq0" not in f["pending"] and "coverage" in f["pending"]


def test_validator_checks_findings_when_present(tmp_path):
    from tests.test_aggregate import _write_set

    _write_set(tmp_path)
    good = {"rq0": None, "rq1_by_band": [], "rq1_verdict": None, "fix_attempts": [],
            "camera_health": None, "coverage": None, "where_ai_misses": None, "rain_usable": None,
            "pending": ["rq0", "rq1_verdict", "camera_health", "coverage", "where_ai_misses", "rain_usable"]}
    (tmp_path / "findings.json").write_text(json.dumps(good))
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []
    bad = {**good, "pending": [], "rq1_by_band": [{"band": "day"}]}
    (tmp_path / "findings.json").write_text(json.dumps(bad))
    msgs = "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))
    assert "null but not listed in pending" in msgs and "findings.rq1_by_band[0]" in msgs


def test_validator_coverage_points(tmp_path):
    from tests.test_aggregate import _write_set

    _write_set(tmp_path)
    rec = {"lat": 13.7, "lon": 100.5, "moto_involved": True, "dist_m": 300.0, "covered_500": True,
           "district": "x", "source_year": 2025}
    good = {"cover_m": 500, "claim": "counts, not risk", "records": [rec],
            "cameras": [{"lat": 13.7, "lon": 100.5, "source": "study"}]}
    (tmp_path / "coverage_points.json").write_text(json.dumps(good))
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []
    bad = {**good, "records": [{**rec, "dist_m": 900.0}], "cameras": [{"lat": 1, "lon": 2, "source": "x"}]}
    (tmp_path / "coverage_points.json").write_text(json.dumps(bad))
    msgs = "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))
    assert "disagrees with dist_m" in msgs and "bad source" in msgs
