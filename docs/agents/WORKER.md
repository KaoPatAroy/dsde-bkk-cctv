# Worker brief (shared rules for delegated tasks)

Read this before starting a delegated task in a git worktree. The task message holds only the task.

## Environment (Windows)
- Run Python as `python -m uv run python -m <module>` (`uv` may not be on PATH; bare `python` lacks the deps).
- Inside a worktree, `pipeline/config.py` reads the big local inputs (raw, bronze, silver, `cctv_images/`) from the main checkout automatically, and writes committed outputs (`data/gold/`, `data/contract/`) into your worktree. Set no `CCTV_*` variables unless the task says so.
- Read-only always: `cctv_images/`, `cctv_images.zip`, the official `data/gold/eval/*`.
- Write files with the Write tool; quoted bash heredocs break on this machine. PowerShell blocks `npm.ps1`: use `npm.cmd`.
- CPU work: at most 4 processes. GPU only when the task says so.

## Analysis tasks
- The fixed plan is the GitHub issue (`gh issue view N --comments`). Follow it exactly; disclose every deviation; report every result, nulls included.
- Before finishing, check your diff against `CODING_STANDARDS.md` yourself.

## Finish
- `python -m uv run pytest -q`, `python -m uv run ruff check .` and `python -m uv run python scripts/check_claims.py` pass.
- Branch per issue; commit message ends with a blank line and the `Co-Authored-By:` trailer given in the task; PR into `main` with `Closes #N`, a results table, and the 🤖 line given in the task.
- Do not merge. Report: PR URL, headline numbers with n and CI, every deviation or surprise.
