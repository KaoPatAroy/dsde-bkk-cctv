# How we work

| Who | Owns | Labels |
|---|---|---|
| Person A (KaoPatAroy) | `pipeline/`, `analysis/`, `docs/`, `dashboard-v2/` | `area:pipeline`, `area:ds` |
| Person B = UI team (Boomudm, Ponsesuto) | `dashboard/` | `area:ui` |
| Both | `labeling/`, `data/contract/` | `shared` |

## Tasks = GitHub Issues
- Every task is an Issue with an assignee, a label and a milestone (W0–W3).
- Board: GitHub Project "DSDE Board" — Todo / In progress / Review / Done.
- Pick an issue assigned to you → move it to **In progress**.

## Per issue
```bash
git checkout main && git pull
git checkout -b ui/12-map-page          # <area>/<issue#>-<short-name>
# ...work, commit often...
git push -u origin ui/12-map-page
```
Open a Pull Request into `main`, body contains `Closes #12`. The other person reviews, then **Squash and merge**. Issue closes automatically.

## Rules
- Never push directly to `main`.
- Stay in your own folders. Touching someone else's folder → mention it in the PR.
- `data/contract/schema.md` changes only by PR that both approve. Dashboard must keep working on mocks.
- Never commit raw images, the zip, model weights or `.env`.
- UI wording: "share of visible vehicles" — never "traffic volume", "vehicles/hour", "crash risk".

## Dashboard data
- Build against `data/contract/mock/*.json` (fake numbers, real camera IDs, `meta.is_mock = true` → show a MOCK badge).
- Real data is in `dashboard/public/data/` with the same file names and shape (`meta.is_mock = false`).
