# Analysis (A8: RQ2-RQ5)

Reproducible, provisional analysis of the visible-vehicle mix (see `../docs/reports/A8_analysis_provisional.md`
for methods, numbers and caveats; `../docs/PROPOSAL.md` for the research questions).

```
python -m uv run --frozen python -m analysis.run --data-root <data>   # everything, in order
```

| module | does | writes (`data/gold/analysis/`) |
|---|---|---|
| `typology` | RQ2 CLR + k-means/Ward, stability, naming, moto under-count sensitivity | `camera_street_type`, `street_types*` |
| `context` | RQ3 road class / land use / POI tests, BMA registry representativeness, OTP 2022 benchmark | `context_associations`, `representativeness`, `otp_benchmark` |
| `rain` | RQ4 matched within-camera rain vs dry, FE / mixed models, artifact check, sensitivity | `rain_effect*` |
| `priority` | RQ5 transparent survey-priority score + weight sensitivity | `survey_priority*` |
| `figures` | PNGs for the report | `../../docs/reports/figures/` |

The detector failed the check against human labels (issue #6, RQ1), so every result here stays "what the AI says"; detail outputs carry `provisional=true`.
`pipeline.export` turns the contract parts into dashboard JSON.
