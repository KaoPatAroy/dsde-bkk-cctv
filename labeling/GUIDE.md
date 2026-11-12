# Labeling guide (A5 human eval set)

You are creating the ground truth we use to check how well the vehicle detector (YOLO) works on these
352x288 Bangkok CCTV frames. Your counts are the "right answer", so consistent rules matter more than speed.
Count what a careful person can **clearly see**. If you have to guess, do not count it.

## 1. What you do

| Set | Frames | What you enter | Time |
|---|---|---|---|
| Count set | 600 total (you get ~350: 250 only yours + 100 overlap shared with the other person) | number of each class | ~20 s/frame |
| Box set | ~100 of the 600 (you get ~65, marked **BOX**) | a box around every road user (counts are computed from boxes) | ~1-2 min/frame |

The 100 **OVERLAP** frames are labelled by both of us independently, so we can measure how much two
people agree. Do not discuss these frames or compare answers until both of us are finished.

## 2. Run the tool

Needs only Python 3.12+ and no installs for counting. Pre-filled boxes (non-overlap box frames, only once a
detections file exists) additionally need `polars` (`uv sync` installs it); the raw-image fallback needs `opencv`. From the repo root, after `git pull`:

```bash
python -m labeling.app --labeler boomudm      # or: --labeler kao
```

A browser tab opens at http://localhost:8077/ . The tool jumps to your first unlabelled frame.
Frames come from `labeling/frames/` (already in the repo); if that folder is missing, it falls back to the raw
images in `CCTV_IMAGES_DIR`. Everything is autosaved to `labeling/labels/<your name>/<frame>.json`.
Close the tab and come back any time; you resume where you stopped.

### Count frames (no BOX tag)

| Key | Action |
|---|---|
| `q` `w` `e` `r` `t` `y` | +1 car, motorcycle, bus, truck, person, bicycle |
| `Shift` + same key | -1 |
| or type the number / click - + | |
| `u` | toggle "unusable frame" |
| `Enter` | save and go to next |
| `b` | back one frame |
| `n` | jump to next unlabelled frame |

Bicycle is optional (do it if you have time, but the number may be left 0 consistently).

### Box frames (BOX tag)

| Key / mouse | Action |
|---|---|
| drag on the image | draw a box in the current class |
| click a box | select it (smallest box under the pointer wins) |
| `1`..`6` | class: car, motorcycle, bus, truck, person, bicycle (changes the selected box, or the next one you draw) |
| `Delete` / `x` | delete selected box |
| `Esc` | deselect |
| `Enter`, `b`, `u`, `n` | same as above |

**Pre-fill and blind frames.** If the model has already run, box frames that only **one** of us labels (no OVERLAP tag)
start with YOLO boxes (confidence >= 0.25), saved as `prefilled: true`. Correct them, do not approve them: delete wrong
boxes, fix classes, delete and redraw sloppy boxes, add everything it missed. Pre-filled boxes anchor you toward the
model's answer, which makes the model look better than it is. Judge every box against the rules below as if it
were not there. **OVERLAP box frames and all count-only frames never show model output**: both of us start from an empty
frame, so agreement is not inflated. If no detections file exists you start empty everywhere. Box frames always get
their counts from the boxes (computed by the server), so there is no separate typing.

Because of the anchoring risk, box-set metrics (P/R/F1) are reported **separately** and labelled as model-assisted
ground truth. The **500 independent count frames** (never pre-filled) are the primary accuracy measure.

## 3. Rules: what counts

**Count a road user if all of these hold:**
1. You can tell the class without guessing (zoom in your head: the tool shows the image at 2x).
2. At least **half** of it is visible (not hidden behind another vehicle, pole or the image edge).
3. It is a real object in the scene (not a reflection, poster, billboard, TV screen or toy).

Parked vs moving does not matter: a clearly visible parked car counts (we report "visible vehicles").
Tiny far-away blobs you cannot classify do **not** count, even if "something" is there.

**Class mapping** (the detector only knows these classes, so every vehicle must land in one):

| You see | Count as |
|---|---|
| sedan, SUV, taxi, hatchback | car |
| van, minivan, microbus (rot tu), pickup truck | car |
| tuk-tuk (3-wheeler) | car |
| motorcycle, scooter, motorbike taxi | motorcycle |
| city bus, coach, large bus | bus |
| songthaew (open-back passenger pickup) | truck |
| box truck, 6/10-wheeler, trailer, garbage truck, concrete mixer | truck |
| person walking, standing, sitting at a stall, on a crosswalk or footpath | person |
| bicycle (rider is not counted) | bicycle (optional) |

**Riders are NOT persons.** A motorcycle with a rider and a passenger is **1 motorcycle, 0 persons**.
Same for a rider on a bicycle. Only people who are not on a vehicle (pedestrians, vendors, people waiting) count
as `person`. People inside cars or buses are not counted.

**Night and low light:** count a vehicle only when its **body shape** is visible. Headlights or tail-lights
alone do not count. If glare or fog hides the shape, skip it.

**Unusable frame** (tick it, counts are ignored): fully black or white, colour bars/"no signal", frozen/green/
smeared image, camera pointing at nothing useful, or so blurred by rain/fog/lens that you cannot tell vehicles apart.
A normal dark-but-readable night frame is usable. An empty road is usable: enter all zeros.

## 4. Example decisions

1. **Motorcycle with rider and pillion passenger** -> motorcycle +1, person +0.
2. **Songthaew full of passengers** -> truck +1, person +0 (passengers are inside).
3. **Car half hidden behind a bus** -> if less than half of the car shows, do not count it; the bus counts.
4. **Bright dots on a dark road, no body shape** -> count nothing for them (headlights only).
5. **Parked cars in a lane at the far edge, five clear shapes and a grey smear** -> count the five, skip the smear.
6. **Billboard showing a big truck, or reflection of a bus in a shop window** -> never count.
7. **Pedestrians on the footbridge or footpath, small but each clearly a person** -> person +1 each.
8. **Cut off at the image edge** -> count if at least half is inside the frame.

**Known mismatch with the model (on purpose):** we label pickups as `car`, songthaews as `truck`, and never count
riders as persons. YOLO will often call a pickup a truck and a rider a person, so some model "false positives" are
really our class definitions. The analysis accounts for this (per-class confusion is reported, and truck/person
results are interpreted with this rule in mind); do not bend the rules to match the model.

When unsure between two classes (for example a large van vs a small truck): pick the one most people would say,
do not agonise, and move on. Consistency across 350 frames matters more than any single frame.

## 5. Save your labels to git

Labels are small files committed to the repo. Do this at the end of every labelling session (and at least daily):

```bash
git checkout -b labeling/5-labels-boomudm     # first time only; later: git checkout labeling/5-labels-boomudm
git add labeling/labels/boomudm            # your own folder only
git commit -m "labels: boomudm batch 1"
git push -u origin labeling/5-labels-boomudm
```

First time: open a Pull Request into `main` titled "Labels: boomudm" (body: how many frames done). Later pushes
update the same PR. Only touch your own `labeling/labels/<name>/` folder, so there are never merge conflicts.
Do not change `labeling/eval_set/manifest.csv`: it fixes which frames are in the study.

## 6. For the analysis (not for labelers)

* `python -m labeling.agreement` computes agreement on the 100 overlap frames (exact match, MAE, weighted kappa,
  ICC) into `labeling/eval_set/agreement.json`.
* Rain stratum in the manifest (`rain_prov`) is **provisional**: it is only date + hour windows that are probably
  rainy (28 Aug 11-16h, 29 Aug 13-18h, 31 Aug 12-17h) until rain-gauge data is joined.
* Decide the go/no-go thresholds (for example motorcycle share error, per-class F1 in daytime) **before** running
  the model on the eval set, and write them in the PR that adds the evaluation.
