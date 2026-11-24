"""findings.json additions of contract 0.10.0: human_agreement, error_taxonomy, clock_check."""

import json

import polars as pl

from pipeline import findings, validate_contract


def _hh_classes():
    def mk(ma, mb):
        return {"n": 20, "icc2_1": 0.89, "weighted_kappa": 0.88, "mean_a": ma, "mean_b": mb, "mae": 1.25}

    return {"motorcycle": mk(4.65, 5.0), "car": mk(5.8, 7.4), "bus": mk(0.15, 0.3), "truck": mk(0.05, 0.05)}


def test_human_agreement_copies_file_and_derives_shares(tmp_path, monkeypatch):
    monkeypatch.setattr(findings, "EVAL_DIR", tmp_path)
    assert findings.human_agreement() is None  # source absent -> null, not invented
    (tmp_path / "ai_validation.json").write_text(json.dumps(
        {"human_human_shared": {"frames_compared": 20, "classes": _hh_classes()}}))
    h = findings.human_agreement()
    assert h["status"] == "final" and h["n_frames"] == 20 and h["n_labellers"] == 2
    assert h["classes"]["motorcycle"]["icc2_1"] == 0.89 and h["classes"]["car"]["mean_b"] == 7.4
    assert (h["moto_share_pct_a"], h["moto_share_pct_b"]) == (43.7, 39.2)
    (tmp_path / "ai_validation.json").write_text(json.dumps({"human_human_shared": {"frames_compared": 0}}))
    assert findings.human_agreement() is None


def test_error_taxonomy_keeps_exploratory_status(tmp_path):
    assert findings.error_taxonomy(tmp_path) is None
    (tmp_path / "analysis").mkdir()
    ov = {"missed_entirely": {"n_boxes": 76, "n_cameras": 16, "n_hit": 64, "rate_pct": 84.2, "ci95": [69.0, 93.8]},
          "found": {"n_boxes": 76, "n_cameras": 16, "n_hit": 6, "rate_pct": 7.9, "ci95": [2.7, 17.7]}}
    (tmp_path / "analysis" / "error_taxonomy.json").write_text(json.dumps(
        {"caveat": "c", "data": {"n_box_frames": 20}, "results": {"overall": ov}}))
    t = findings.error_taxonomy(tmp_path)
    assert t["status"] == "exploratory" and t["n_boxes"] == 76 and t["n_cameras"] == 16
    assert t["missed_entirely"] == {"n_hit": 64, "rate_pct": 84.2, "ci95": [69.0, 93.8]}
    assert t["found"]["rate_pct"] == 7.9 and t["found_as_other_class"] is None


def test_clock_check_counts_readable_and_off(tmp_path):
    assert findings.clock_check(tmp_path) is None
    pl.DataFrame({"camera_id": ["1", "2", "3", "4"],
                  "clock_status": ["ok", "ok", "ok", "no_overlay"],
                  "clock_offset_s": [10, -300, 121, None]}).write_parquet(tmp_path / "camera_health.parquet")
    c = findings.clock_check(tmp_path)
    assert (c["n_readable"], c["n_off"], c["n_not_readable"], c["threshold_s"]) == (3, 2, 1, 120)
    assert c["n_cameras"] == 4 and c["status"] == "final"


def test_validator_new_findings_keys_optional_and_checked(tmp_path):
    from tests.test_aggregate import _write_set

    _write_set(tmp_path)
    base = {"rq0": None, "rq1_by_band": [], "rq1_verdict": None, "fix_attempts": [], "camera_health": None,
            "coverage": None, "where_ai_misses": None, "rain_usable": None,
            "pending": ["rq0", "rq1_verdict", "camera_health", "coverage", "where_ai_misses", "rain_usable"]}

    def errors(extra):
        (tmp_path / "findings.json").write_text(json.dumps({**base, **extra}))
        return "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))

    cc = {"status": "final", "source": "s", "n_cameras": 100, "n_readable": 56, "n_off": 20,
          "n_not_readable": 44, "threshold_s": 120}
    assert errors({}) == ""  # keys absent (pre-0.10.0 file) is fine
    assert errors({"clock_check": cc}) == ""
    assert "n_off exceeds" in errors({"clock_check": {**cc, "n_off": 99}})
    assert "'clock_check' is null but not listed" in errors({"clock_check": None})
    assert errors({"clock_check": None, "pending": [*base["pending"], "clock_check"]}) == ""
    tax = {"status": "final", "source": "s", "n_boxes": 76, "n_cameras": 16, "n_box_frames": 20,
           "missed_entirely": {"n_hit": 64, "rate_pct": 84.2, "ci95": [69.0, 93.8]}}
    assert "must stay 'exploratory'" in errors({"error_taxonomy": tax})
    assert "status must be 'final'" in errors({"clock_check": {**cc, "status": "exploratory"}})
    ha = {"status": "draft", "source": "s", "n_labellers": 2, "n_frames": 20, "classes": {},
          "moto_share_pct_a": 44.0, "moto_share_pct_b": 39.0}
    assert "human_agreement: status must be 'final'" in errors({"human_agreement": ha})
