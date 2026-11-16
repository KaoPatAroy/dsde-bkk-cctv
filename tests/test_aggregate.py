# ruff: noqa: C408
"""Aggregation null semantics + contract validator on a tiny synthetic set."""

from __future__ import annotations

import json
from datetime import date, datetime

import polars as pl
import pytest

from pipeline import aggregate, config, validate_contract
from pipeline.contract import CONTRACT_VERSION


@pytest.fixture
def tiny(monkeypatch):
    monkeypatch.setattr(aggregate, "study_dates", lambda: [date(2026, 8, 25)])
    monkeypatch.setattr(config, "HOUR_START", 6)
    monkeypatch.setattr(config, "HOUR_END", 8)
    t = lambda h, m: datetime(2026, 8, 25, h, m)
    # camera A: hour 6 has 3 of 4 expected frames ok (one with zero vehicles), hour 7 none ok,
    # hour 8 has no slots at all. camera B: hour 6 ok frames have persons only (no vehicles).
    slots = pl.DataFrame(
        {
            "camera_id": ["A"] * 4 + ["A"] * 2 + ["B"] * 2,
            "ts": [t(6, 0), t(6, 10), t(6, 20), t(6, 30), t(7, 0), t(7, 10), t(6, 0), t(6, 10)],
        }
    ).with_columns(pl.col("ts").dt.date().alias("date"), pl.col("ts").dt.hour().alias("hour"))
    cols = ["n_car", "n_motorcycle", "n_bus", "n_truck", "n_person"]
    rows = [
        ("A", t(6, 0), 3, 1, 0, 0, 2),
        ("A", t(6, 10), 1, 1, 0, 0, 0),
        ("A", t(6, 20), 0, 0, 0, 0, 0),  # real zero: frame ok, nothing detected
        ("B", t(6, 0), 0, 0, 0, 0, 4),
        ("B", t(6, 10), 0, 0, 0, 0, 1),
    ]
    counts = pl.DataFrame(rows, schema=["camera_id", "ts", *cols], orient="row")
    rain = pl.DataFrame(
        {
            "camera_id": ["A", "A", "A", "B", "B", "B"],
            "date": ["2026-08-25"] * 6,
            "hour": [6, 7, 8] * 2,
            "rain_mm": [0.0, 1.2, None, 0.0, 0.0, 0.0],
            "is_rain": [False, True, None, False, False, False],
        }
    )
    return counts, slots, rain


def row(df, cam, hour):
    return df.filter((pl.col("camera_id") == cam) & (pl.col("hour") == hour)).to_dicts()[0]


def test_expected_vs_ok_and_ratio_of_sums(tiny):
    counts, slots, rain = tiny
    h = aggregate.hourly_mix(counts, slots, rain, ["A", "B"])
    assert h.height == 2 * 3  # complete camera x hour grid even with no data
    a6 = row(h, "A", 6)
    assert (a6["n_frames_expected"], a6["n_frames_ok"]) == (4, 3)
    assert a6["mean_car"] == pytest.approx(4 / 3)  # per ok frame, zero frame included
    assert a6["share_motorcycle"] == pytest.approx(2 / 6)  # ratio of sums: 2 moto of 6 vehicles
    assert a6["share_car"] == pytest.approx(4 / 6)
    assert a6["is_rain"] is False


def test_missing_is_null_not_zero(tiny):
    counts, slots, rain = tiny
    h = aggregate.hourly_mix(counts, slots, rain, ["A", "B"])
    a7 = row(h, "A", 7)  # slots exist but no ok frame
    assert (a7["n_frames_expected"], a7["n_frames_ok"]) == (2, 0)
    for k in ("mean_car", "mean_person", "share_car", "share_motorcycle"):
        assert a7[k] is None
    assert a7["is_rain"] is True
    a8 = row(h, "A", 8)  # no slots at all
    assert (a8["n_frames_expected"], a8["n_frames_ok"]) == (0, 0)
    assert a8["share_car"] is None and a8["rain_mm"] is None


def test_no_vehicles_gives_null_share_but_real_zero_mean(tiny):
    counts, slots, rain = tiny
    h = aggregate.hourly_mix(counts, slots, rain, ["A", "B"])
    b6 = row(h, "B", 6)
    assert b6["n_frames_ok"] == 2
    assert b6["mean_car"] == 0 and b6["mean_person"] == pytest.approx(2.5)
    assert b6["share_car"] is None and b6["share_motorcycle"] is None


def test_summary_pooled_vs_hourly_mean(tiny):
    counts, slots, rain = tiny
    h = aggregate.hourly_mix(counts, slots, rain, ["A", "B"])
    cq = pl.DataFrame(
        {
            "camera_id": ["A", "B"], "n_expected": [6, 2], "n_frames_total": [5, 2],
            "n_frames_ok": [3, 2], "ai_ready_pct": [0.5, 1.0], "main_fail_reason": ["blank", None],
        },
        schema_overrides={"n_expected": pl.UInt32, "n_frames_total": pl.UInt32, "n_frames_ok": pl.UInt32},
    )
    s = aggregate.camera_summary(h, cq)
    a = s.filter(pl.col("camera_id") == "A").to_dicts()[0]
    assert a["share_motorcycle"] == pytest.approx(2 / 6)
    assert a["share_motorcycle_hourlymean"] == pytest.approx(2 / 6)  # only hour 6 is non-null
    assert a["person_mean"] == pytest.approx(2 / 3)
    assert a["share_motorcycle_day"] is None  # hours 7-17 only: no ok frames, so null (not 0)
    b = s.filter(pl.col("camera_id") == "B").to_dicts()[0]
    assert b["share_car"] is None and b["share_car_hourlymean"] is None


# ---- contract validator -----------------------------------------------------------------------

def _cam(cid="1", **kw):
    r = dict(
        camera_id=cid, name_th="ก", name_en="a", detail_th="ข", detail_en="b", lat=13.7, lon=100.5,
        road_class=None, land_use=None, district=None, n_frames_total=10, n_frames_ok=8,
        ai_ready_pct=0.8, main_fail_reason=None, street_type=None, share_car=0.5,
        share_motorcycle=0.3, share_bus=0.1, share_truck=0.1, person_mean=None,
        nearest_rain_station=None, rain_station_dist_m=None, crashes_500m=None, thumb=None,
    )
    r.update(kw)
    return r


def _hourly_rows(n_cams=100):
    rows = []
    for c in range(n_cams):
        for day in range(25, 32):
            for hr in range(6, 22):
                rows.append(dict(
                    camera_id=str(c), date=f"2026-08-{day}", hour=hr, n_frames_expected=1,
                    n_frames_ok=0, mean_car=None, mean_motorcycle=None, mean_bus=None,
                    mean_truck=None, mean_person=None, share_car=None, share_motorcycle=None,
                    share_bus=None, share_truck=None, rain_mm=None, is_rain=None))
    return rows


def _write_set(d, cams=None, hourly=None, fq=None, meta_over=None, model_eval=None):
    cams = cams if cams is not None else [_cam(str(i)) for i in range(100)]
    meta = dict(contract_version=CONTRACT_VERSION, generated_at="x", is_mock=False, date_start="2026-08-25",
                date_end="2026-08-31", classes=["car", "motorcycle", "bus", "truck", "person"],
                provisional=True, provisional_reason="test")
    meta.update(meta_over or {})
    hourly = hourly if hourly is not None else _hourly_rows()
    n_slots = sum(r["n_frames_expected"] for r in hourly)
    fq = fq if fq is not None else [
        dict(camera_id="1", ts="2026-08-25T06:00:00", status="ok") for _ in range(n_slots)]
    files = {
        "meta.json": meta, "cameras.json": cams, "camera_hourly_mix.json": hourly,
        "frame_quality.json": fq,
        "model_eval.json": model_eval or dict(
            n_frames_labelled=None, threshold_f1=None, by_class=[], by_lighting=[],
            inter_annotator=dict(n_overlap=None, count_agreement=None)),
        "street_types.json": [], "rain_effect.json": [], "survey_priority.json": [],
    }
    for k, v in files.items():
        (d / k).write_text(json.dumps(v), encoding="utf-8")


def test_validator_accepts_valid_set(tmp_path):
    _write_set(tmp_path)
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []


def _mut_zero_as_missing(h, f):
    h[0].update(mean_car=0)  # n_frames_ok=0 with a numeric mean
    return h, f


def _mut_drop_hourly_row(h, f):
    return h[:-1], f


def _mut_drop_quality_row(h, f):
    return h, f[:-1]


def _mut_hourly_date(h, f):
    h[0]["date"] = "2026-09-01"
    return h, f


def _mut_quality_date(h, f):
    f[0]["ts"] = "2026-08-24T06:00:00"
    return h, f


def _mut_bad_status(h, f):
    f[0]["status"] = "weird"
    return h, f


def _mut_hour(h, f):
    h[0]["hour"] = 22
    return h, f


@pytest.mark.parametrize("mutate,needle", [
    (_mut_zero_as_missing, "n_frames_ok=0 but"),
    (_mut_drop_hourly_row, "rows, expected 11200"),
    (_mut_drop_quality_row, "!= 11200 slots"),
    (_mut_hourly_date, "dates outside"),
    (_mut_quality_date, "ts outside"),
    (_mut_bad_status, "bad status"),
    (_mut_hour, "not in 6-21"),
])
def test_validator_row_mutations_fail(tmp_path, mutate, needle):
    h = _hourly_rows()
    f = [dict(camera_id="1", ts="2026-08-25T06:00:00", status="ok") for _ in range(len(h))]
    h, f = mutate(h, f)
    _write_set(tmp_path, hourly=h, fq=f)
    msgs = "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))
    assert needle in msgs


@pytest.mark.parametrize("meta_over,needle", [
    ({"is_mock": True}, "is_mock is True"),
    ({"provisional": None}, "boolean 'provisional'"),
    ({"provisional_reason": ""}, "provisional_reason"),
])
def test_validator_meta_mutations_fail(tmp_path, meta_over, needle):
    _write_set(tmp_path, meta_over=meta_over)
    assert needle in "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))


def test_validator_missing_provisional_key_fails(tmp_path):
    _write_set(tmp_path)
    m = json.loads((tmp_path / "meta.json").read_text(encoding="utf-8"))
    del m["provisional"]
    (tmp_path / "meta.json").write_text(json.dumps(m), encoding="utf-8")
    assert any("provisional" in e for e in validate_contract.validate_dir(tmp_path, expect_mock=False))


def test_validator_mock_expectation(tmp_path):
    _write_set(tmp_path, meta_over={"is_mock": False})
    assert any("is_mock" in e for e in validate_contract.validate_dir(tmp_path, expect_mock=True))


def test_validator_camera_mutations_fail(tmp_path):
    bad = [_cam(str(i)) for i in range(98)] + [_cam("98", share_car=1.5), _cam("99", n_frames_ok="8")]
    _write_set(tmp_path, cams=bad)
    msgs = "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))
    assert "outside 0-1" in msgs and "is not i" in msgs


def test_validator_missing_file(tmp_path):
    assert any("file missing" in e for e in validate_contract.validate_dir(tmp_path))


def _evaluated_model_eval(**over):
    """Evaluated model_eval.json as analysis.eval_detector writes it (nulls where no data)."""
    me = dict(
        n_frames_labelled=600, threshold_f1=0.6, decision="valid only for: car", selected=True,
        valid_classes=["car"], synthetic=False, config="rtdetr-l-640", conf_threshold=0.3,
        by_class=[
            {"class": "car", "precision": 0.9, "recall": 0.8, "f1": 0.85, "support": 40,
             "count_mae_pct_day": 20.0, "share_bias_pp_day": 1.5, "passed": True, "selected": True},
            {"class": "bicycle", "precision": None, "recall": None, "f1": None, "support": None,
             "count_mae_pct_day": None, "share_bias_pp_day": None, "passed": None,
             "selected": None},
        ],
        by_lighting=[{"lighting": "night", "class": "car", "precision": None, "recall": None,
                      "f1": None, "count_mae_pct": None, "share_bias_pp": None}],
        inter_annotator=dict(n_overlap=20, count_agreement=0.7))
    me.update(over)
    return me


def test_validator_accepts_evaluated_model_eval_with_nulls(tmp_path):
    _write_set(tmp_path, model_eval=_evaluated_model_eval())
    assert validate_contract.validate_dir(tmp_path, expect_mock=False) == []


@pytest.mark.parametrize("over,needle", [
    ({"selected": "rtdetr-l-640"}, "field 'selected'"),
    ({"decision": None}, "field 'decision'"),
    ({"synthetic": None}, "field 'synthetic'"),
])
def test_validator_evaluated_model_eval_mutations_fail(tmp_path, over, needle):
    me = _evaluated_model_eval(**over)
    _write_set(tmp_path, model_eval=me)
    assert needle in "\n".join(validate_contract.validate_dir(tmp_path, expect_mock=False))


def test_validator_evaluated_model_eval_missing_verdict_fails(tmp_path):
    me = _evaluated_model_eval()
    del me["valid_classes"]
    _write_set(tmp_path, model_eval=me)
    assert "missing field 'valid_classes'" in "\n".join(
        validate_contract.validate_dir(tmp_path, expect_mock=False))
