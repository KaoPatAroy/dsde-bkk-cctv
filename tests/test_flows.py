"""Flow wiring + caching tests. Heavy tasks are stubbed; no GPU, images or network."""

from __future__ import annotations

import os
import time

import pytest
from prefect.testing.utilities import prefect_test_harness

from pipeline import config, flows


@pytest.fixture(scope="module", autouse=True)
def _prefect_db():
    with prefect_test_harness():
        yield


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)
    for name in ("BRONZE", "SILVER", "GOLD"):
        monkeypatch.setattr(config, name, tmp_path / name.lower())
    return tmp_path


def test_import_and_signature():
    assert callable(flows.bkk_cctv_pipeline)
    assert flows._cameras("all") is None
    assert flows._cameras("pilot") == config.PILOT_CAMERAS
    with pytest.raises(ValueError):
        flows._cameras("some")


def test_is_fresh_stamp_and_fallback(data_dir):
    inp, out = data_dir / "in.txt", data_dir / "out.txt"
    inp.write_text("a")
    assert not flows.is_fresh("s", [inp], [out])  # no output yet
    out.write_text("x")
    now = time.time()
    os.utime(inp, (now - 10, now - 10))
    os.utime(out, (now, now))
    assert flows.is_fresh("s", [inp], [out])  # fallback: output newer than input
    os.utime(out, (now - 20, now - 20))
    assert not flows.is_fresh("s", [inp], [out])  # input newer than output
    flows.write_stamp("s", [inp], {"p": 1})
    assert flows.is_fresh("s", [inp], [out], {"p": 1})
    assert not flows.is_fresh("s", [inp], [out], {"p": 2})  # params changed
    inp.write_text("changed content")
    assert not flows.is_fresh("s", [inp], [out], {"p": 1})  # input changed


def test_cached_runs_then_skips(data_dir):
    calls = []
    inp, out = data_dir / "in", data_dir / "out"
    inp.write_text("1")

    def fn():
        calls.append(1)
        out.write_text("o")

    @flows.flow
    def f(force: bool = False):
        return flows._cached("t", fn, [inp], [out], None, force)

    assert f()["status"] == "ran"
    assert f()["status"] == "skipped"
    assert f(force=True)["status"] == "ran"
    inp.write_text("22")
    assert f()["status"] == "ran"
    assert len(calls) == 3


def _stub_all(monkeypatch, order):
    def mk(name):
        def fn(*a, **k):
            order.append(name)
            return {"step": name, "status": "ran", "seconds": 0.0}
        return fn

    for t in ["ingest_task", "quality_task", "detect_task", "frame_counts_task",
              "aggregate_task", "analysis_task"]:
        monkeypatch.setattr(flows, t, flows.task(mk(t), name=t))
    monkeypatch.setattr(flows, "scraper_task", flows.task(
        lambda name, refresh=False, force=False: order.append(f"scrape_{name}")
        or {"step": f"scrape_{name}", "status": "ran", "seconds": 0.0}, name="scraper"))
    monkeypatch.setattr(flows, "enrich_task", flows.task(
        lambda scraped, force=False: order.append(f"enrich:{len(scraped)}")
        or {"step": "enrich", "status": "ran", "seconds": 0.0}, name="enrich"))
    monkeypatch.setattr(flows, "export_task", flows.task(
        lambda out_dir, thumbs=True, analysis=None, force=False: order.append("export")
        or {"step": "export", "status": "ran", "seconds": 0.0}, name="export"))
    monkeypatch.setattr(flows, "validate_task", flows.task(
        lambda out_dir, strict=True, export_result=None: order.append(f"validate:{strict}")
        or {"step": "validate_contract", "status": "ok", "seconds": 0.0}, name="validate"))


def test_flow_wiring_order(data_dir, monkeypatch):
    order: list[str] = []
    _stub_all(monkeypatch, order)
    res = flows.bkk_cctv_pipeline(cams="all", export_dir=str(data_dir / "out"))
    seq = [o for o in order if not o.startswith("scrape_")]
    assert seq == ["ingest_task", "quality_task", "detect_task", "frame_counts_task",
                   "enrich:6", "aggregate_task", "analysis_task", "export", "validate:True"]
    assert {o for o in order if o.startswith("scrape_")} == {f"scrape_{s}" for s in flows.SCRAPERS}
    assert set(res["scrapers"]) == {f"scrape_{s}" for s in flows.SCRAPERS}


def test_flow_no_analysis(data_dir, monkeypatch):
    order: list[str] = []
    _stub_all(monkeypatch, order)
    flows.bkk_cctv_pipeline(cams="all", run_analysis=False, export_dir=str(data_dir / "o"))
    assert "analysis_task" not in order


def test_pilot_guard_and_nonstrict_validation(data_dir, monkeypatch):
    order: list[str] = []
    _stub_all(monkeypatch, order)
    monkeypatch.setattr(flows, "_is_isolated", lambda: False)
    with pytest.raises(RuntimeError, match="overwrite"):
        flows.bkk_cctv_pipeline(cams="pilot")
    flows.bkk_cctv_pipeline(cams="pilot", allow_pilot_in_place=True,
                            export_dir=str(data_dir / "o"))
    assert "validate:False" in order  # pilot export has != 100 cameras


def test_skip_detect_requires_existing_detections(data_dir):
    @flows.flow
    def f():
        return flows.detect_task("all", True)

    with pytest.raises(FileNotFoundError):
        f()
    (data_dir / "silver").mkdir()
    (data_dir / "silver" / "detections.parquet").write_bytes(b"x")
    assert f()["status"] == "skipped"


def test_analysis_absent_is_noop(monkeypatch):
    import importlib.util as iu

    monkeypatch.setattr(iu, "find_spec", lambda name: None)

    @flows.flow
    def f():
        return flows.analysis_task()

    assert f()["status"] == "absent"
