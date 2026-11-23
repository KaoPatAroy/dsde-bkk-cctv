# A3c (A18): night road-visibility audit

**Status: exploratory.** The plan below was fixed on 16 Nov 2026 (issue #73) before running and was not changed after seeing results. Every result is reported, including nulls. Claim rules (CLAUDE.md) apply: this is **road visibility in snapshots**, not vehicle presence, traffic, speed or risk. The camera is the unit; association only; a missing image is not zero.

Code: `pipeline/night_visibility.py` (`python -m pipeline.night_visibility`). Outputs: `data/gold/night_visibility.parquet` (one row per camera), `data/gold/night_visibility_summary.json`, `docs/findings/figures/night_visibility.png`, `night_visibility_sheet.png` (+ `_key.json`), `docs/findings/night_visibility_eye_rank.json`.

## Question
Which cameras pass the quality gate at night but show little of the road?

## Method (as fixed)
- **Road region:** fixed lower-centre box, bottom 55 % of the frame and central 80 % of the width (rows from 45 %, columns 10 %..90 %), proportional so it applies to every frame size. The per-camera median daytime image (day 1 = 25 Aug, 10:00-13:59, `ok` slots, pixelwise median) is computed in the same box only as a day reference (`day_mean_lum`, `day_contrast`); the score does not use it. The optional hand-drawn polygon for the 20 worst cameras was **not done** (time).
- **Night frames:** `ok` slots at 19:00-20:59, all 7 days. 100/100 cameras have night frames (53-84 each, median 84).
- **Per frame in the region** (gray 0-255): mean luminance; RMS contrast = std/255; glare = fraction of pixels >= 250; black = fraction <= 20.
- **Per camera:** median of each metric over its night frames, then

  `night_visibility_score = contrast * (1 - black) * (1 - glare)`

  (RMS contrast of the road region, scaled down by the share crushed to black or blown out). Higher = more of the road visible in the snapshot.
- **Validation:** 20-frame contact sheet (10 highest and 10 lowest camera scores, each camera shown by its night frame whose own score is closest to the camera median, shuffled with a fixed seed, labelled with a letter only, key in a separate file). Spearman between camera score and eye rank.
- **Night motorcycle ratio:** Spearman at camera level between the score and the night motorcycle measure, for cameras with a human-labelled night frame (hour >= 19; human labels, mean of both labellers on the shared frames, + yolo26m-640 at conf 0.25, as in `analysis/rq1_figure.py`). **Caveat: the yolo26m-640 motorcycle counts failed the pre-registered accuracy rule (RQ1) and are not validated; the AI/human ratio and AI share below are exploratory.** Primary measure = AI/human motorcycle count ratio (pooled over the camera's labelled night frames; undefined if the human count is 0). Secondary: human motorcycle share, AI motorcycle share. Permutation p-value (10,000, fixed seed).

## Results

### Score distribution (100 cameras)
Quantiles of the camera score: min 0.060, p10 0.118, p25 0.143, median 0.167, p75 0.194, p90 0.215, max 0.242.

Black and glare fractions are small almost everywhere (camera medians: black median 0.08 %, max 19.5 % on cam 939; glare median 0.5 %, max 9.7 % on cam 1815), so the penalties move the score by at most about a quarter and the score is mostly RMS contrast. Median road-region luminance is 101 (range 61-147).

### Cameras with the lowest night visibility
| rank (lowest first) | camera | score | night frames |
|---|---|---|---|
| 1 | 370 | 0.060 | 82 |
| 2 | 371 | 0.066 | 84 |
| 3 | 576 | 0.084 | 84 |
| 4 | 126 | 0.093 | 83 |
| 5 | 1060 | 0.103 | 84 |
| 6 | 1071 | 0.105 | 84 |
| 7 | 413 | 0.108 | 84 |
| 8 | 332 | 0.114 | 84 |
| 9 | 124 | 0.115 | 83 |
| 10 | 542 | 0.118 | 84 |

Next ten: 595, 88, 1361, 1408, 36, 1589, 412, 529, 170, 913. Highest: 1078 (0.242), 939 (0.241), 206 (0.232), 158, 395, 1815, 1076, 250, 32, 137. Cam 370 is the known night lens-fog camera from the pilot (A3).

### Eye-rank validation (n = 20 frames)
**Eye rank by AI reviewer (Claude), not a human**, ranked blind to the key from `night_visibility_sheet.png` (1 = most road visible); ranks in `docs/findings/night_visibility_eye_rank.json`. **Spearman(score, eye) = 0.45, permutation p = 0.050, n = 20.** That is a moderate agreement, not a strong one. The largest disagreements: cam 1078 (highest score, ranked 18th by eye: a hazy, dim frame whose contrast comes from bright light sources), cam 939 (highest-score group; large black share), cam 124 and 332 and 542 (low score but a clearly readable road in the sheet). The score separates the two groups only weakly because contrast also rises with bright signs and headlights, which are not road. The sheet is left in the repo for a human re-check; the AI rank should be replaced by a human rank before this validation is quoted as agreement with human judgement.

### Association with the night motorcycle ratio (exploratory)
The AI motorcycle counts (yolo26m-640) failed the pre-registered accuracy rule (RQ1) and are not validated, so the AI-based measures below are exploratory only.

20 cameras have a human-labelled night frame (one frame each, so a camera's value rests on a single frame). Of these, the measure is defined for n cameras as below.

| measure | n cameras | Spearman rho | permutation p |
|---|---|---|---|
| AI / human motorcycle count ratio (primary) | 15 | 0.35 | 0.21 |
| human motorcycle share | 17 | -0.05 | 0.85 |
| AI motorcycle share | 14 | 0.33 | 0.26 |

n is small and each camera has a single labelled night frame, so these are **too small to conclude anything**; no confidence intervals are computed (only the permutation p), and none of the correlations is distinguishable from zero. They are reported as a null, not dropped. No claim that low road visibility lowers or raises the detector's motorcycle ratio.

## Limits
- Fixed box, not the real road: sky, buildings, signs and shop lights inside the box count towards contrast; roads that sit off-centre or high in the frame are missed. The polygon step was not done.
- Contrast is not road visibility alone: bright lit signs, headlights and noise raise it (see eye-rank disagreements). The score is a coarse screening number, not a calibrated measure.
- One median over 7 nights hides night-to-night variation (rain, fog on cam 370).
- Human labels cover 100 frames, 20 cameras at night, one frame each.

## Reproduce
```
python -m pipeline.night_visibility --eye docs/findings/night_visibility_eye_rank.json
```
