"""AI labeler: counts road users on every manifest frame with the OpenAI Codex CLI.

A different model family from YOLO (the detector under test) and from Claude (which wrote the code).
Humans blind-label only 100 frames to measure this labeler (``validate_ai.py``); its labels are used for
detector scoring only if they pass the pre-registered agreement check.

    python -m labeling.ai_label --dry-run --limit 2     # print the exact command, run nothing
    python -m labeling.ai_label --limit 5               # real run (needs `codex` logged in)
    python -m labeling.ai_label --frames id1,id2 --concurrency 2
    python -m labeling.ai_label --model gpt-6-luna --effort high --limit 5

All 600 frames must use ONE model + reasoning effort (humans validate that one setting); the run refuses
to mix settings with labels already in ``labeling/labels/ai_codex/``.

For each frame, ``data/cache/ai_label/inputs/<frame_id>/`` gets the full frame upscaled x3 (Lanczos)
plus a 2x2 grid of overlapping tiles (~20% overlap) upscaled x3. ``codex exec`` is called
non-interactively (read-only sandbox, ephemeral session, working dir = that folder, prompt on stdin) and
its last message must be ONE JSON object. Results are cached, one file per frame, in
``labeling/labels/ai_codex/<frame_id>.json`` (re-running skips frames already done; failed frames are
retried and keep their raw output).
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

from labeling.common import CLASSES, FRAMES_DIR, LABELING, LABELS_DIR, ROOT, read_manifest

PROMPT_PATH = LABELING / "ai_prompt.md"
AI_LABELS_DIR = LABELS_DIR / "ai_codex"
INPUTS_DIR = ROOT / "data" / "cache" / "ai_label" / "inputs"
SCALE = 3
TILE_OVERLAP = 0.20  # fraction of a tile's side shared with its neighbour
TILE_NAMES = ("tile_tl", "tile_tr", "tile_bl", "tile_br")
RAW_MAX = 4000
KEYS = (*CLASSES, "unusable", "notes")

# runner(cmd, prompt, timeout_s, out_path) -> last message text. Raises on non-zero exit / timeout.
Runner = Callable[[list[str], str, int, Path], str]


def load_prompt(path: Path = PROMPT_PATH) -> tuple[str, str]:
    """(prompt text without the version comment, prompt_version)."""
    text = path.read_text(encoding="utf-8")
    m = re.search(r"<!--\s*prompt_version:\s*([\w.\-]+)\s*-->", text)
    if not m:
        raise ValueError(f"{path} has no '<!-- prompt_version: X -->' line")
    return text.replace(m.group(0), "", 1).strip() + "\n", m.group(1)


def tile_boxes(w: int, h: int, overlap: float = TILE_OVERLAP) -> list[tuple[int, int, int, int]]:
    """2x2 tiles (left, top, right, bottom), TL TR BL BR; neighbours share ``overlap`` of a tile side."""
    tw, th = round(w / (2 - overlap)), round(h / (2 - overlap))
    return [(x, y, x + tw, y + th) for y in (0, h - th) for x in (0, w - tw)]


def prepare_inputs(frame_id: str, frames_dir: Path = FRAMES_DIR,
                   inputs_dir: Path = INPUTS_DIR) -> list[Path]:
    """Write full.png + 4 tile PNGs (all x3, Lanczos) and return their paths in prompt order."""
    from PIL import Image

    src = frames_dir / f"{frame_id}.jpg"
    out_dir = inputs_dir / frame_id
    out_dir.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im = im.convert("RGB")
        w, h = im.size
        jobs = [("full", im)] + [
            (n, im.crop(b)) for n, b in zip(TILE_NAMES, tile_boxes(w, h), strict=True)]
        paths = []
        for name, img in jobs:
            p = out_dir / f"{name}.png"
            if not p.exists():
                img.resize((img.width * SCALE, img.height * SCALE), Image.LANCZOS).save(p)
            paths.append(p.resolve())
    return paths


def build_command(images: list[Path], out_path: Path, workdir: Path, model: str | None = None,
                  binary: str = "codex", effort: str | None = None) -> list[str]:
    """The ``codex exec`` command. The prompt is NOT an argument: it goes on stdin (``-i`` is greedy)."""
    cmd = [binary, "exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral",
           "--color", "never", "-C", str(workdir), "-o", str(out_path)]
    if model:
        cmd += ["-m", model]
    if effort:
        cmd += ["-c", f'model_reasoning_effort="{effort}"']
    for img in images:
        cmd += ["-i", str(img)]
    return cmd


def parse_reply(text: str) -> dict:
    """Strictly parse the model's reply into validated fields. Raises ValueError otherwise.

    Accepts exactly one JSON object (an optional ```json fence around it is tolerated); every class
    count must be a non-negative integer (bool is rejected), ``unusable`` a bool, ``notes`` a string.
    """
    t = text.strip()
    m = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", t, flags=re.DOTALL)
    if m:
        t = m.group(1)
    try:
        obj = json.loads(t)
    except json.JSONDecodeError as e:
        raise ValueError(f"not valid JSON: {e}") from e
    if not isinstance(obj, dict):
        raise ValueError("reply is not a JSON object")  # noqa: TRY004
    missing, extra = [k for k in KEYS if k not in obj], [k for k in obj if k not in KEYS]
    if missing or extra:
        raise ValueError(f"keys missing {missing} / unexpected {extra}")
    counts = {}
    for c in CLASSES:
        v = obj[c]
        if isinstance(v, bool) or not isinstance(v, int) or not 0 <= v <= 999:
            raise ValueError(f"{c} must be an integer 0..999, got {v!r}")
        counts[c] = v
    if not isinstance(obj["unusable"], bool):
        raise ValueError("unusable must be a boolean")  # noqa: TRY004
    if not isinstance(obj["notes"], str):
        raise ValueError("notes must be a string")  # noqa: TRY004
    return {"counts": counts, "unusable": obj["unusable"], "notes": obj["notes"][:500]}


def cache_path(frame_id: str, labels_dir: Path = AI_LABELS_DIR) -> Path:
    return labels_dir / f"{frame_id}.json"


def is_done(frame_id: str, labels_dir: Path = AI_LABELS_DIR) -> bool:
    p = cache_path(frame_id, labels_dir)
    if not p.exists():
        return False
    try:
        return not json.loads(p.read_text(encoding="utf-8")).get("failed")
    except (OSError, ValueError):
        return False


def _write_json(p: Path, obj: dict) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(p)


def subprocess_runner(cmd: list[str], prompt: str, timeout: int, out_path: Path) -> str:
    """Real runner: run codex with the prompt on stdin and return the last-message file's text."""
    exe = shutil.which(cmd[0])
    if exe is None:
        raise RuntimeError(f"'{cmd[0]}' not found on PATH")
    out_path.unlink(missing_ok=True)
    r = subprocess.run([exe, *cmd[1:]], input=prompt, capture_output=True, text=True,
                       encoding="utf-8", timeout=timeout, check=False)
    if r.returncode != 0:
        raise RuntimeError(f"codex exit {r.returncode}: {(r.stderr or r.stdout)[-500:]}")
    if not out_path.exists():
        raise RuntimeError("codex wrote no last-message file")
    return out_path.read_text(encoding="utf-8")


def cli_version(binary: str = "codex") -> str:
    exe = shutil.which(binary)
    if exe is None:
        return "unknown"
    try:
        r = subprocess.run([exe, "--version"], capture_output=True, text=True, timeout=30, check=False)
        return r.stdout.strip() or "unknown"
    except (OSError, subprocess.SubprocessError):
        return "unknown"


def label_frame(frame_id: str, runner: Runner, *, prompt: str, prompt_version: str,
                model: str | None = None, effort: str | None = None, version: str = "unknown",
                retries: int = 2,
                timeout: int = 300, frames_dir: Path = FRAMES_DIR, inputs_dir: Path = INPUTS_DIR,
                labels_dir: Path = AI_LABELS_DIR) -> dict:
    """Label one frame (1 try + ``retries``), write and return the cache record."""
    images = prepare_inputs(frame_id, frames_dir, inputs_dir)
    workdir = inputs_dir / frame_id
    base = {"frame_id": frame_id, "model": model or "codex-default",
            "reasoning_effort": effort or "codex-default", "cli_version": version,
            "prompt_version": prompt_version}
    raw, err = "", ""
    for _ in range(retries + 1):
        with tempfile.TemporaryDirectory() as td:
            out_path = Path(td) / "last_message.txt"
            cmd = build_command(images, out_path, workdir, model, effort=effort)
            try:
                raw = runner(cmd, prompt, timeout, out_path)
                rec = {**base, **parse_reply(raw), "failed": False,
                       "raw_text": raw[:RAW_MAX], "timestamp": datetime.now().isoformat(timespec="seconds")}
                _write_json(cache_path(frame_id, labels_dir), rec)
                return rec
            except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as e:
                err = f"{type(e).__name__}: {e}"
    rec = {**base, "failed": True, "error": err[:1000], "counts": None, "unusable": None,
           "notes": "", "raw_text": raw[:RAW_MAX], "timestamp": datetime.now().isoformat(timespec="seconds")}
    _write_json(cache_path(frame_id, labels_dir), rec)
    return rec


def existing_settings(labels_dir: Path = AI_LABELS_DIR) -> set[tuple[str, str, str]]:
    """(model, reasoning_effort, prompt_version) of the successful labels already on disk."""
    out = set()
    for p in labels_dir.glob("*.json"):
        try:
            r = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not r.get("failed"):
            out.add((r.get("model", "codex-default"), r.get("reasoning_effort", "codex-default"),
                     r.get("prompt_version", "?")))
    return out


def select_frames(manifest_ids: list[str], frames: str | None, limit: int | None,
                  labels_dir: Path = AI_LABELS_DIR) -> list[str]:
    ids = [f for f in frames.split(",") if f] if frames else list(manifest_ids)
    unknown = [f for f in ids if f not in set(manifest_ids)]
    if unknown:
        raise SystemExit(f"frames not in manifest: {unknown[:5]}")
    ids = [f for f in ids if not is_done(f, labels_dir)]
    return ids[:limit] if limit else ids


def main(argv: list[str] | None = None, runner: Runner = subprocess_runner) -> int:
    ap = argparse.ArgumentParser(description="Count road users on manifest frames with Codex CLI")
    ap.add_argument("--limit", type=int, help="label at most N not-yet-done frames")
    ap.add_argument("--frames", help="comma-separated frame ids (default: whole manifest)")
    ap.add_argument("--dry-run", action="store_true", help="print the exact command, run nothing")
    ap.add_argument("--concurrency", type=int, default=1, choices=(1, 2, 3))
    ap.add_argument("--model", help="pass -m MODEL to codex (default: your Codex default)")
    ap.add_argument("--effort", choices=("low", "medium", "high", "xhigh"),
                    help="model_reasoning_effort for codex (default: your Codex default)")
    ap.add_argument("--timeout", type=int, default=300, help="seconds per call")
    ap.add_argument("--retries", type=int, default=2)
    a = ap.parse_args(argv)

    ids = select_frames([r["frame_id"] for r in read_manifest()], a.frames, a.limit)
    prompt, pv = load_prompt()
    want = (a.model or "codex-default", a.effort or "codex-default", pv)
    have = existing_settings()
    if have - {want}:
        raise SystemExit(f"labels on disk use {sorted(have)}, this run would use {want}: all frames "
                         "must share one setting (move the old labels away to start over)")
    if a.dry_run:
        print(f"[dry-run] {len(ids)} frame(s) to label; prompt_version={pv}; nothing is run")
        for fid in ids:
            imgs = prepare_inputs(fid)
            cmd = build_command(imgs, INPUTS_DIR / fid / "last_message.txt", INPUTS_DIR / fid, a.model,
                                effort=a.effort)
            print(f"\n# {fid}: prompt ({len(prompt)} chars from {PROMPT_PATH.name}) is piped on stdin")
            print(" ".join(f'"{c}"' if " " in c else c for c in cmd))
        return 0
    version = cli_version()
    print(f"labeling {len(ids)} frame(s), codex {version}, model {want[0]}, effort {want[1]}, "
          f"prompt v{pv}, concurrency {a.concurrency}")

    def one(fid: str) -> dict:
        return label_frame(fid, runner, prompt=prompt, prompt_version=pv, model=a.model,
                           effort=a.effort, version=version, retries=a.retries, timeout=a.timeout)

    n_ok = n_fail = 0
    with ThreadPoolExecutor(a.concurrency) as ex:
        for fid, rec in zip(ids, ex.map(one, ids), strict=True):
            ok = not rec["failed"]
            n_ok, n_fail = n_ok + ok, n_fail + (not ok)
            print(f"{fid}: {'ok ' + str(rec['counts']) if ok else 'FAILED ' + rec['error'][:120]}")
    print(f"done: {n_ok} ok, {n_fail} failed -> {AI_LABELS_DIR}")
    return 1 if n_fail else 0


if __name__ == "__main__":
    sys.exit(main())
