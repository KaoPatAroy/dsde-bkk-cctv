# A8: analysis RQ2-RQ5 (PROVISIONAL, re-runnable)

> **Status 25 Nov 2026:** written before the labels. They are in: no detector passed, and the AI finds about 1 in 4
> motorcycles by count (`docs/findings/RQ1_detector_validity.md`), so the "recall maybe ~40%" below was a guess and is
> wrong. RQ2-RQ4 stay "what the AI says": there is no validated detector to redo them with. `meta.sections_pending` is now empty, and dashboard v2
> shows only the street types from this report.

**Everything here is provisional.** Counts come from yolo26m @ 640, conf >= 0.25, not yet scored against human
labels (issue #6; labels expected ~20 Nov). Motorcycles are likely under-counted (A6; recall maybe ~40%). The
analysis is a reproducible package, not a conclusion: re-run it on the final detector config and the numbers
below get replaced. Every detail output carries `provisional: true`.
Claims are "share of **visible** detected vehicles in usable daytime frames", association only (A7 non-claims).

Run (from the repo root; `--data-root` = folder with `silver/`, `gold/` read from there or from `data/gold`):

```
python -m analysis.run --data-root <data>        # typology -> context -> rain -> priority -> figures
python -m analysis.<typology|context|rain|priority> --data-root <data> --out data/gold/analysis
python -m pipeline.export --data-root <data> --no-thumbs && python -m pipeline.validate_contract
```

Outputs in `data/gold/analysis/` (committed, ~120 KB): `camera_street_type.parquet`, `street_types.*`,
`street_types_detail.json`, `context_associations.json`, `representativeness.json`, `otp_benchmark.json`,
`rain_effect.*`, `rain_effect_detail.json`, `survey_priority.*`, `survey_priority_all.parquet`,
`survey_priority_detail.json`. `pipeline.export` fills `street_types.json`, `rain_effect.json`,
`survey_priority.json` and `cameras.street_type` from them (`meta.sections_pending` is now only `model_eval`).
CPU only, ~6 min for the full run (bootstraps dominate). Seed fixed (`analysis.common.SEED`).

## RQ2 Typology

**Method.** Per camera: shares of car / motorcycle / bus / truck as ratio of sums over ok daytime (07-17h)
frames -> CLR (pseudocount 0.005 in share space) -> standardized. k-means (k=2..6, 20 inits) and Ward as a
check. Stability = adjusted Rand index (ARI) vs the full fit under 200 resamples of 80% of cameras and 200
resamples of the 7 dates. Person per frame is *not* a feature (shown per type). k chosen among 3..5 (PROPOSAL
"3-5 types"): min cluster size >= 5, median subsample ARI >= 0.6, then the most stable among k-means silhouettes
within 0.02 of the best.

| k | silhouette (k-means / Ward) | sizes | ARI subsample / date-boot | k-means vs Ward ARI |
|---|---|---|---|---|
| 2 | 0.33 / 0.39 | 70, 30 | 0.80 / 0.88 | 0.35 |
| **3** | **0.30 / 0.31** | **47, 32, 21** | **0.89 / 0.86** | 0.36 |
| 4 | 0.27 / 0.24 | 36, 28, 25, 11 | 0.71 / 0.74 | 0.44 |
| 5 | 0.30 / 0.27 | 29, 22, 21, 14, 14 | 0.68 / 0.67 | 0.78 |
| 6 | 0.31 / 0.28 | 29, 21, 21, 14, 9, 6 | 0.77 / 0.75 | 0.77 |

**Honest reading:** silhouettes are ~0.3 everywhere, i.e. the mix is closer to a continuum than to separated
street types; k=2 has the best silhouette (0.33 / 0.39), and at the chosen k=3 k-means and Ward agree poorly
(ARI 0.36). The types are hypotheses on a continuum, not classes. k=3 is a convenient summary (the most stable of
3..5 under camera/date resampling); k=5 ties it on silhouette and is the only k where k-means and Ward agree
(ARI 0.78) but is less stable (profiles in `street_types_detail.json`, `profiles_by_k`; k=5 adds a
car-dominant arterial type and a "mixed" type). Cluster descriptions in `street_types.json` use pooled
(ratio-of-sums) shares and carry this hedge. Figure: `figures/a8_k_selection.png`.

**Chosen k=3** (pooled daytime shares of visible vehicles; names are relative to the other cameras):

| type | cameras | car | moto | bus | truck/van | persons/frame | median box px^2 |
|---|---|---|---|---|---|---|---|
| motorcycle-heavy | 47 | 68.5% | 17.9% | 2.5% | 11.1% | 2.2 | 746 |
| bus corridor | 32 | 75.0% | 7.9% | 6.0% | 11.1% | 1.3 | 541 |
| truck/van-heavy | 21 | 78.0% | 2.2% | 1.9% | 17.8% | 0.3 | 313 |

Map and mix: `figures/a8_typology.png`. **Caution:** the truck/van-heavy type has the smallest vehicle boxes
(far views) and almost no motorcycles or persons, so it may partly be "views where small objects are missed" and
"truck" is inflated by SUV/pickup relabelling (A6). "Bus corridor" means a relatively bus-rich type (6% buses),
not that every member is on a bus route. Treat the types as hypotheses until labels exist.

**Sensitivity to motorcycle under-counting** (re-cluster at k=3, Hungarian-matched to baseline):

| scenario | ARI vs baseline | cameras switching type |
|---|---|---|
| moto x1.5 or x2, all cameras | 0.83 | 6 (5 truck/van-heavy -> motorcycle-heavy: 1076, 141, 196, 206, 224; 32 bus -> moto) |
| moto x2 on far-view third (smallest boxes) only | 0.60 | 14 |
| x2 far third, x1.5 middle third | 0.70 | 10 |
| random per-camera factor (x1.5 * lognormal sd 0.4), 200 draws | median 0.68 (p10 0.56) | 24 cameras switch in >20% of draws; 1076 and 599 in >50% |

A constant multiplicative under-count barely matters (standardized CLR is invariant to it; the 6 switches come
from the share-space pseudocount), but an under-count that differs by camera (far views lose more) moves
~10-25% of cameras. Absolute moto shares and "motorcycle-heavy" thresholds are not comparable to the truth until
labels give the per-class bias.

## RQ3 Context (camera = unit, n = 100)

Road class collapsed to primary (50) / secondary (37) / other (13: tertiary, trunk, unclassified); land use =
dominant non-road class within 200 m: 83 commercial vs 17 other. Permutation chi-square (20,000), Kruskal-Wallis,
Mann-Whitney, Spearman, fractional logit (HC3). CIs are bootstrap over cameras. Holm / BH adjusted over the 13 tests in the family (odds ratios from the regression are not in the family).
Figure: `figures/a8_context.png`.

| association | effect (95% CI) | p (raw / Holm) |
|---|---|---|
| street type x road class | Cramer's V 0.30 (0.20-0.46) | 0.0015 / 0.015 |
| moto share by road class: median other 5.5%, primary 7.6%, secondary 13.5% | epsilon^2 0.13 (0.04-0.29) | 0.0007 / 0.008 |
| moto share, secondary vs primary | rank-biserial 0.42 (0.19-0.63) | 0.0008 / 0.009 |
| **fractional logit, secondary vs primary, adjusted for view distance (log median box area), land use, rail distance, bus stops (primary)** | **odds ratio 1.82 (1.25-2.66)** | 0.002 (not in Holm family) |
| same without the view-distance term (unadjusted for view) | odds ratio 1.99 (1.37-2.91) | 0.0003 |
| confounder check: moto share vs log median box area (larger box = closer view) | Spearman 0.35 | 0.0004 / 0.005 |
| moto share vs schools+hospitals+markets within 300 m | Spearman 0.27 (0.06-0.47) | 0.007 / 0.066 (BH 0.022) |
| street type x land use (commercial vs other); moto share commercial vs other | V 0.12 (0.04-0.32); rank-biserial -0.03 (-0.34 to 0.26) | 0.48 / 1; 0.83 / 1 |
| moto share vs distance to rail, bus stops, lanes (n=71) | rho 0.07, 0.08, -0.06 (all CIs span 0) | all > 0.4 |
| moto share vs motorcycle-involved crashes within 500 m (context only) | rho -0.20 (-0.38 to 0.01) | 0.052 / 0.41 |

Reading: the one robust pattern is that secondary roads carry a higher motorcycle share and motorcycle-heavy
cameras are mostly on secondary roads. The multiplicity-adjusted result is the Mann-Whitney secondary-vs-primary
test (Holm p 0.009); the regression odds ratios are not part of the Holm family. View distance confounds road
class (secondary cameras have larger median boxes, 721 vs 438 px^2, and box area correlates with moto share);
adjusting for it shrinks the odds ratio from 1.99 to 1.82 but it stays clearly above 1. Land use does not discriminate because 83% of cameras sit in commercial
land use. The POI association is suggestive only after multiplicity. 29 of 100 camera-road matches are
ambiguous/nearest-only, so road class has label noise; view geometry (box size) also varies with road class.

**Representativeness (BMA registry, 238 rows).** Our 100 cameras cover 20 districts, the registry 44; 18 are
shared, 26 registry districts have no camera of ours, and 43.7% of registry cameras lie in districts we cover.
Total-variation distance between district distributions 0.67; Spearman of district counts 0.24 (p = 0.11).
Over-represented: Chatuchak (16 vs 7), Dusit (13 vs 7), Phra Nakhon (11 vs 4); under-represented: Taling Chan
(0 vs 30), Bang Phlat (0 vs 26), Thawi Watthana (2 vs 22), Bangkok Noi (0 vs 17). Median distance to the nearest
registry camera 582 m (21 within 150 m). Our set is inner/northern-biased and not a random sample. An OSM
road-class comparison with Bangkok's network is **not possible** (OSM was fetched only within 60 m of cameras).

## RQ4 Rain (within camera, same date, same hour band)

**Primary estimator (matched):** stratum = camera x date x 13-17h; pooled moto share of rain hours (>= 0.5 mm at
the nearest gauge) minus pooled share of dry hours (< 0.5 mm); strata need both sides on the same date; weight =
harmonic mean of the two vehicle totals; camera-hours need >= 20 visible vehicles. 92 cameras, 247 strata,
582 rain vs 584 dry camera-hours, 32 gauges. CI: percentile bootstrap resampling gauge clusters (cameras that
share a gauge move together) and, separately, cameras; the contract CI is their union.

| estimate | moto share dry | rain | difference (95% CI) |
|---|---|---|---|
| **matched, all 92 cameras** | 9.4% | 7.2% | **-2.2 pp (-2.9 to -1.5)**, i.e. ~23% relative |
| bus corridor (31 cameras) | 6.4% | 4.7% | -1.7 pp (-2.8 to -0.6) |
| motorcycle-heavy (42) | 14.6% | 11.4% | -3.2 pp (-4.5 to -1.9) |
| truck/van-heavy (19) | 1.9% | 1.2% | -0.6 pp (-1.3 to -0.1) |

**Dates are the effective clusters.** Rain is shared across gauges within a storm, so the 4 rain dates (~3
storms) carry the real uncertainty; the camera and gauge bootstraps above ignore date-level correlation and are
too narrow. A date-cluster (wild) bootstrap with 4 clusters would not be reliable, so the range across dates is
reported alongside the CI instead:

| date | moto share rain / dry | diff (pp) | cameras | rain camera-hours | leave this date out: diff (pp) |
|---|---|---|---|---|---|
| 25 Aug | 5.9% / 9.6% | -3.7 | 15 | 16 | -2.1 |
| 29 Aug | 5.8% / 6.9% | -1.2 | 69 | 233 | -2.6 |
| 30 Aug | 5.7% / 9.5% | -3.8 | 86 | 219 | -1.3 |
| 31 Aug | 10.1% / 11.1% | -1.0 | 77 | 114 | -2.8 |

**Headline: about -2.2 pp, range -3.8 to -1.0 pp across the four dates (leave-one-date-out -2.8 to -1.3); the CI
above (-2.9 to -1.5) understates uncertainty.** The sign is negative on every date.

**Models** (camera + date + hour fixed effects, gauge-clustered SE): binomial GLM odds ratio 0.72 (0.66-0.79),
average effect on rain hours -2.2 pp (-2.7 to -1.6); weighted linear-probability -2.2 pp (-2.9 to -1.5); mixed
model (random camera intercept, empirical logit) OR 0.76 (0.69-0.83). Same models on all daytime 07-17h: -3.3 to
-3.5 pp. Figure: `figures/a8_rain.png`.

**Sensitivity (matched estimator, gauge-cluster CI):** rain >= 2 mm vs dry < 2 mm: -1.7 pp (-2.4 to -0.9);
rain >= 2 vs dry < 0.5 (0.5-2 mm hours dropped): -2.5 (-3.3 to -1.8); drop 29 Aug: -2.6 (-3.4 to -1.7); drop 25 Aug:
-2.1; drop 29 and 30 Aug: -1.4 (-2.4 to -0.5); gauge within 2 km: -2.2; min 50 vehicles per camera-hour: -2.3;
finer bands (13-15h, 16-17h): -2.4; narrow bands (13-14, 15-16, 17h): -1.9 (-3.2 to -0.7); equal weight per
camera: -2.0 (-2.8 to -1.1). Negative in every variant; 69% of cameras individually negative. The raw A7 contrast
(6.8% vs 12.1%) was inflated by date/hour confounding; the matched estimate is less than half of that gap in pp.
Rain falls on 4 dates only and mostly in the afternoon, so identification leans on 29-31 Aug.

**Detector-artifact check (Poisson FE, counts per ok frame in rain vs dry hours):** the >= 20-vehicle floor drops
a larger share of rain than dry camera-hours, so this is shown with and without it. With the floor: motorcycles
-28% (-36 to -20), persons (incl. riders) -13.5% (-20 to -7), other vehicles -3% (-5 to -0.5). With no floor
(n=3,474): motorcycles -28% (-36 to -20), persons -14% (-21 to -8), other vehicles -3% (-6 to -0.5); a floor of 5
gives the same. The floor does not change the picture. The detector does not simply see less
in rain (cars barely move), but a motorcycle-specific drop is exactly what either fewer riders **or** worse
detection of small, blurred, rain-covered riders would produce. This cannot be separated until the labelled
eval set's rain stratum is scored. **Association in this week only; not a causal effect of rain.**

## RQ5 Survey priority ("Suggested sites for manual counts (for verification)")

score = 0.30 motorcycle-share percentile + 0.10 mix uniqueness + 0.30 detector uncertainty (small median box,
dense scenes, ai_ready shortfall below 0.97; night-frame share was dropped because it is 27% +- 0.5 pp for every
camera) + 0.15 motorcycle-crash context (within 500 m, 2025-26; context, not risk) + 0.15 no OTP 2022 camera
within 150 m. Weights are judgment, stated up front. Confidence = share of 2,000 Dirichlet weight perturbations
in which the camera stays in the top 10 (>= 0.8 high, >= 0.5 medium); it is confidence in the rank, not in the
share. Figure: `figures/a8_priority.png`.

Ranks are competition ranks on the score rounded to 2 decimals (equal scores share a rank), because the top
three differ by 0.003.

| rank | camera | motorcycle share (day) | confidence | main reasons |
|---|---|---|---|---|
| 1 (tie) | 500 | 32% | high | top 4% moto share; no OTP match |
| 1 (tie) | 118 | 42% | high | top 2% moto share; unusual mix |
| 1 (tie) | 256 | - | high | unusual mix |
| 4 | 88 | 25% | high | top 11% moto share |
| 5 (tie) | 595, 120 | 22%, 24% | medium | high moto share |
| 7 (tie) | 603, 604, 82 | | medium/low | see `survey_priority.json` (top 20) |

Sensitivity: only the top 4 are stable (inclusion >= 0.84); mean top-10 Jaccard under perturbed weights 0.57;
equal weights keep 6 of the 10; dropping the motorcycle component keeps 1 of 10 (it is the main driver),
mix uniqueness 7, detector uncertainty 5, crash context 10, OTP gap 9. The crash component changes nothing here
(it is mostly zero where moto share is high). Cameras 603 and 118 are the most extreme motorcycle shares (46%,
42%). The order inside tied groups is not meaningful.

## OTP 2022 benchmark (20 matched cameras, median 18 m apart)

Our daytime visible vehicles per frame vs OTP mean hourly volume (5-11 Sep 2022): Spearman 0.33 (-0.22 to 0.81),
p = 0.16; vs v/c 0.06. Motorcycle share vs OTP volume -0.36 (-0.73 to 0.16); car share vs volume 0.42 (-0.02 to
0.72), p = 0.065. By type, median OTP volume: truck/van-heavy 2,439 (n=5), motorcycle-heavy 1,266 (n=11), bus
corridor 1,213 (n=4). **No clear alignment** (n=20, CIs wide, different year and sensor, still image vs flow);
this is a weak sanity check, not validation.

## What is demonstrated, suggested, needs validation (PROPOSAL A10.4)

| Directly demonstrated by this dataset (given the detector as run) | Can only be suggested | Requires more data / validation |
|---|---|---|
| Grouping of these 100 cameras by *detected* mix is weak (silhouette ~0.3); k=3 is the most stable split | The three types reflect real user mix rather than view distance / detection bias; that types are stable beyond this week | Detector validity for motorcycle and truck (labels, #6); per-camera bias |
| Secondary-road cameras show a higher detected motorcycle share than primary (about 13.5% vs 7.6% median; Mann-Whitney survives Holm; adjusted OR 1.82 after view distance) | That road hierarchy predicts user mix generally; land-use effects (no signal here, 83% commercial) | Larger / random camera sample, road class confirmed per camera |
| Within the same camera/date/hour band, detected moto share is ~2 pp lower in rain hours (negative on every date, range -3.8 to -1.0) | That riders actually drop out in rain (vs missed detections); street types differ in size of effect | Eval-set rain stratum; continuous counts; more rain events; causal design |
| Our camera set over-represents inner districts vs the BMA registry | That the pattern generalizes to other Bangkok streets | Citywide sampling frame |
| Which cameras rank highest on the stated score, and that only the top ~4 are rank-stable | Which sites most deserve a manual count | Manual counts at the top sites vs our estimates |
| No clear alignment with OTP 2022 volume (n=20) | - | Same-year counts |

## What changes once labels arrive (about 20 Nov)

1. Re-run `analysis.run` on the final detector config; fix `PROVISIONAL` and the pre-registered class gates
   (#6: a class enters conclusions only if daytime share bias is within +-5 pp and count MAE <= 30%). If motorcycle
   fails, RQ2 (as a moto-based typology), RQ4 and the moto component of RQ5 are dropped or restricted to
   car/bus/truck shares (PROPOSAL A8).
2. Use measured per-class bias (by day/night, near/far, rain/dry) instead of the x1.5 / x2 scenarios; correct or
   stratify shares by view distance before clustering, and re-check whether the truck/van-heavy type survives.
3. Interpret RQ4 using the rain stratum of the eval set: if recall in rain matches dry, the -2.2 pp shift is more
   plausibly fewer riders; if recall drops, it is a detection artifact.
4. Re-weight RQ5 using per-camera detector error (observed, not proxied by box size) and re-check rank stability.
5. Not changed by labels: gauge distance, 4 rain dates, the camera sample, and the 2022 OTP caveat.

## Caveats for readers

100 cameras are not a random sample; one week; a few rain dates; gauge up to km away; association only.
"Share of visible detected vehicles", never flow, speed, crash risk or a causal rain effect. The typology is
exploratory (continuum). Open-Meteo cross-check from the issue text was not run (not needed per the brief).
