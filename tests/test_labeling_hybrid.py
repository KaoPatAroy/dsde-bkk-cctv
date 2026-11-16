"""Hybrid labeling: split, blind app plan, Codex labeler (fake runner), AI validation metrics."""

from __future__ import annotations

import json
import threading
import urllib.request
from collections import Counter
from http.server import ThreadingHTTPServer

import numpy as np
import pytest
from PIL import Image

from labeling import ai_label, hybrid, sample, validate_ai
from labeling.app import server
from labeling.common import CLASSES, read_manifest

STRATA = ("day", "rain_prov", "night", "dusk", "dawn")


def synthetic_manifest(n_cams: int = 30) -> list[dict]:
    rows = []
    for i in range(n_cams * 10):
        s = STRATA[i % 5]
        rows.append({"frame_id": f"{i % n_cams:03d}_{i:06d}", "camera_id": f"{i % n_cams:03d}",
                     "stratum": s, "ts": "2026-08-25 12:00:00", "path": f"x/{i}.jpg", "in_box_set_600plan": False,
                     "labelers": ["kao", "boomudm"] if i % 3 == 0 else ["kao" if i % 2 else "boomudm"]})
    return rows


@pytest.fixture(scope="module")
def plan():
    m = synthetic_manifest()
    return m, hybrid.build_assignments(m)


# ---- split ------------------------------------------------------------------------------
def test_split_deterministic():
    m = synthetic_manifest()
    assert hybrid.build_assignments(m) == hybrid.build_assignments(m)
    assert hybrid.build_assignments(m, seed=1) != hybrid.build_assignments(m)


def test_split_counts(plan):
    m, rows = plan
    frames = {r["frame_id"]: r for r in rows}
    assert len(frames) == 100 and len(rows) == 120
    g = Counter(r["group"] for r in frames.values())
    assert g == {"kao_only": 40, "boomudm_only": 40, "shared": 20}
    assert Counter(r["labeler"] for r in rows) == {"kao": 60, "boomudm": 60}
    assert sum(r["in_box_set"] for r in frames.values()) == 20
    box = Counter(r["group"] for r in frames.values() if r["in_box_set"])
    assert box == {"kao_only": 8, "boomudm_only": 8, "shared": 4}
    # shared frames: both labelers, same box flag; single groups: one labeler
    by = {}
    for r in rows:
        by.setdefault(r["frame_id"], []).append(r)
    assert all(len(v) == 2 and v[0]["in_box_set"] == v[1]["in_box_set"]
               for f, v in by.items() if frames[f]["group"] == "shared")
    assert all(len(v) == 1 for f, v in by.items() if frames[f]["group"] != "shared")
    assert set(frames) <= {r["frame_id"] for r in m}


def test_split_strata_and_manifest_origin(plan):
    m, rows = plan
    st = {r["frame_id"]: r["stratum"] for r in m}
    overlap = {r["frame_id"] for r in m if len(r["labelers"]) > 1}
    frames = {r["frame_id"]: r for r in rows}
    for g in hybrid.GROUPS:
        fr = [f for f, r in frames.items() if r["group"] == g]
        assert {st[f] for f in fr} == set(STRATA)  # every stratum covered in every group
        assert all((f in overlap) == (g == "shared") for f in fr)
    assert Counter(st[f] for f in frames) == {"day": 40, "rain_prov": 17, "night": 20, "dusk": 13, "dawn": 10}
    box_strata = {st[f] for f, r in frames.items() if r["in_box_set"]}
    assert len(box_strata) >= 4
    assert len({f.split("_")[0] for f in frames}) >= 25  # spread over cameras (30 available)


def test_stratum_share_matches_sample():
    assert hybrid.STRATUM_SHARE == sample.STRATUM_SHARE


def test_committed_assignments_match_manifest():
    rows = hybrid.read_assignments()
    m = read_manifest()
    assert rows == hybrid.apply_plan(hybrid.build_assignments(m))
    assert {r["frame_id"] for r in rows} <= {r["frame_id"] for r in m}


def test_csv_roundtrip(tmp_path, plan):
    _, rows = plan
    p = tmp_path / "a.csv"
    hybrid.write_assignments(rows, p)
    assert hybrid.read_assignments(p) == rows


# ---- app serves only hybrid frames, never pre-fills --------------------------------------
def test_app_hybrid_plan_serves_only_own_frames_without_prefill(tmp_path, plan):
    m, rows = plan
    hm = hybrid.hybrid_manifest(m, rows)
    assert len(hm) == 100 and all(r["no_prefill"] for r in hm)
    assert not any(server.prefill_allowed(r) for r in hm)

    class Yolo:  # would leak boxes if the server ever asked
        def get(self, _):
            return [{"cls": "car", "x": 1, "y": 1, "w": 5, "h": 5, "conf": 0.9}]

    srv = ThreadingHTTPServer(("127.0.0.1", 0), server.make_handler("kao", hm, labels_dir=tmp_path, yolo=Yolo()))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    get = lambda p: json.loads(urllib.request.urlopen(base + p).read())
    try:
        frames = get("/api/frames")["frames"]
        mine = {r["frame_id"] for r in rows if r["labeler"] == "kao"}
        assert {f["frame_id"] for f in frames} == mine and len(frames) == 60
        assert sum(f["in_box_set"] for f in frames) == 12
        assert sum(f["overlap"] for f in frames) == 20
        for f in frames:
            assert get(f"/api/yolo/{f['frame_id']}") == []
        other = next(r["frame_id"] for r in rows if r["group"] == "boomudm_only")
        with pytest.raises(urllib.error.HTTPError) as e:
            get(f"/api/label/{other}")
        assert e.value.code == 404
    finally:
        srv.shutdown()


def test_prefilled_flag_forced_false_in_hybrid():
    row = {"frame_id": "b", "path": "p", "in_box_set": True, "labelers": ["kao"], "no_prefill": True}
    out = server.clean_label(row, "kao", {"done": True, "img_w": 352, "img_h": 288, "boxes": [],
                                          "prefilled": True})
    assert out["prefilled"] is False


# ---- ai_label ----------------------------------------------------------------------------
GOOD = {"car": 3, "motorcycle": 5, "bus": 0, "truck": 1, "person": 2, "bicycle": 0,
        "unusable": False, "notes": "ok"}


def test_parse_reply_ok_and_fence():
    r = ai_label.parse_reply(json.dumps(GOOD))
    assert r["counts"]["motorcycle"] == 5 and r["unusable"] is False and r["notes"] == "ok"
    assert ai_label.parse_reply("```json\n" + json.dumps(GOOD) + "\n```")["counts"]["car"] == 3


@pytest.mark.parametrize("bad", [
    "", "no json", "[1]", json.dumps({**GOOD, "car": -1}), json.dumps({**GOOD, "car": 1.5}),
    json.dumps({**GOOD, "car": True}), json.dumps({**GOOD, "car": "3"}),
    json.dumps({**GOOD, "unusable": "no"}), json.dumps({**GOOD, "notes": 5}),
    json.dumps({k: v for k, v in GOOD.items() if k != "bus"}), json.dumps({**GOOD, "extra": 1}),
    "Here you go: " + json.dumps(GOOD), json.dumps(GOOD) + "\n" + json.dumps(GOOD),
])
def test_parse_reply_rejects(bad):
    with pytest.raises(ValueError):
        ai_label.parse_reply(bad)


def test_prompt_has_version_and_rules():
    text, ver = ai_label.load_prompt()
    assert ver and "prompt_version" not in text
    for needle in ("HALF", "songthaew", "Riders are NOT persons", "Headlights", "ONCE", "JSON object"):
        assert needle in text


def test_tiles_overlap_and_cover():
    boxes = ai_label.tile_boxes(352, 288)
    assert len(boxes) == 4
    assert boxes[0][0] == 0 and boxes[1][2] == 352 and boxes[0][1] == 0 and boxes[2][3] == 288
    overlap_x = (boxes[0][2] - boxes[1][0]) / (boxes[0][2] - boxes[0][0])
    assert 0.18 <= overlap_x <= 0.22


@pytest.fixture
def env(tmp_path):
    frames, inputs, labels = tmp_path / "frames", tmp_path / "inputs", tmp_path / "labels"
    frames.mkdir()
    Image.new("RGB", (352, 288), (90, 90, 90)).save(frames / "f1.jpg")
    return {"frames_dir": frames, "inputs_dir": inputs, "labels_dir": labels}


def test_prepare_inputs_scaled(env):
    paths = ai_label.prepare_inputs("f1", env["frames_dir"], env["inputs_dir"])
    assert [p.stem for p in paths] == ["full", *ai_label.TILE_NAMES]
    assert Image.open(paths[0]).size == (352 * 3, 288 * 3)
    tw, th = ai_label.tile_boxes(352, 288)[0][2:]
    assert Image.open(paths[1]).size == (tw * 3, th * 3)


def test_command_shape(env):
    imgs = ai_label.prepare_inputs("f1", env["frames_dir"], env["inputs_dir"])
    cmd = ai_label.build_command(imgs, env["labels_dir"] / "o.txt", env["inputs_dir"] / "f1", model="gpt-x")
    assert cmd[:2] == ["codex", "exec"]
    assert cmd[cmd.index("--sandbox") + 1] == "read-only"
    for flag in ("--skip-git-repo-check", "--ephemeral"):
        assert flag in cmd
    assert cmd[cmd.index("-m") + 1] == "gpt-x" and "-o" in cmd and "-C" in cmd
    assert cmd.count("-i") == 5 and cmd[cmd.index("-i") + 1].endswith("full.png")
    assert "workspace-write" not in cmd and "danger-full-access" not in cmd
    assert "-m" not in ai_label.build_command(imgs, env["labels_dir"] / "o.txt", env["inputs_dir"])


def test_label_frame_with_fake_runner_and_retry(env):
    calls = []

    def runner(cmd, prompt, timeout, out_path):
        calls.append((cmd, prompt))
        return "garbage" if len(calls) == 1 else json.dumps(GOOD)

    rec = ai_label.label_frame("f1", runner, prompt="P", prompt_version="1.0", version="codex 9", **env)
    assert not rec["failed"] and len(calls) == 2 and calls[0][1] == "P"
    saved = json.loads((env["labels_dir"] / "f1.json").read_text())
    assert saved["counts"]["motorcycle"] == 5 and saved["prompt_version"] == "1.0"
    assert saved["cli_version"] == "codex 9" and "raw_text" in saved and "timestamp" in saved
    assert ai_label.is_done("f1", env["labels_dir"])


def test_label_frame_failure_stores_raw_and_is_retried(env):
    def bad(cmd, prompt, timeout, out_path):
        return "I count 3 cars " * 1000

    rec = ai_label.label_frame("f1", bad, prompt="P", prompt_version="1", retries=2, **env)
    assert rec["failed"] and rec["counts"] is None and len(rec["raw_text"]) == ai_label.RAW_MAX
    assert not ai_label.is_done("f1", env["labels_dir"])
    assert ai_label.select_frames(["f1", "f2"], None, None, env["labels_dir"]) == ["f1", "f2"]

    def boom(cmd, prompt, timeout, out_path):
        raise RuntimeError("codex exit 1")

    assert ai_label.label_frame("f1", boom, prompt="P", prompt_version="1", retries=0, **env)["failed"]


def test_select_frames_resume_limit(env):
    ai_label.label_frame("f1", lambda *a: json.dumps(GOOD), prompt="P", prompt_version="1", **env)
    assert ai_label.select_frames(["f1", "f2", "f3"], None, None, env["labels_dir"]) == ["f2", "f3"]
    assert ai_label.select_frames(["f1", "f2", "f3"], None, 1, env["labels_dir"]) == ["f2"]
    assert ai_label.select_frames(["f1", "f2", "f3"], "f3,f2", None, env["labels_dir"]) == ["f3", "f2"]
    with pytest.raises(SystemExit):
        ai_label.select_frames(["f1"], "nope", None, env["labels_dir"])


def test_effort_flag_and_recorded_setting(env):
    imgs = ai_label.prepare_inputs("f1", env["frames_dir"], env["inputs_dir"])
    cmd = ai_label.build_command(imgs, env["labels_dir"] / "o.txt", env["inputs_dir"], effort="high")
    assert cmd[cmd.index("-c") + 1] == 'model_reasoning_effort="high"'
    assert cmd.index("-c") < cmd.index("-i")  # options before the greedy -i list
    assert "-c" not in ai_label.build_command(imgs, env["labels_dir"] / "o.txt", env["inputs_dir"])
    seen = []
    ai_label.label_frame("f1", lambda cmd, *a: seen.append(cmd) or json.dumps(GOOD), prompt="P",
                         prompt_version="1", model="m1", effort="high", **env)
    assert 'model_reasoning_effort="high"' in seen[0]
    saved = json.loads((env["labels_dir"] / "f1.json").read_text())
    assert saved["model"] == "m1" and saved["reasoning_effort"] == "high"
    assert ai_label.existing_settings(env["labels_dir"]) == {("m1", "high", "1")}


def test_main_refuses_to_mix_settings(env, monkeypatch):
    ai_label.label_frame("f1", lambda *a: json.dumps(GOOD), prompt="P", prompt_version="1",
                         model="m1", effort="high", **env)
    monkeypatch.setattr(ai_label, "AI_LABELS_DIR", env["labels_dir"])
    monkeypatch.setattr(ai_label, "existing_settings",
                        lambda labels_dir=env["labels_dir"]: {("m1", "high", "1")})
    with pytest.raises(SystemExit, match="one setting"):
        ai_label.main(["--dry-run", "--limit", "1", "--model", "m1", "--effort", "medium"],
                      runner=lambda *a: "")


def test_dry_run_runs_nothing(capsys, tmp_path, monkeypatch):
    # Isolate from the committed labels in labeling/labels/ai_codex/ (all 600 frames are done there).
    empty = tmp_path / "no_labels"
    real_select = ai_label.select_frames
    monkeypatch.setattr(ai_label, "existing_settings", lambda labels_dir=empty: set())
    monkeypatch.setattr(ai_label, "select_frames",
                        lambda ids, frames, limit, labels_dir=empty: real_select(ids, frames, limit, empty))

    def never(*a):
        raise AssertionError("runner must not be called in dry-run")

    assert ai_label.main(["--dry-run", "--limit", "1", "--model", "m1"], runner=never) == 0
    out = capsys.readouterr().out
    assert "[dry-run]" in out and "codex exec --sandbox read-only" in out and "-m m1" in out
    assert out.count(" -i ") == 5


# ---- validate_ai -------------------------------------------------------------------------
def lab(counts: dict, unusable=False, done=True) -> dict:
    return {"counts": {c: counts.get(c, 0) for c in CLASSES}, "unusable": unusable, "done": done}


def synthetic_eval(ai_noise: dict | None = None, n: int = 100):
    rng = np.random.default_rng(0)
    human, ai = {}, {}
    for i in range(n):
        c = {"car": int(rng.integers(0, 12)), "motorcycle": int(rng.integers(0, 15)),
             "bus": int(rng.integers(0, 3)), "truck": int(rng.integers(0, 4)),
             "person": int(rng.integers(0, 6))}
        human[f"f{i}"] = {"kao": lab(c)}
        a = dict(c)
        for k, d in (ai_noise or {}).items():
            a[k] = max(0, a[k] + d)
        ai[f"f{i}"] = {**lab(a), "failed": False}
    return ai, human


def test_validate_perfect_ai_accepted():
    ai, human = synthetic_eval()
    r = validate_ai.evaluate(ai, human)
    assert r["decision"] == "evaluated" and r["frames_compared"] == 100
    assert set(r["accepted_classes"]) == set(CLASSES) - {"bicycle"} or "motorcycle" in r["accepted_classes"]
    assert r["classes"]["motorcycle"]["icc2_1"] == pytest.approx(1.0)
    assert r["classes"]["motorcycle"]["share_bias_pp"] == pytest.approx(0.0)
    assert r["ai_labels_usable_for_motorcycle_claims"] is True


def test_validate_motorcycle_undercount_rejected():
    ai, human = synthetic_eval({"motorcycle": -3})
    r = validate_ai.evaluate(ai, human)
    m = r["classes"]["motorcycle"]
    assert m["bias_ai_minus_human"] < -1 and m["share_bias_pp"] < -2 and not m["share_ok"]
    assert not m["accepted"] and r["ai_labels_usable_for_motorcycle_claims"] is False
    assert r["classes"]["person"]["accepted"]  # untouched class still accepted


def test_validate_icc_gate_and_share_known_values():
    # share: AI 6/10 moto vs human 5/10 -> +10 pp
    assert validate_ai.share_pp({"car": 4, "motorcycle": 6, "bus": 0, "truck": 0})["motorcycle"] == 60
    ai = np.array([1.0, 2, 3, 4, 5, 6])
    assert validate_ai.class_metrics(ai, ai)["mae"] == 0
    noisy = validate_ai.class_metrics(ai, ai[::-1].copy())
    assert noisy["icc2_1"] < 0.9 and noisy["mae"] > 0


def test_validate_shared_mean_unusable_and_incomplete():
    ai, human = synthetic_eval(n=100)
    human["f0"] = {"kao": lab({"car": 2}), "boomudm": lab({"car": 4})}  # shared: truth = mean 3
    ai["f0"] = {**lab({"car": 3}), "failed": False}
    human["f1"]["kao"]["unusable"] = True
    ai["f2"]["unusable"] = True
    r = validate_ai.evaluate(ai, human)
    assert r["excluded"]["human_unusable"] == 1 and r["excluded"]["ai_unusable"] == 1
    assert r["frames_compared"] == 98 and r["decision"] == "evaluated"
    del ai["f5"]
    r2 = validate_ai.evaluate(ai, human)
    assert r2["decision"] == "incomplete" and r2["accepted_classes"] == []
    human["f6"]["kao"]["done"] = False
    assert validate_ai.evaluate(ai, human)["excluded"]["missing_human"] == 1


def test_validate_compute_end_to_end(tmp_path):
    rows = [{"frame_id": f"f{i}", "labeler": w, "group": "shared", "in_box_set": False}
            for i in range(4) for w in ("kao", "boomudm")]
    for who, cars in (("kao", [1, 2, 3, 4]), ("boomudm", [1, 2, 4, 4])):
        (tmp_path / who).mkdir()
        for i, n in enumerate(cars):
            (tmp_path / who / f"f{i}.json").write_text(json.dumps(lab({"car": n})))
    (tmp_path / "ai_codex").mkdir()
    for i in range(4):
        (tmp_path / "ai_codex" / f"f{i}.json").write_text(json.dumps({**lab({"car": i + 1}), "failed": False}))
    r = validate_ai.compute(rows, labels_dir=tmp_path)
    assert r["frames_compared"] == 4 and r["decision"] == "evaluated"
    assert r["human_human_shared"]["frames_compared"] == 4


def test_kao_solo_plan_moves_only_single_frames(plan):
    _, rows = plan
    solo = hybrid.apply_plan(rows, "kao_solo")
    assert {r["frame_id"] for r in solo} == {r["frame_id"] for r in rows}  # same 100 frames
    assert Counter(r["labeler"] for r in solo) == {"kao": 100, "boomudm": 20}
    g = Counter(r["group"] for r in solo if r["labeler"] == "kao")
    assert g == {"kao_only": 80, "shared": 20}
    shared = {r["frame_id"] for r in solo if r["group"] == "shared"}
    assert all(r["group"] == "shared" for r in solo if r["labeler"] == "boomudm")
    assert len(shared) == 20
    assert sum(r["in_box_set"] for r in solo if r["labeler"] == "kao") == 20
    assert hybrid.apply_plan(rows, "split") == rows
    with pytest.raises(ValueError):
        hybrid.apply_plan(rows, "nope")


def test_real_box_frames_flagged_in_hybrid_assignments():
    """The real human box set lives in assignments_hybrid.csv (manifest.csv's flag is the old 600-plan)."""
    from labeling.common import LABELS_DIR

    flagged = {r["frame_id"] for r in hybrid.read_assignments() if r["in_box_set"]}
    boxed = {p.stem for p in (LABELS_DIR / "kao").glob("*.json")
             if json.loads(p.read_text(encoding="utf-8")).get("boxes")}
    assert boxed, "expected Kao's box frames in labeling/labels/kao/"
    assert boxed <= flagged
