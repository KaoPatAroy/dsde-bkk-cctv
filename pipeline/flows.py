"""Prefect flow: raw images + web sources -> bronze -> silver -> gold -> dashboard JSON.

    python -m pipeline.flows --cams pilot        # 10 pilot cameras, isolated data/pilot/ layers
    python -m pipeline.flows --cams all          # everything (long: GPU detection of ~60k frames)
    python -m pipeline.flows --cams all --skip-detect   # reuse silver/detections.parquet
    python -m pipeline.flows --cams all --skip-detect --detector auto   # switch to the evaluated
        # winner + threshold (gold/eval/model_eval.json); later runs keep the active detector

Runs locally with an ephemeral Prefect API (no server needed). See docs/PIPELINE.md.

Caching: every step is wrapped by `_cached`. A step is skipped when all its outputs exist and
the stamp saved after its last successful run (data/.flow_stamps/<step>.json: size+mtime of every
input file plus the step parameters) still matches. With no stamp yet, outputs newer than all
inputs count as fresh. `--force` ignores the cache. Detection is additionally resumable per
1024-frame chunk (silver/_parts).
"""

from __future__ import annotations

import argparse
import hashlib
import importlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
from collections.abc import Callable, Iterable
from pathlib import Path

from prefect import flow, get_run_logger, task

from pipeline import config

CPU_WORKERS = 4  # process-pool size for ingest/quality (machine budget)
SCRAPER_RETRIES = 2
SCRAPER_RETRY_DELAYS = [10, 60]  # seconds, backoff per retry
SCRAPERS = ["bma_cctv_registry", "bma_rain", "osm", "ldd_landuse", "mot_trams", "otp_traffic",
            "bma_districts", "bma_traffic_counts"]
SCRAPER_OUTPUTS = {
    "bma_cctv_registry": ["bma_cctv_registry.parquet"],
    "bma_rain": ["bma_rain_stations.parquet", "bma_rain_5min.parquet", "bma_rain_hourly.parquet"],
    "osm": ["osm_camera.parquet"],
    "ldd_landuse": ["ldd_landuse.parquet"],
    "mot_trams": ["mot_trams.parquet"],
    "otp_traffic": ["otp_traffic.parquet", "otp_traffic_cameras.parquet"],
    "bma_districts": ["bma_districts.parquet"],
    "bma_traffic_counts": ["bma_traffic_counts.parquet", "bma_traffic_points.parquet"],
}


# ---------------------------------------------------------------------------------------------
# cache helpers ("stamps")
# ---------------------------------------------------------------------------------------------
def _stamp_path(step: str) -> Path:
    """Path of the cache stamp file for a step."""
    return config.DATA / ".flow_stamps" / f"{step}.json"


def _stat_sig(p: Path) -> list:
    """[path, mtime_ns, size] of a file/dir (None fields if missing)."""
    if not p.exists():
        return [str(p), None, None]
    st = p.stat()
    if p.is_dir():
        return [str(p), st.st_mtime_ns, None]
    return [str(p), st.st_mtime_ns, st.st_size]


def code_hash(modules: Iterable[str]) -> str:
    """Hash of the source files of the given modules (+ config.py, which holds the constants),
    so a code or constant change invalidates the step's stamp."""
    h = hashlib.sha1()
    for name in sorted({*modules, "pipeline.config"}):
        spec = importlib.util.find_spec(name)
        origin = getattr(spec, "origin", None)
        h.update(name.encode())
        if origin and Path(origin).exists():
            h.update(Path(origin).read_bytes())
    return h.hexdigest()[:16]


def signature(inputs: Iterable[Path], params: dict | None = None) -> str:
    """Hash of input file size/mtime + step parameters."""
    payload = json.dumps([[_stat_sig(Path(p)) for p in inputs], params or {}], sort_keys=True)
    return hashlib.sha1(payload.encode()).hexdigest()


def is_fresh(
    step: str, inputs: list[Path], outputs: list[Path], params: dict | None = None
) -> bool:
    """True when outputs exist and (stamp matches current inputs, or - no stamp - outputs are
    newer than every input)."""
    if not outputs or not all(Path(o).exists() for o in outputs):
        return False
    sp = _stamp_path(step)
    if sp.exists():
        try:
            return json.loads(sp.read_text())["signature"] == signature(inputs, params)
        except (ValueError, KeyError):
            return False
    present = [Path(i) for i in inputs if Path(i).exists()]
    newest_in = max((i.stat().st_mtime_ns for i in present), default=0)
    return all(Path(o).stat().st_mtime_ns >= newest_in for o in outputs)


def write_stamp(step: str, inputs: list[Path], params: dict | None = None) -> None:
    sp = _stamp_path(step)
    sp.parent.mkdir(parents=True, exist_ok=True)
    sp.write_text(json.dumps({"signature": signature(inputs, params), "at": time.time()}))


def _cached(
    step: str,
    fn: Callable[[], object],
    inputs: list[Path],
    outputs: list[Path],
    params: dict | None = None,
    force: bool = False,
    modules: tuple[str, ...] = (),
) -> dict:
    """Run `fn` unless fresh; return {"step", "status": "ran"|"skipped", "seconds"}.

    `modules` are hashed into the stamp. The stamp is deleted before `fn` runs and written only
    on success, so a failed or interrupted step is never considered fresh."""
    log = get_run_logger()
    params = {**(params or {}), "_code": code_hash(modules)}
    if not force and is_fresh(step, inputs, outputs, params):
        log.info("%s: outputs up to date -> skipped", step)
        return {"step": step, "status": "skipped", "seconds": 0.0}
    t0 = time.time()
    _stamp_path(step).unlink(missing_ok=True)
    fn()
    # stamp AFTER the run, so outputs written by this step do not invalidate it
    write_stamp(step, inputs, params)
    sec = round(time.time() - t0, 1)
    log.info("%s: done in %.1f s", step, sec)
    return {"step": step, "status": "ran", "seconds": sec}


def _call_main(main: Callable[[], object], argv: list[str]) -> None:
    """Run a module's argparse `main()` with a synthetic sys.argv (modules we do not edit)."""
    old = sys.argv
    sys.argv = ["flow", *argv]
    try:
        main()
    finally:
        sys.argv = old


def _cameras(cams: str) -> list[str] | None:
    """Camera filter for a `cams` mode: pilot list, or None for all."""
    if cams == "pilot":
        return list(config.PILOT_CAMERAS)
    if cams == "all":
        return None
    raise ValueError(f"cams must be 'pilot' or 'all', got {cams!r}")


def _cam_param(cams: str) -> dict:
    """Cache-signature parameter that scopes a step to the camera mode."""
    return {"cams": cams}


# ---------------------------------------------------------------------------------------------
# tasks - camera branch (images -> frame counts)
# ---------------------------------------------------------------------------------------------
@task(name="ingest")
def ingest_task(cams: str, force: bool = False) -> dict:
    """Bronze inventory + slots (image dir mtimes are the cache inputs; see --force)."""
    from pipeline import ingest

    img = config.IMAGES_DIR
    inputs = [img, *(d for d in sorted(img.iterdir()) if d.is_dir())]
    outs = [config.BRONZE / "inventory.parquet", config.BRONZE / "slots.parquet"]
    return _cached(
        "ingest",
        lambda: ingest.run(cameras=_cameras(cams), workers=CPU_WORKERS),
        inputs, outs, _cam_param(cams), force, ("pipeline.ingest",),
    )


@task(name="quality")
def quality_task(cams: str, force: bool = False) -> dict:
    """Frame metrics and quality gate -> bronze frame/camera quality."""
    from pipeline import quality

    inputs = [config.BRONZE / "inventory.parquet", config.BRONZE / "slots.parquet"]
    outs = [
        config.BRONZE / "frame_metrics.parquet",
        config.BRONZE / "frame_quality.parquet",
        config.BRONZE / "camera_quality.parquet",
    ]
    return _cached(
        "quality", lambda: quality.run(workers=CPU_WORKERS), inputs, outs, _cam_param(cams), force,
        ("pipeline.quality", "pipeline.ingest"),
    )


@task(name="detect")
def detect_task(cams: str, skip_detect: bool = False, force: bool = False) -> dict:
    """YOLO detection on ok frames (GPU); skipped by flag or when cached."""
    from pipeline import detect

    det = config.SILVER / "detections.parquet"
    if skip_detect:
        if not det.exists():
            raise FileNotFoundError(f"skip_detect=True but {det} does not exist")
        get_run_logger().info("detect: skipped by flag, reusing %s", det)
        return {"step": "detect", "status": "skipped", "seconds": 0.0}
    inputs = [config.BRONZE / "frame_quality.parquet"]
    params = {**_cam_param(cams), "model": detect.DEFAULT_MODEL, "imgsz": detect.DEFAULT_IMGSZ}
    outs = [det, detect.frames_file(det)]
    return _cached(
        "detect", detect.run_default, inputs, outs, params, force, ("pipeline.detect",)
    )


@task(name="active_detector")
def active_detector_task(detector: str | None = None, count_conf: float | None = None,
                         force: bool = False) -> dict:
    """Materialise silver/active/ (clipped boxes + threshold) for the chosen detector.

    ``detector=None`` keeps the active one (baseline if none yet); ``"auto"`` = evaluated winner."""
    from pipeline import detector as D

    cur = D.current()
    if detector is None:
        sel = (D.Selection(cur["detector"], float(cur["count_conf"]), cur["source"],
                           cur.get("evaluated", False), cur.get("eval_selected"),
                           tuple(cur.get("valid_classes") or ()))
               if cur else D.resolve(D.BASELINE))
    else:
        sel = D.resolve(detector, count_conf)
    get_run_logger().info("active detector: %s @ conf %s (%s)", sel.detector, sel.count_conf,
                          sel.source)
    det_p, fr_p = D.source_paths(sel.detector)
    inputs = [det_p, fr_p, *([config.GOLD / "eval" / "model_eval.json"] if detector == "auto" else [])]
    a = D.active_dir()
    outs = [a / "detections.parquet", a / "frames.parquet", a / "selection.json"]
    params = {"detector": sel.detector, "count_conf": sel.count_conf, "source": sel.source}
    res = _cached("active_detector", lambda: D.activate(sel), inputs, outs, params, force,
                  ("pipeline.detector", "pipeline.boxes"))
    return {**res, "detector": sel.detector, "count_conf": sel.count_conf}


@task(name="frame_counts")
def frame_counts_task(cams: str, force: bool = False) -> dict:
    """Per-frame class counts at the active detector's threshold -> silver/frame_counts."""
    from pipeline import detector as D
    from pipeline import frame_counts

    a = D.active_dir()
    inputs = [a / "detections.parquet", a / "frames.parquet", a / "selection.json",
              config.BRONZE / "frame_quality.parquet"]
    outs = [config.SILVER / "frame_counts.parquet"]
    return _cached(
        "frame_counts", frame_counts.run, inputs, outs, _cam_param(cams), force,
        ("pipeline.frame_counts", "pipeline.detect", "pipeline.detector"),
    )


# ---------------------------------------------------------------------------------------------
# tasks - web sources (cache-first, parallel, retried)
# ---------------------------------------------------------------------------------------------
@task(
    name="scraper", retries=SCRAPER_RETRIES, retry_delay_seconds=SCRAPER_RETRY_DELAYS,
    task_run_name="scrape-{name}",
)
def scraper_task(name: str, refresh: bool = False, force: bool = False) -> dict:
    """Run pipeline.sources.<name>. Raw responses are cached under data/raw/web/<name>/ so a
    rerun makes no HTTP requests unless refresh=True."""
    mod = importlib.import_module(f"pipeline.sources.{name}")
    outs = [config.SILVER / o for o in SCRAPER_OUTPUTS[name]]
    inputs = [config.CAMERA_CSV]
    argv = ["--refresh"] if refresh else []
    return _cached(
        f"scrape_{name}", lambda: mod.main(argv), inputs, outs, {"refresh": refresh},
        force or refresh, (f"pipeline.sources.{name}", "pipeline.sources._http"),
    )


@task(name="enrich")
def enrich_task(scraped: list[dict], force: bool = False) -> dict:
    """Join scraped sources onto cameras -> gold camera_context / hourly rain."""
    from pipeline import enrich

    inputs = [config.CAMERA_CSV, *(config.SILVER / o for n in SCRAPERS for o in SCRAPER_OUTPUTS[n])]
    outs = [config.GOLD / "camera_context.parquet", config.GOLD / "camera_hourly_rain.parquet"]
    return _cached(
        "enrich", enrich.main, inputs, outs, None, force,
        ("pipeline.enrich", "pipeline.sources._geo"),
    )


# ---------------------------------------------------------------------------------------------
# tasks - gold / export
# ---------------------------------------------------------------------------------------------
@task(name="aggregate")
def aggregate_task(cams: str, force: bool = False) -> dict:
    """Hourly vehicle mix and camera summary -> gold."""
    from pipeline import aggregate

    inputs = [
        config.SILVER / "frame_counts.parquet",
        config.BRONZE / "slots.parquet",
        config.BRONZE / "camera_quality.parquet",
        config.GOLD / "camera_hourly_rain.parquet",
    ]
    outs = [config.GOLD / "camera_hourly_mix.parquet", config.GOLD / "camera_summary.parquet"]
    return _cached(
        "aggregate", lambda: aggregate.run(config.DATA), inputs, outs, _cam_param(cams), force,
        ("pipeline.aggregate",),
    )


@task(name="analysis")
def analysis_task() -> dict:
    """Run `analysis.run.main` (issue 8: typology, context, rain, priority) into gold/analysis.

    Called with an explicit argv so it never parses the flow's own CLI. Figures are skipped
    (they write to docs/). Absent `analysis` package -> no-op."""
    log = get_run_logger()
    try:
        from analysis import run as analysis_run
    except ImportError:
        log.info("analysis: module not present -> skipped")
        return {"step": "analysis", "status": "absent", "seconds": 0.0}
    t0 = time.time()
    out = config.GOLD / "analysis"
    _call_main(
        analysis_run.main,
        ["--data-root", str(config.DATA), "--out", str(out), "--no-figures"],
    )
    # A14 camera coverage of crash-record locations (gold/camera_coverage*); figure kept out of docs/
    need = [config.SILVER / "mot_trams.parquet", config.SILVER / "bma_cctv_registry.parquet"]
    if all(p.exists() for p in need):
        from analysis import coverage
        _call_main(coverage.main, ["--data-root", str(config.DATA), "--out", str(config.GOLD),
                                   "--fig", str(config.DATA / "export" / "coverage_map.png")])
    else:
        log.info("coverage: scraped inputs missing -> skipped")
    sec = round(time.time() - t0, 1)
    log.info("analysis: done in %.1f s", sec)
    return {"step": "analysis", "status": "ran", "seconds": sec}


@task(name="export")
def export_task(
    out_dir: str, thumbs: bool = True, analysis: dict | None = None, force: bool = False
) -> dict:
    """Write the dashboard contract JSON (and thumbnails) to out_dir."""
    from pipeline import export

    inputs = [
        *sorted(config.GOLD.rglob("*.parquet")),  # incl. gold/analysis/*.parquet
        *sorted((config.GOLD / "analysis").glob("*.json")),
        *sorted((config.GOLD / "eval").glob("model_eval.json")),
        config.SILVER / "active" / "selection.json",
        config.SILVER / "frame_counts.parquet",
        config.BRONZE / "frame_quality.parquet",
    ]
    out = Path(out_dir)
    outs = [out / "meta.json", out / "cameras.json", out / "camera_hourly_mix.json"]
    argv = ["--data-root", str(config.DATA), "--out", str(out)] + ([] if thumbs else ["--no-thumbs"])
    res = _cached(
        "export", lambda: _call_main(export.main, argv), inputs, outs,
        {"out": str(out), "thumbs": thumbs}, force,
        ("pipeline.export", "pipeline.frame_counts", "pipeline.detector"),
    )
    return res


@task(name="validate_contract")
def validate_task(out_dir: str, strict: bool = True, export_result: dict | None = None) -> dict:
    """Validate exported JSON against the contract; raise if strict and invalid."""
    from pipeline import validate_contract

    t0 = time.time()
    rc = validate_contract.main([out_dir])
    if rc and strict:
        raise RuntimeError(f"contract validation failed for {out_dir}")
    return {
        "step": "validate_contract",
        "status": "ok" if rc == 0 else "problems",
        "seconds": round(time.time() - t0, 1),
    }


# ---------------------------------------------------------------------------------------------
# flow
# ---------------------------------------------------------------------------------------------
def _is_isolated() -> bool:
    """True when the input layers and gold both point away from the defaults (pilot run)."""
    return (config.DATA.resolve() != config.DEFAULT_DATA.resolve()
            and config.GOLD.resolve() != (config.ROOT / "data" / "gold").resolve())


@flow(name="bkk-cctv-pipeline", log_prints=True)
def bkk_cctv_pipeline(
    cams: str = "all",
    refresh_web: bool = False,
    skip_detect: bool = False,
    run_analysis: bool = True,
    force: bool = False,
    thumbs: bool = True,
    export_dir: str | None = None,
    allow_pilot_in_place: bool = False,
    detector: str | None = None,
    count_conf: float | None = None,
) -> dict:
    """raw -> gold -> JSON. Returns {step: result} with status/seconds per step."""
    _cameras(cams)  # validate early
    if cams == "pilot" and not _is_isolated() and not allow_pilot_in_place:
        raise RuntimeError(
            "cams='pilot' would overwrite the full bronze/silver/gold layers. Use "
            "`python -m pipeline.flows --cams pilot` (isolates into data/pilot via "
            "CCTV_DATA_DIR + CCTV_GOLD_DIR) or pass allow_pilot_in_place=True."
        )
    pilot = cams == "pilot"
    if pilot and refresh_web:
        raise ValueError(
            "refresh_web is not allowed with cams='pilot': the pilot shares the full run's "
            "data/raw/web cache. Run `--cams all --refresh-web` instead."
        )
    out_dir = export_dir or str(
        (config.DATA / "export") if pilot else config.DASHBOARD_DATA
    )

    # import in the main thread: concurrent first imports of shapely/geopandas race
    for n in SCRAPERS:
        importlib.import_module(f"pipeline.sources.{n}")

    # web scrapers are I/O bound and independent of the image branch: start them first
    scrape_futs = [scraper_task.submit(n, refresh_web, force) for n in SCRAPERS]

    results: dict[str, dict] = {}
    results["ingest"] = ingest_task(cams, force)
    results["quality"] = quality_task(cams, force)
    results["detect"] = detect_task(cams, skip_detect, force)
    results["active_detector"] = active_detector_task(detector, count_conf, force)
    results["frame_counts"] = frame_counts_task(cams, force)

    scraped = [f.result() for f in scrape_futs]
    results["scrapers"] = {s["step"]: s for s in scraped}
    results["enrich"] = enrich_task(scraped, force)

    results["aggregate"] = aggregate_task(cams, force)
    if run_analysis and not pilot:  # 10 cameras are too few for the cross-camera statistics
        results["analysis"] = analysis_task()
    results["export"] = export_task(out_dir, thumbs, results.get("analysis"), force)
    results["validate_contract"] = validate_task(
        out_dir, strict=not pilot, export_result=results["export"]
    )
    results["export_dir"] = out_dir
    return results


# ---------------------------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------------------------
def _link_or_copy(src: Path, dst: Path) -> None:
    """Symlink/junction src at dst, falling back to a copy; no-op if dst exists."""
    if dst.exists() or not src.exists():
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.symlink(src, dst, target_is_directory=True)
        return
    except (OSError, NotImplementedError):
        pass
    if os.name == "nt":
        r = subprocess.run(["cmd", "/c", "mklink", "/J", str(dst), str(src)], capture_output=True, check=False)
        if r.returncode == 0:
            return
    shutil.copytree(src, dst)


def prepare_pilot_dir(base: Path, pilot: Path) -> None:
    """Pilot layers live in data/pilot; reuse the scraper cache and model weights of `base`."""
    pilot.mkdir(parents=True, exist_ok=True)
    _link_or_copy(base / "raw" / "web", pilot / "raw" / "web")
    _link_or_copy(base / "cache" / "models", pilot / "cache" / "models")


def main(argv: list[str] | None = None) -> int:
    """CLI entry point; returns the process exit code."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--cams", choices=["pilot", "all"], default="all")
    ap.add_argument("--refresh-web", action="store_true", help="ignore scraper raw cache")
    ap.add_argument("--skip-detect", action="store_true", help="reuse silver/detections.parquet")
    ap.add_argument("--no-analysis", action="store_true")
    ap.add_argument("--no-thumbs", action="store_true")
    ap.add_argument("--force", action="store_true", help="ignore step caches")
    ap.add_argument("--export-dir", default=None)
    ap.add_argument("--detector", default=None,
                    help="'auto' (evaluated winner), 'yolo26m-640' (baseline) or a candidates_full "
                         "config; default: keep the active detector")
    ap.add_argument("--count-conf", type=float, default=None,
                    help="count threshold for a manual --detector (not with auto)")
    a = ap.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    res = bkk_cctv_pipeline(
        cams=a.cams,
        refresh_web=a.refresh_web,
        skip_detect=a.skip_detect,
        run_analysis=not a.no_analysis,
        force=a.force,
        thumbs=not a.no_thumbs,
        export_dir=a.export_dir,
        allow_pilot_in_place=_is_isolated(),
        detector=a.detector,
        count_conf=a.count_conf,
    )
    print("\nstep timings (s):")
    for k, v in res.items():
        if k == "scrapers":
            for s in v.values():
                print(f"  {s['step']:<28}{s['status']:<9}{s['seconds']}")
        elif isinstance(v, dict):
            print(f"  {k:<28}{v['status']:<9}{v['seconds']}")
    print("export dir:", res["export_dir"])
    return 0


if __name__ == "__main__":
    # Pilot runs write to data/pilot so the full layers are never overwritten. This must happen
    # before the layers are used (config.DATA is read at import, so re-exec with the env set).
    if "pilot" in sys.argv and "CCTV_DATA_DIR" not in os.environ:
        base = config.DEFAULT_DATA  # worktree: main's data; the pilot layers live under it
        prepare_pilot_dir(base, base / "pilot")
        os.environ["CCTV_DATA_DIR"] = str(base / "pilot")
        os.environ["CCTV_GOLD_DIR"] = str(base / "pilot" / "gold")
        sys.exit(subprocess.call([sys.executable, "-m", "pipeline.flows", *sys.argv[1:]]))
    sys.exit(main())
