# Labeling

Human eval set for YOLO validation: 600 count frames (per-class counts), 100 of them with boxes,
100 labelled by both teammates (agreement). Rules and how-to: [GUIDE.md](GUIDE.md).

**Anchoring note.** Box frames labelled by one person are pre-filled from YOLO (when a detections file exists), which
biases P/R/F1 toward the model; overlap box frames and count frames are never pre-filled. Box-set metrics are
therefore reported separately, and the 500 independent count frames are the primary accuracy measure.

| Path | What |
|---|---|
| `sample.py` | stratified sampling -> `eval_set/manifest.csv` (deterministic, seed in file) |
| `export_frames.py` | copy manifest frames as JPEG into `frames/` (needs raw images) |
| `app/` | local labeling tool: `python -m labeling.app --labeler <name>` |
| `agreement.py` | inter-annotator agreement -> `eval_set/agreement.json` |
| `labels/<name>/<frame_id>.json` | labels (committed) |

Regenerate: `python -m pipeline.ingest && python -m pipeline.quality && python -m labeling.sample`
then `python -m labeling.export_frames`.
