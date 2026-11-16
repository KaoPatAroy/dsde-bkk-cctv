# RQ1: Can off-the-shelf AI count Bangkok's road users from these CCTV snapshots?

**Status: FINAL** (pre-registered check, 16 Nov 2026). One part is exploratory and is marked as such.

**Question (PROPOSAL A4):** How accurate is the vehicle detector per class at 352×288, by day vs night?

**Short answer: not well enough to trust, especially for motorcycles.** No detector passed the accuracy
rule we fixed *before* any label existed. The detector behind the current dashboard shows motorcycles as
**12% of visible vehicles, while people counted 32%** on the same 100 frames (gap −20 pp, 95% CI −24 to
−16). By count it finds about **1 in 4** of the motorcycles people counted (25%, CI 18–34%), and at night about
**1 in 20** (5%, CI 0–12%). These are pilot numbers for this detector, these cameras and this week.

![RQ1 figure](figures/rq1_moto_gap.png)

*Motorcycle share of visible vehicles on the 100 human-labelled frames: human count vs the detector the
dashboard uses (yolo26m, conf 0.25). Rebuild: `python -m analysis.rq1_figure` (also writes the bootstrap
intervals to `data/gold/eval/rq1_bootstrap.json`).*

## How we checked (set up before any label existed)

- **Reference:** 100 frames from the 600-frame evaluation sample, labelled blind by one person (Kao).
  The labeller saw no AI output: 80 frames are count-only and 20 have drawn boxes. Time of day:
  day 55, dusk 15, night 20, dawn 10.
- **Labelling rules** (`labeling/GUIDE.md`): count only what is clearly visible and at least half shown.
  Riders don't count as persons. Pickups, vans and tuk-tuks count as **car**.
- **Pass rule** (issue #6, fixed 12 Nov). A vehicle class is usable only if, on **daytime** frames:
  - its share among visible vehicles is within **±5 percentage points** of the human share, AND
  - the per-frame count error (MAE) is **≤ 30%** of the mean human count.
- **No peeking:** the frames are split 50/50 into TUNE and TEST. The detector config and confidence
  threshold are chosen on TUNE; the verdict uses TEST only.
- **Six detectors compared:** yolo26m (baseline), yolo26m with 2×2 tiling, yolo26x, RT-DETR-l, RT-DETR-x,
  and yolo26m fine-tuned on VisDrone (an aerial/drone dataset).

## Result 1: no detector meets the rule (pre-registered verdict)

On TEST daytime frames, **no detector passes for any vehicle class** (`selected = false` in
`data/gold/eval/model_eval.json`; full detail in `docs/reports/A6_eval_detector.md`).

As a robustness check (after the fact, not the verdict), we looked at each detector at **its own best
threshold for motorcycles alone**. None passes even then:

| Detector family | Best motorcycle result | Why it fails |
|---|---|---|
| YOLO (yolo26m, tiled, yolo26x, VisDrone) | share 13 to 20 pp **too low** | misses small, distant and dark motorcycles |
| RT-DETR (l, x) | share about 6 pp too low, but count error 250 to 460% | many false detections |

## Result 2: how far off the dashboard numbers are

The detector behind the current dashboard (yolo26m, conf 0.25) compared with the human counts on the
same frames:

| Time of day | Frames | Motorcycles per frame (human / AI) | Motorcycle share (human / AI) |
|---|---|---|---|
| Day | 55 | 3.67 / 1.02 | 32.0% / 12.0% |
| Dusk | 15 | 2.13 / 0.53 | 24.1% / 8.2% |
| Night | 20 | 3.20 / 0.15 | 32.2% / 3.8% |
| Dawn | 10 | 3.60 / 1.70 | 40.9% / 21.8% |
| **All** | **100** | **3.34 / 0.84** | **31.7% / 11.7%** |

**Uncertainty (camera-level bootstrap, 4,000 resamples of cameras, 95% percentile intervals):**

| Time of day | Cameras | Human share | AI share | Gap (AI − human) | AI finds this share of the motorcycles people counted |
|---|---|---|---|---|---|
| Day | 55 | 32.0% (26.9–37.3) | 12.0% (7.7–16.9) | −19.9 pp (−25.0 to −15.2) | 28% (18–39%) |
| Dusk | 15 | 24.1% (10.7–35.3) | 8.2% (1.4–15.8) | −15.9 pp (−24.9 to −5.3) | 25% (8–50%) |
| Night | 20 | 32.2% (22.0–41.4) | 3.8% (0.0–8.1) | −28.4 pp (−38.0 to −18.6) | 5% (0–12%) |
| Dawn | 10 | 40.9% (19.6–60.8) | 21.8% (12.3–30.6) | −19.1 pp (−32.6 to −4.0) | 47% (29–89%) |
| **All** | **98** | **31.7% (27.3–36.3)** | **11.7% (8.3–15.3)** | **−20.1 pp (−24.2 to −16.1)** | **25% (18–34%)** |

The gap excludes zero in every time band. Cameras, not frames, are resampled, so the intervals reflect
camera-to-camera variation (most cameras contribute one labelled frame).

The pickup = car rule does **not** affect the motorcycle share: counting the detector's "trucks" as cars moves
vehicles between car and truck but leaves the vehicle total, and so the motorcycle share, unchanged.

Cars are closer: 6.96 vs 5.29 per frame. The detector also reports "trucks" (10% of its vehicles)
where people recorded almost none (2 trucks in 100 frames). Most of these are pickups, which our rules
count as cars, so part of the car/truck gap is a definition difference, not only a detection error.

## Result 3: an AI labeller does not replace people either (pre-registered)

We also asked a vision language model (OpenAI Codex CLI, `gpt-6-luna`, reasoning effort high) to count
all 600 frames, hoping to use it instead of more human labels. On the 80 frames compared, it agreed too
weakly with the human counts: ICC 0.72 to 0.76, where 0.9 was required, and the motorcycle share was
3.1 pp off, where 2 pp was the limit. Its labels were therefore not used (`labeling/eval_set/ai_validation.json`).

## Result 4 (EXPLORATORY): a simple correction fixes the overall share, not the counts

Not pre-registered (`analysis/calibrate_detector.py`, `docs/reports/A6c_calibration_exploratory.md`).
The correction is fitted on TUNE daytime frames only: count detector "truck" as car, one threshold per
class, and one scale factor per class. It is then checked on 24 unseen TEST daytime frames:

- **Overall motorcycle share** comes within ±5 pp of the human share for 5 of the 6 detectors.
- **Per-frame motorcycle counts** stay off by 49 to 76% (rule: ≤ 30%).
- **Car** passes for 3 detectors.

So a correction could make **pooled** shares usable, but with 24 test frames this is a lead to test on
new labels, not a validated measurement. The pre-registered verdict stands.

## Result 5 (EXPLORATORY): upscaling and newer detectors do not fix it

Plan and pass rule were written in issue #49 *before* running (`docs/reports/A6d_resolution_and_open_vocab.md`).
Five more setups were tested the same way: Lanczos ×2 upscaling with yolo26m and yolo26x at 1280 px, learned 4×
super-resolution (Real-ESRGAN) with yolo26m, and two open-vocabulary detectors (YOLO-World, OWLv2).

- **No setup passes for motorcycles**, uncalibrated or calibrated.
- Upscaling gave **no improvement** (calibrated motorcycle share −8 to −11 pp vs −1 to −6 pp at normal size).
- OWLv2 came closest after calibration (share −0.8 pp, but count error 36% vs the 30% limit); car passes for it.
- Caveats: some uncalibrated rows are uninformative because the fixed threshold grid does not suit these models'
  score ranges, and the calibrated motorcycle threshold sits at the 0.10 floor for most setups.

So the problem is not only low resolution: the tested detectors miss or mis-count Bangkok motorcycles in these
snapshots either way.

## Result 6 (EXPLORATORY): where the AI misses most

Plan fixed in issue #64 before running (`docs/reports/A9_context_validity.md`), daytime frames:
- **Road type (a lead, not a finding):** on primary roads the AI finds 13% of the motorcycles people counted
  (95% CI 5–21%), on secondary roads 42% (24–60%). The share gaps overlap (−26 vs −15 pp). Road type goes together
  with view distance, traffic density and camera placement, and each group has only ~22–25 cameras.
- **Rain:** only 5 rainy daytime frames, so we can't judge whether the AI misses more in rain.
- **View distance** (median box size per camera): no consistent trend; the AI misses most motorcycles at every
  distance.

## What this means

1. **On these 100 frames, the tested off-the-shelf detector finds about 1 in 4 of the motorcycles a person
   counts** (share 12% vs 32%), and night is far worse (about 1 in 20). Counts from this setup would understate
   motorcycles at these cameras; how far this holds for other cameras, seasons or detectors is not tested.
2. The vehicle-mix results built on the detector (street types, rain effect, RQ2 to RQ4) are **detector
   output, not validated measurements**. For example, the within-camera rain effect (−2.2 pp) is much
   smaller than the detector's own motorcycle error (about −20 pp), so it cannot be read as a real change.
3. The "count here next" list (RQ5) becomes more useful: where AI counts cannot be trusted, manual counts
   are needed, and the list says where to start.

## Limits

- One labeller. Human-human agreement is not measured: the second labeller's 20 shared frames were not done.
- 100 frames, and only 24 TEST daytime frames for the verdict. These numbers are pilot-scale.
- The camera set is not a citywide sample: our 100 cameras cover 20 of Bangkok's 44 districts in the BMA camera list,
  and 83% of them sit in commercial areas (LDD land use), so residential streets are barely represented.
- Results hold for these cameras, this resolution (mostly 352×288) and one week (25 to 31 Aug 2026).
  Higher-resolution feeds or detectors trained on Thai traffic may do better.
