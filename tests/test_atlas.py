"""Atlas queue rules (issue #75): threshold edges, no NaN, survey_rank is context only."""

import json
import math

import polars as pl
import pytest

from pipeline import atlas
from pipeline.contract import CONTRACT_VERSION
from pipeline.validate_contract import validate_dir


def _health(rows):
    base = {"longest_frozen_hours": 0.0, "clock_status": "no_overlay", "clock_offset_s": None,
            "location": "loc", "latitude": 13.7, "longitude": 100.5}
    return pl.DataFrame([{**base, **r} for r in rows], infer_schema_length=None)


def _gold(tmp_path, health, night, specific=(), summ=None, ctx=None, rec=None, survey=(), cov_time=True):
    g = tmp_path / "gold"
    (g / "analysis").mkdir(parents=True)
    ids = [r["camera_id"] for r in health.to_dicts()]
    health.write_parquet(g / "camera_health.parquet")
    pl.DataFrame({"camera_id": ids, "night_visibility_score": night}).write_parquet(g / "night_visibility.parquet")
    (g / "night_visibility_summary.json").write_text(json.dumps({"eye_agreement": {"rho": 0.448}}))
    top = [{"camera_id": c, "n_specific_lost": n, "n_slots": 100, "share_of_slots": n / 100, "by_status": {}}
           for c, n in specific]
    (g / "failure_triage.json").write_text(json.dumps({"thresholds": {"20": {"top_cameras_specific": top}}}))
    summ = summ if summ is not None else pl.DataFrame({"camera_id": ids, "ai_ready_pct": [0.95] * len(ids)})
    summ.write_parquet(g / "camera_summary.parquet")
    ctx = ctx if ctx is not None else pl.DataFrame(
        {"camera_id": ids, "road_class": ["secondary"] * len(ids), "otp_dist_m": [500.0] * len(ids)})
    ctx.write_parquet(g / "camera_context.parquet")
    rec = rec if rec is not None else pl.DataFrame(
        {"district": ["A"], "covered_500": [False]})
    rec.write_parquet(g / "camera_coverage_records.parquet")
    if survey:
        pl.DataFrame({"rank": [r for r, _ in survey], "camera_id": [c for _, c in survey]}).write_parquet(
            g / "analysis" / "survey_priority.parquet")
    if cov_time:
        (g / "analysis" / "coverage_time.json").write_text(json.dumps({"outside_schedule_share": {"all": {
            "value": 0.228, "ci95": [0.179, 0.36], "n_cameras": 23, "n_records": 372}}}))
    return g


def _q(a, qid):
    return next(q for q in a["queues"] if q["id"] == qid)


def _codes(q):
    return {i["id"]: [r["code"] for r in i["reasons"]] for i in q["items"]}


def test_queue1_threshold_edges(tmp_path):
    ids = [str(i) for i in range(1, 13)]
    rows = [{"camera_id": c} for c in ids]
    rows[0]["longest_frozen_hours"] = 1.0       # frozen: >= 1 enters
    rows[1]["longest_frozen_hours"] = 0.99      # no
    rows[2].update(clock_status="ok", clock_offset_s=120.5)   # enters
    rows[3].update(clock_status="ok", clock_offset_s=120.0)   # not > 120
    rows[4].update(clock_status="ok", clock_offset_s=-300.0)  # negative offset enters
    rows[5].update(clock_status="inconsistent", clock_offset_s=900.0)  # status not ok
    night = [0.9 - 0.01 * i for i in range(12)]  # cameras 3..12 are the 10 lowest; 1 and 2 are not
    g = _gold(tmp_path, _health(rows), night, specific=[("9", 2), ("10", 1)])
    q = _q(atlas.build(g), "check_camera")
    codes = {k: [c for c in v if c != "night_visibility"] for k, v in _codes(q).items()}
    assert codes["1"] == ["frozen"] and "2" not in _codes(q)
    assert codes["3"] == ["clock_setting"] and codes["4"] == [] and codes["5"] == ["clock_setting"]
    assert codes["6"] == []
    assert codes["9"] == ["camera_specific_loss"] and codes["10"] == []  # 2% enters, 1% not
    assert "night_visibility" in _codes(q)["7"] and "night_visibility" not in _codes(q).get("1", [])
    assert sum("night_visibility" in c for c in _codes(q).values()) == 10
    txt = next(r["text"] for i in q["items"] if i["id"] == "3" for r in i["reasons"] if r["code"] == "clock_setting")
    assert "120.5 s" not in txt and "2.0 min" in txt and "file-name time" in txt
    assert atlas._fmt_offset(328.5) == "5.5 min" and atlas._fmt_offset(3900) == "1 h 5 min"
    srcs = {r["source"] for i in _q(atlas.build(g), "count_by_hand")["items"] for r in i["reasons"]
            if r["code"] == "no_otp_sensor"}
    assert srcs <= {"A4"}
    assert "file-name time" in txt and "clock setting may be wrong" in txt


def test_queue1_sort_reasons_desc_then_id(tmp_path):
    rows = [{"camera_id": c} for c in ("2", "10", "3")]
    rows[0].update(longest_frozen_hours=5.0)
    rows[1].update(longest_frozen_hours=5.0, clock_status="ok", clock_offset_s=600.0)
    rows[2].update(longest_frozen_hours=5.0)
    q = _q(atlas.build(_gold(tmp_path, _health(rows), [0.9] * 3)), "check_camera")
    assert [i["id"] for i in q["items"][:3]] == ["10", "2", "3"]  # 2 reasons first, then numeric id


def test_queue2_rules_cap_and_survey_rank_is_context(tmp_path):
    n = 30
    ids = [str(i) for i in range(1, n + 1)]
    rows = [{"camera_id": c} for c in ids]
    summ = pl.DataFrame({"camera_id": ids, "ai_ready_pct": [0.95] * n})
    ready = [0.95] * n
    ready[0] = 0.899  # camera 1 below 90%
    ready[1] = 0.90   # camera 2 exactly 90% enters
    summ = pl.DataFrame({"camera_id": ids, "ai_ready_pct": ready})
    otp = [None, 150.0, 150.1] + [900.0] * (n - 3)  # cam 1 null, cam 2 = 150 (not > 150), cam 3 enters
    road = ["secondary"] * n
    road[4] = "trunk"
    road[5] = "primary"
    ctx = pl.DataFrame({"camera_id": ids, "road_class": road, "otp_dist_m": otp})
    g = _gold(tmp_path, _health(rows), [0.5] * n, summ=summ, ctx=ctx, survey=[(1, "20"), (3, "3")])
    q = _q(atlas.build(g), "count_by_hand")
    got = [i["id"] for i in q["items"]]
    assert len(got) == 20
    assert "1" not in got and "2" not in got  # 1: usable < 90%; 2: OTP sensor at 150 m
    assert got[:2] == ["5", "6"]  # primary/trunk first (same usable share -> id order)
    for i in q["items"]:
        assert "survey_rank" not in {r["code"] for r in i["reasons"]}
    by = {i["id"]: i for i in q["items"]}
    assert by["3"]["survey_rank"] == 3 and by["3"]["survey_rank_label"] == "NOT_VALIDATED"
    assert "survey_rank" not in by["4"]
    # membership/order identical without any survey list
    g2 = _gold(tmp_path / "b", _health(rows), [0.5] * n, summ=summ, ctx=ctx)
    q2 = _q(atlas.build(g2), "count_by_hand")
    assert [i["id"] for i in q2["items"]] == got


def test_queue3_districts_and_stats(tmp_path):
    ds = ["X"] * 5 + ["Y"] * 3 + ["Z"] * 2 + ["unassigned"] * 9
    cov = [False] * 3 + [True] * 2 + [False] * 3 + [False, True] + [False] * 9
    rec = pl.DataFrame({"district": ds, "covered_500": cov})
    g = _gold(tmp_path, _health([{"camera_id": "1"}]), [0.5], rec=rec)
    q = _q(atlas.build(g), "data_gap")
    assert [i["id"] for i in q["items"]] == ["X", "Y", "Z"]  # unassigned is not a district
    vals = {r["code"]: r["value"] for r in q["items"][0]["reasons"]}
    assert vals == {"uncovered_records": 3, "district_total_records": 5}
    assert q["stats"]["outside_schedule_share"]["value"] == 0.228
    for it in q["items"]:
        blob = json.dumps(it).lower()
        assert not any(w in blob for w in ("risk", "danger", "hotspot")) or "not a risk" in blob


def test_no_nan_and_valid_contract(tmp_path):
    rows = [{"camera_id": "1", "clock_status": "ok", "clock_offset_s": float("nan"),
             "longest_frozen_hours": float("nan"), "latitude": float("nan")}]
    g = _gold(tmp_path, _health(rows), [0.5])
    a = atlas.build(g)
    s = json.dumps(a, allow_nan=False)  # raises on NaN
    assert not any(isinstance(v, float) and math.isnan(v) for v in json.loads(s).values() if isinstance(v, float))
    assert a["status"] == "exploratory" and a["caveats"]
    out = tmp_path / "out"
    out.mkdir()
    (out / "atlas.json").write_text(s)
    errs = [e for e in validate_dir(out, expect_mock=False) if "atlas" in e]
    assert errs == []


def test_validator_rejects_bad_atlas(tmp_path):
    bad = {"contract_version": CONTRACT_VERSION, "generated_at": "x", "status": "exploratory", "caveats": [],
           "queues": [{"id": "q", "title": "t", "user": "u", "summary": "s", "items": [
               {"kind": "camera", "id": "1", "reasons": []},
               {"kind": "camera", "id": "2", "survey_rank": 3,
                "reasons": [{"code": "c", "text": "t", "source": "A3b", "value": 1}]}]}]}
    (tmp_path / "atlas.json").write_text(json.dumps(bad))
    errs = [e for e in validate_dir(tmp_path, expect_mock=False) if "atlas" in e]
    assert any("no reasons" in e for e in errs) and any("NOT_VALIDATED" in e for e in errs)


@pytest.mark.parametrize("v", [float("inf"), float("nan")])
def test_clean(v):
    assert atlas._clean({"a": [v]}) == {"a": [None]}


def test_missing_coverage_time_gives_explicit_nulls(tmp_path):
    g = _gold(tmp_path, _health([{"camera_id": "1"}]), [0.5], cov_time=False)
    q = _q(atlas.build(g), "data_gap")
    o = q["stats"]["outside_schedule_share"]
    assert o["value"] is None and o["ci95"] is None and o["n_cameras"] is None and o["n_records"] is None
    assert o["text"] == "Not available: A17 output missing."
    (g / "analysis" / "coverage_time.json").write_text(json.dumps({"outside_schedule_share": {}}))
    assert _q(atlas.build(g), "data_gap")["stats"]["outside_schedule_share"]["value"] is None
    out = tmp_path / "out"
    out.mkdir()
    (out / "atlas.json").write_text(json.dumps(atlas.build(g)))
    assert [e for e in validate_dir(out, expect_mock=False) if "atlas" in e] == []


def test_stats_text_says_planned_schedule(tmp_path):
    g = _gold(tmp_path, _health([{"camera_id": "1"}]), [0.5])
    t = _q(atlas.build(g), "data_gap")["stats"]["outside_schedule_share"]["text"]
    assert t == ("22.8% of crash records near study cameras (CI 17.9%-36.0%, 23 cameras) fall outside "
                 "the planned 06:00-20:59 snapshot schedule.")


def test_night_reason_without_summary_has_no_hardcoded_rho(tmp_path):
    g = _gold(tmp_path, _health([{"camera_id": "1"}]), [0.5])
    (g / "night_visibility_summary.json").unlink()
    r = next(r for i in _q(atlas.build(g), "check_camera")["items"] for r in i["reasons"]
             if r["code"] == "night_visibility")
    assert "validation value unavailable" in r["text"] and "0.45" not in r["text"]
    assert "weak validation" in r["text"]
    g2 = _gold(tmp_path / "b", _health([{"camera_id": "1"}]), [0.5])
    r2 = next(r for i in _q(atlas.build(g2), "check_camera")["items"] for r in i["reasons"]
              if r["code"] == "night_visibility")
    assert "Spearman 0.45" in r2["text"]
