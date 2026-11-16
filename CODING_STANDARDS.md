# Coding standards (read at review time)

The reviewer applies every rule below to the diff and states, per rule, pass or the file:line that fails. Fixed phrases are already enforced by `scripts/check_claims.py` in CI; these are the judgement calls no script can make.

## Analysis units (exploratory work)
- **Plan fidelity.** The fixed plan lives in the GitHub issue (`gh issue view N --comments`). Every difference between code and plan is disclosed in the report; an undisclosed one fails.
- **Traceable numbers.** Every number in a report, findings row or handoff fact matches a field in the committed JSON/parquet output. Spot-check at least three by reading the output, and recompute one from inputs when cheap.
- **Backed intervals.** Any "CI", "interval" or "wide/narrow" wording points to a computed field. A camera-cluster bootstrap resamples cameras (pattern: `analysis/rq1_figure.py` `group_boot`, 4000 draws, seed 20261116).
- **Stated denominators.** Every share names its n records / frames and n cameras. A profile or average over a subset says which subset.
- **Camera is the unit.** Pooled frames never stand in for cameras in a test or interval.
- **Detector numbers tagged.** Any number built from AI counts says the detector failed the pre-registered rule (RQ1) and is not validated.
- **Observed vs inferred.** Timing, status or location patterns are described as patterns; causes (network, hardware, behaviour) are stated as unknown unless observed.
- **Time words match the data.** "No photo / no snapshot" only for hours with zero slots in `frame_quality`; otherwise say "outside the planned 06:00–20:59 schedule".
- **No NaN in JSON**; missing is `null`, never `0`.

## Project wording (beyond the CI phrase list)
- Clocks: the file-name time is the reference; a different printed time is a camera clock *setting* to check.
- Coverage: name the camera set ("278 cameras: our 100 + BMA list; our 100 alone 7.8%").
- AI motorcycle miss: "about 1 in 4 by count ratio; share 12% vs 32%". Box-level match rates are a different, stricter measure and say so.
- Rain: "linked / associated", never an effect.

## Contract changes
- `data/contract/schema.md`, the mock (`pipeline/make_mocks.py`), `pipeline/validate_contract.py` and the version constant change together; optional files keep the dashboard working when absent.
- Dashboard-facing text strings obey the wording rules above (the dashboard shows them verbatim).
