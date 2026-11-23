# A9: Does rain, road type or view distance change how far we can trust the photos and the AI?

Plan: GitHub issue #64, written and fixed on 16 Nov 2026 **before** running. All results are reported, including the empty ones. Code: `analysis/context_validity.py`. Numbers: `data/gold/analysis/context_validity.json`.

**Status: exploratory.** Small samples, mostly one human labeller (a second person counted 20 of the 100 frames; there the reference is the mean of both), rain measured at the nearest gauge (median 848 m from the camera, `gauge_dist_median_m` in the JSON), association only. We ran many comparisons without correcting for it, so we make **no significance claims**. Where two confidence intervals (CI) overlap, read it as "no clear difference", not as "the same". Every CI is a 95% camera bootstrap (cameras are resampled, not frames, 4,000 draws, fixed seed).

Rain here means the nearest gauge reported at least 0.5 mm in that camera-hour. A missing photo is not zero traffic.

## R1. Do rain hours coincide with fewer usable photos?

No AI involved. For each camera we compare the share of its 10-minute slots with a usable photo in rain hours against dry hours **of the same hour of day** (so afternoon-rain timing does not confound), then summarise over cameras. 97 of 100 cameras have at least 3 rain hours and 3 dry hours (6,500 of 62,813 slots fall in rain hours). Values are rain minus dry, in percentage points (pp).

| Slot status | Median per camera | Mean per camera (95% CI) |
|---|---|---|
| Usable (ok) | 0.0 pp | +0.4 (-0.4 to +1.3) |
| Missing | 0.0 pp | 0.0 (-0.1 to +0.1) |
| Frozen | 0.0 pp | -0.4 (-1.3 to +0.3) |
| Blank | 0.0 pp | 0.0 (0.0 to 0.0) |
| Blur | 0.0 pp | 0.0 (0.0 to 0.0) |
| Corrupt | 0.0 pp | +0.1 (0.0 to +0.2) |

Sensitivity, leaving out the shared 27 Aug 06-08h outage: usable mean +0.31 pp (CI -0.45 to +1.20); missing-share mean +0.06 pp (CI 0.01 to 0.13), a tiny difference of about 0.1 pp.

**Plain reading:** in this week we see no clear drop in usable photos during rain. The median per-camera difference is 0.0 pp and the CI of the mean includes zero. This is reassuring for the trust gate, but one week and a nearest-gauge rain flag cannot rule out a small effect.

## R2. Is the AI's motorcycle miss worse in rain, or on some road types?

The 100 human-counted frames (Kao; mean of both labellers on the 20 shared frames) against `yolo26m-640` at confidence 0.25, **daytime frames only** (55 frames, one per camera). Share = motorcycles as a percentage of visible cars, motorcycles, buses and trucks. Gap = AI share minus human share. Ratio = AI motorcycle count divided by human motorcycle count.

| Group | Frames / cameras | Human share | AI share | Gap (pp) | AI/human count |
|---|---|---|---|---|---|
| Dry | 50 / 50 | 32.0% (26.3-37.7) | 12.7% (8.2-17.9) | -19.3 (-24.6 to -14.4) | 0.29 (0.19-0.41) |
| Rain | 5 / 5 | 27.9% (14.3-33.3) | 3.2% (0.0-12.0) | -24.6 (-31.5 to -9.8) | 0.06 (0.00-0.40) |
| Primary road | 25 / 25 | 31.5% (25.1-37.4) | 6.2% (2.5-10.6) | -25.3 (-30.2 to -19.9) | 0.12 (0.05-0.20) |
| Secondary road | 22 / 22 | 30.6% (22.6-39.6) | 15.9% (8.4-24.6) | -14.7 (-21.8 to -9.0) | 0.42 (0.24-0.59) |

Other road classes have too few frames to report estimates: tertiary 6 frames / 6 cameras, trunk 2 / 2.

**Plain reading:** rain vs dry: only 5 rainy daytime frames, so the CIs overlap widely; **no clear difference**, and we cannot say anything about rain. Road type: on primary roads the AI found about 1 in 8 motorcycles, on secondary roads about 2 in 5; the CIs separate for the ratio (0.05-0.20 vs 0.24-0.59) but overlap for the share gap (-30 to -20 vs -22 to -9). Road class is confounded with view distance, traffic density and camera placement, there are only 22-25 cameras per group, and we made several comparisons, so this is a lead to test, not a finding. Both road types still show the AI far below the human count.

## R3. Do far views make the AI miss more motorcycles?

View-distance proxy: each camera's median daytime vehicle box area (px^2, from the active detector). The 98 labelled cameras with detections (`n_labelled_cameras_with_box_area` in the JSON) are split into tertiles; small boxes = far view. This uses all labelled frames as written in the plan (night included).

| Box-area tertile (px^2 range) | Frames / cameras | Human share | AI share | Gap (pp) | AI/human count |
|---|---|---|---|---|---|
| Small / far (139-394) | 34 / 33 | 24.4% | 8.9% | -15.5 (-19.9 to -10.9) | 0.23 (0.10-0.36) |
| Mid (410-761) | 33 / 33 | 35.2% | 10.7% | -24.4 (-31.6 to -17.1) | 0.22 (0.13-0.34) |
| Large / near (781-4,876) | 33 / 32 | 34.9% | 15.2% | -19.7 (-26.9 to -12.6) | 0.29 (0.15-0.47) |

Camera-level Spearman correlation between box area and the AI/human motorcycle ratio (79 of the 98 cameras; the 19 with no human-counted motorcycle have an undefined ratio and are dropped, and bootstrap draws with no variation are skipped; this handling was not in the plan and is a deviation, recorded in the JSON): rho = +0.18 (95% CI -0.04 to +0.40).

Extra check (not in the plan, labelled as a sensitivity): the same split on daytime frames only gives a ratio of 0.19, 0.23 and 0.38 for small, mid and large (CIs 0.06-0.34, 0.10-0.41, 0.19-0.59) and rho = +0.19 (CI -0.10 to +0.46) over 49 cameras.

**Plain reading:** on all labelled frames there is no consistent trend: the ratio is 0.23, 0.22, 0.29 (the largest-box tertile is highest) but all intervals overlap and the Spearman CI includes zero, so we see **no clear difference**. A monotone rise from far to near (0.19, 0.23, 0.38) appears only in the day-only sensitivity, and its intervals overlap too. The AI misses most motorcycles at every view distance; far views are not the only explanation. Note the "far" tertile also has the lowest human motorcycle share, so the gap in pp is smaller there for a mechanical reason.

## Caveats

- Exploratory, plan fixed beforehand; small n for R2 (5 rainy frames) and R3 (about 33 cameras per tertile, 1-2 frames per camera).
- Mostly one labeller (Kao): a second person counted only 20 of the 100 frames (motorcycle ICC 0.89 between the two), a coarse check.
- Rain is the nearest gauge (median 848 m away), an hourly flag at 0.5 mm; it can misclassify a camera-hour in either direction.
- Association only. Road class, view distance and lighting are tangled together (for example primary roads may also have farther views), so none of these splits isolates a cause.
- Multiple comparisons without correction; no significance claims.
- Box area comes from the same detector whose misses we study, so the proxy is weakest exactly where the detector fails (it only measures boxes it found).
- Missing, frozen, blank, blur and corrupt photos are lost observations, not zero traffic.
