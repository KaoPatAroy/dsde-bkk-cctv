# Labeling

Ground truth for YOLO validation, **hybrid design**: an AI labeler counts all 600 manifest frames and two humans
blind-label only 100 of them to measure the AI labeler. Rules and how-to for humans: [GUIDE.md](GUIDE.md).

* **AI labeler** (`ai_label.py`, OpenAI Codex CLI; prompt in `ai_prompt.md`, versioned): counts all 600 frames.
  Inputs are the full frame and four overlapping tiles, upscaled x3. Results are cached in `labels/ai_codex/`.
* **Real box set:** `eval_set/assignments_hybrid.csv` (`in_box_set`, 20 frames). The `in_box_set_600plan` column of `manifest.csv` is the original 600-frame plan, kept for reference only.
* **Human 100** (`hybrid.py` -> `eval_set/assignments_hybrid.csv`): 40 Kao-only + 40 Boomudm-only + 20 shared;
  active plan `kao_solo`: Kao labels all 100 (~35 min), Boomudm only the 20 shared (optional, ~7 min). Stratified over day / night / dusk / dawn / rain_prov and spread over cameras;
  20 of the 100 are blind box frames (8 / 8 / 4), the rest count-only. Frames come from the existing manifest.
* **Validation** (`validate_ai.py` -> `eval_set/ai_validation.json`): AI vs human on the 100 frames with a pre-registered
  rule (ICC >= 0.9 and |share bias| <= 2 pp per vehicle class; motorcycle must pass for motorcycle claims; rule text in
  the module docstring and on issue #6). AI labels are used for detector scoring only for accepted classes; otherwise
  only the 100 human frames are used.

**Caveats (state them in the report).**
* AI labels are disclosed as AI labels. The **human 100 are the ground truth**; AI labels extend coverage only if validated.
* Humans never see YOLO output or AI labels (no pre-fill anywhere), so neither anchors the human labels.
* Box-set precision/recall comes **only from the 20 human box frames** (small: wide intervals, report counts).
* The Codex model can change between runs; `labels/ai_codex/*.json` records model, CLI version and prompt version.
* Human-human agreement is measured on the 20 shared frames only (a coarse estimate).
* `rain_prov` is a provisional date+hour stratum until rain-gauge data is joined.

| Path | What |
|---|---|
| `sample.py` | stratified sampling -> `eval_set/manifest.csv` (the 600 frames; deterministic, seed in file) |
| `hybrid.py` | hybrid human split -> `eval_set/assignments_hybrid.csv` (deterministic) |
| `export_frames.py` | copy manifest frames as JPEG into `frames/` (needs raw images) |
| `app/` | local labeling tool: `python -m labeling.app --labeler <name> [--plan hybrid\|full]` (hybrid is the default) |
| `ai_label.py` | Codex labeler: `python -m labeling.ai_label [--dry-run] [--limit N] [--frames a,b] [--concurrency 1-3]` |
| `validate_ai.py` | AI vs human metrics + pass rule -> `eval_set/ai_validation.json` |
| `agreement.py` | inter-annotator agreement (old full plan; `validate_ai` also reports the 20 shared frames) |
| `labels/<name>/<frame_id>.json` | human labels (committed); `labels/ai_codex/` AI labels |

Regenerate: `python -m pipeline.ingest && python -m pipeline.quality && python -m labeling.sample`,
then `python -m labeling.export_frames` and `python -m labeling.hybrid`.
