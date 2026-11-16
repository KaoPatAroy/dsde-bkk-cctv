# A10 (issue #71, "A16"): Which motorcycles does the AI miss?

Plan: GitHub issue #71, written and fixed on 16 Nov 2026 **before** running. Nothing in the plan was changed after seeing results, and every result is reported, including the empty and the uninformative ones. Code: `analysis/error_taxonomy.py`. Numbers: `data/gold/analysis/error_taxonomy.json` (also lists every box). Figures: `docs/findings/figures/error_taxonomy_rates.png`, `docs/findings/figures/error_taxonomy_examples.png`.

**Status: exploratory.** 20 frames, one human labeller (Kao), 16 cameras with at least one human motorcycle box. This is a descriptive error taxonomy of these frames, **not a population estimate**. We ran many group comparisons without correcting for it, so we make **no significance claims**; overlapping intervals mean "no clear difference". This is about the AI's box-level detection of human-boxed motorcycles in single photos. It says nothing about traffic flow, speed or risk, and a missing detection is not a missing motorcycle.

## Method (as planned)

- Human boxes: Kao's 20 box frames (`done`, not `unusable`, at least one box; none were AI-prefilled). 76 human motorcycle boxes, 129 car, 3 person, 1 bicycle, 0 bus or truck.
- AI boxes: `yolo26m-640` at confidence 0.25 (the dashboard detector), clipped to the frame. 156 AI boxes in these 20 frames.
- Matching: greedy IoU at least 0.5 within class, the same rule as `eval_detector.match_greedy` (the helper `match_flags` returns per-box flags; a test checks it agrees with `match_greedy`). A human motorcycle box is **found** if it matches an AI motorcycle box, **found as another class** if it matches only an AI box of another class (checked per class), otherwise **missed entirely**.
- Per box: area and height (px), normalised centre, lighting band of the frame (dawn before 07h, day 07-17h, dusk 17-19h, night from 19h), and an occlusion proxy (IoU above 0.1 with any other human box). Size tertiles are cut on area over all 76 boxes (cut points 364.5 and 698.8 px²); position thirds are on the vertical centre.
- Intervals: 95% percentile camera bootstrap (cameras resampled, 4,000 draws, seed 20261116). With one camera in a group no interval is given (null).

## Results

Overall, **6 of 76 human motorcycle boxes (7.9%, CI 2.7 to 17.7, 16 cameras) are found as motorcycles**. Another 6 (7.9%) are matched only by an AI box of another class (4 person, 2 car), and 64 (84.2%, CI 69.0 to 93.8) get no matching AI box at all. Among the 70 misses, 8.6% (6 boxes, CI 1.4 to 19.6, 15 cameras) were found as another class. The AI drew only 12 motorcycle boxes in these frames; 6 of them matched a human box.

Found rate (as motorcycle) by group. "Any class" counts a box as found if it matches an AI box of any class.

| Group | Boxes | Cameras | Found as motorcycle | 95% CI | Found as any class (95% CI) |
|---|---|---|---|---|---|
| Size: small (up to 364 px²) | 26 | 10 | 3.8% | 0.0 to 16.7 | 15.4% (3.6 to 35.7) |
| Size: medium | 25 | 7 | 8.0% | 0.0 to 33.3 | 16.0% (4.3 to 46.2) |
| Size: large (above 699 px²) | 25 | 9 | 12.0% | 0.0 to 22.7 | 16.0% (3.3 to 31.8) |
| Light: day | 33 | 9 | 12.1% | 3.6 to 27.8 | 18.2% (7.4 to 40.0) |
| Light: dusk | 17 | 3 | 5.9% | 0.0 to 8.3 | 29.4% (0.0 to 33.3) |
| Light: night | 24 | 3 | 0.0% | 0.0 to 0.0 | 0.0% (0.0 to 0.0) |
| Light: dawn | 2 | 1 | 50.0% | no interval (1 camera) | 50.0% (no interval) |
| Position: top third | 20 | 10 | 5.0% | 0.0 to 20.0 | 10.0% (0.0 to 30.0) |
| Position: middle third | 29 | 12 | 3.4% | 0.0 to 12.5 | 13.8% (0.0 to 34.6) |
| Position: bottom third | 27 | 8 | 14.8% | 4.4 to 50.0 | 22.2% (5.6 to 54.5) |
| Not occluded | 72 | 16 | 6.9% | 2.0 to 15.9 | 15.3% (5.3 to 29.8) |
| Occluded (IoU above 0.1 with another human box) | 4 | 2 | 25.0% | 0.0 to 100.0 | 25.0% (0.0 to 100.0) |

Group sizes overlap within each grouping but each grouping partitions all 76 boxes.

## Plain reading

- The AI finds very few of these motorcycles at the box level (about 1 in 13) and almost none of the misses are "right object, wrong label" (about 1 in 12 misses). The dominant failure is that there is no detection at all.

**Why this is not "1 in 4".** The project headline says the AI finds about 1 in 4 motorcycles by count (AI count / human count over all 100 labelled frames, CI 18 to 34%). That is a different measure from the 1-in-13 box-level rate here. (1) Box level needs an AI motorcycle box overlapping a human box at IoU 0.5 or more, and covers only these 20 box frames: 6 of 76 matched (7.9%). On the same frames the plain count ratio is 12 AI motorcycle boxes / 76 human = 15.8% (`count_ratio_these_frames` in the JSON). (2) The headline count ratio compares totals over 100 frames and does not require the AI box to be on the human's motorcycle, so it is always at least the box-level rate. Neither replaces the other; the headline stays "about 1 in 4 by count".
- Found rate rises a little with box size (4% small, 8% medium, 12% large), but the intervals overlap heavily and even large boxes are mostly missed. We see no clear size effect.
- Night is the one group at zero (0 of 24), and day is highest of the three large groups (12%); but night is 3 cameras and 22 of its 24 boxes are one camera (112), a crowded scene with 22 human motorcycle boxes in one frame. Light and scene are tangled, so we cannot separate them with these data. Dusk has the most "found as another class" cases (4 of 17).
- Bottom-third boxes are found more often (15%) than top or middle (3 to 5%), consistent with nearer, bigger objects, but again the intervals overlap. Occlusion: only 4 boxes are flagged occluded, so there is nothing to say (CI 0 to 100); the proxy likely under-counts because the labeller boxed visible riders.
- Contact sheet: the missed examples are dominated by dense night scenes and small distant riders; the found examples are mostly isolated riders in daylight. This is a visual impression from 12 random misses and all 6 found, not a measurement.

## Limits

20 frames, one labeller, boxes on 352x288 images, 16 cameras, one camera contributing 29% of boxes (the camera bootstrap accounts for this, which is why intervals are wide). The groups were fixed in advance, but we looked at all of them and the sample is far too small for any of the contrasts to be confirmed. These results describe where the dashboard detector fails in these frames; they do not estimate a miss rate for the city, the week or any other camera.
