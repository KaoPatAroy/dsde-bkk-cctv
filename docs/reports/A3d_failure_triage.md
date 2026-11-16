# A3d: shared (network) vs single-camera failures (issue #74, A19)

**Status: exploratory.** The plan was fixed on 16 Nov 2026 before running and was not changed after seeing
results. Every result is reported, including the ones that are awkward. Association only; the camera is the
unit; a missing or blank picture is not zero traffic; nothing here is flow, speed or risk.

Question: how much of the photo loss comes from network-wide events, and how much from individual cameras?
Use: an ops triage rule, i.e. call the network team or check individual cameras (causes are not observed).

Code `pipeline/failure_triage.py`, output `data/gold/failure_triage.json`, figure
`docs/findings/figures/failure_triage.png`, test `tests/test_failure_triage.py`.
Run: `python -m uv run python -m pipeline.failure_triage --data-root data --out data/gold/failure_triage.json --figure docs/findings/figures/failure_triage.png`

## Plan (fixed)

- Data: `data/bronze/frame_quality.parquet` (62,813 expected slots, 100 cameras).
- A slot is **lost** if its status is not `ok`. That means `missing`, `blank`, `corrupt`, `frozen` and `blur`.
- Slot times have second-level jitter (06:10:12, 06:21:00 ...), so `ts` is floored to 10-minute bins.
  Cameras with an expected slot in a bin = cameras that have a row in that bin.
- **Network event** = a bin where at least 20 % of those cameras are lost. Adjacent event bins are merged into
  one event (start = first bin start, end = last bin end). Sensitivity at 10 % and 30 %.
- A lost slot is **shared** if its bin is an event bin, otherwise **camera-specific**.
- No minimum number of cameras per bin was added (the plan has none). One bin has only 3 cameras; see the
  10 % row.

## Results

2,605 of 62,813 slots are lost (4.1 %). 637 bins; median 100 cameras per bin (min 3). Median share of cameras
lost per bin is 1 %, 90th percentile 2 %, maximum 100 %.

| Threshold | Event bins | Events | Lost shared | Lost camera-specific | Share shared |
|---|---|---|---|---|---|
| 10 % | 28 | 8 | 2,021 | 584 | 77.6 % |
| **20 % (plan)** | 22 | 6 | 1,947 | 658 | **74.7 %** |
| 30 % | 22 | 6 | 1,947 | 658 | 74.7 % |

20 % and 30 % give identical results: no bin has a lost share between 20 % and 30 %. The loss share per bin is
either a few percent or far above 30 %, so the event definition is not sensitive in that range. At 10 % two more
small events appear (25 Aug 07:10 with 76 cameras expected, 10 of them lost = 13.2 %; 28 Aug 13:10-13:40, 12 cameras,
all `frozen`). These are not network events by any reasonable reading, so 10 % is too low to separate network
from camera problems.

### Lost slots by status x shared / specific (20 %)

| Status | Shared | Camera-specific | Total |
|---|---|---|---|
| missing | 1,453 | 41 | 1,494 |
| blank | 477 | 60 | 537 |
| frozen | 17 | 536 | 553 |
| corrupt | 0 | 19 | 19 |
| blur | 0 | 2 | 2 |
| **Total** | **1,947** | **658** | **2,605** |

Missing and blank are almost entirely shared (97 % and 89 %). Frozen, corrupt and blur are camera-specific under
this timing rule; the cause is unknown (frozen: 97 % specific). The 10 % and 30 % tables are in the JSON.

### Network events at 20 % (Asia/Bangkok local time)

| Start | End | Cameras affected | Lost slots | Peak share | Status of lost slots |
|---|---|---|---|---|---|
| 26 Aug 07:40 | 07:50 | 100 | 100 | 100 % | 100 blank |
| **27 Aug 06:00** | **08:50** | 100 | 1,573 | 100 % | 1,453 missing, 104 blank, 16 frozen |
| 28 Aug 07:50 | 08:00 | 100 | 100 | 100 % | 100 blank |
| 29 Aug 07:50 | 08:00 | 55 | 55 | 92 % | 55 blank |
| 30 Aug 08:40 | 08:50 | 74 | 74 | 74 % | 73 blank, 1 frozen |
| 31 Aug 07:20 | 07:30 | 45 | 45 | 45 % | 45 blank |

Sanity check passed: the known 27 Aug shared outage appears as one event from the first bin of the day
(06:00) to 08:50, covering 100 cameras and 81 % of all shared lost slots (1,573 of 1,947).

Surprise: every other event is a short, one-bin spike of `blank` (all-white) frames at about 07:20-08:50, on
five different days, hitting 45-100 cameras at once. So all-white frames are not only a per-camera fault;
they come in network-wide bursts in the morning. We do not know the cause (feed, server, or the source's
image refresh); the data cannot say. The 27 Aug outage itself is mostly `missing` (no file), while these
bursts are files that exist but are blank. The bursts are 1-2 bins wide, so they cost few slots.

### Camera-specific loss, top cameras (20 %)

658 camera-specific lost slots are spread over 50 cameras; 50 cameras have none. The top 10 cameras hold 79 %
of them, and the top 5 hold 480 (73 %) and are all frozen-camera cases already known from A13.

| Camera | Specific lost | Share of its slots | Main status |
|---|---|---|---|
| 150 | 108 | 17.1 % | frozen 108 |
| 938 | 103 | 16.4 % | frozen 98, blank 3, missing 2 |
| 939 | 102 | 16.2 % | frozen 95, blank 6, missing 1 |
| 206 | 95 | 15.2 % | frozen 94, missing 1 |
| 395 | 72 | 11.4 % | frozen 72 |
| 500 | 14 | 2.2 % | corrupt 13, blank 1 |
| 1078, 158, 36, 595 | 7 each | about 1.1 % | frozen / missing / corrupt |

The JSON has the top 15. After the first five, no camera loses more than 2.2 % of its slots, so the
camera-specific tail is small. Camera 500 (corrupt decode glitches) is the only non-frozen outlier.

## How this connects to A3b

[A3b](A3b_camera_health.md) (A13) ranks cameras by frozen streaks, view shift, duplicates and clock offset.
This report adds the other axis: whether a lost slot is the camera's own problem or the network's.
Here `frozen` counts as lost because the A3 gate gives it a status other than `ok`. The frozen streaks
themselves (their length, which cameras) are analysed in A3b; this report does not reclassify them. A frozen
frame at a network-event time (17 slots) is counted as shared simply because of its bin. The five cameras with
the most camera-specific loss are the same five frozen cameras A3b lists first, which is a consistency check
between the two analyses, not an independent finding. Frames that look normal but are wrong (view shift,
clock offset) have status `ok` and are not part of either count here.

## Ops triage rule (use)

1. At a 10-min bin, compute the share of cameras whose status is not `ok` (missing, blank, frozen, corrupt, blur).
2. At least 20 % lost: treat as a **network or source event**. Call the network team, do not dispatch
   technicians. Check again after one or two bins; most spikes here last one bin, the 27 Aug outage 3 hours.
3. Below 20 %: **camera-specific**. Rank cameras by their own lost slots and consider a technician check for
   cameras that keep failing (cause unknown: the data only show that the loss is camera-specific in timing) (here: 150, 938, 939, 206, 395 first, then 500).
4. Do not set the threshold at 10 %: it adds events driven by a handful of cameras (12 `frozen` cameras at
   once is more likely a shared feed issue or a coincidence, we cannot tell from this data).

Caveat for the rule: this is built from one week and 100 cameras, with the threshold fixed in advance. It is
a triage heuristic, not a validated detector, and a bin with very few expected cameras (min 3 here) would make
the share unstable.

## Limits

- One week, 100 cameras, 6 network events; the 27 Aug outage dominates the shared count.
- Which cameras are "expected" per bin comes from the slot inventory; the 20 %/30 % result does not depend on
  the exact threshold, but the 10 % result depends on bins with few cameras.
- Each event in the JSON lists the affected `camera_ids` (and the range of cameras expected in its bins).
- Causes (network, server, camera hardware, power) are not observed. Shared vs specific is only a statement
  about timing.
