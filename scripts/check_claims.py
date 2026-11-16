"""Claim-wording guardrail: fail on phrases the project's claim rules forbid (CLAUDE.md "Claims").

Scans the reader-facing text: reports, findings, handoff, dashboard plan, and the text fields of the
dashboard data files. A line containing the marker `claims-ok` (e.g. an HTML comment) is skipped. A line is allowed when the banned phrase sits in a negation or a quoted
"do not say" rule (see ALLOW). Judgement calls (cause attribution, denominators) live in
CODING_STANDARDS.md; this script only catches fixed phrases.

    python scripts/check_claims.py            # exit 1 and list hits
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

DOC_GLOBS = ["docs/reports/*.md", "docs/findings/*.md", "docs/HANDOFF.md", "docs/DASHBOARD_PLAN.md"]
JSON_FILES = ["dashboard/public/data/findings.json", "dashboard/public/data/atlas.json"]

BANNED = {
    "flow": r"\btraffic (flow|volume)s?\b",
    "per hour": r"\bvehicles? (per|an|/) ?hour\b",
    "danger": r"\b(dangerous|danger|hotspots?)\b",
    "risk": r"\b(crash|accident) (risk|rate)s?\b|\brisky\b|\bhigh[- ]risk\b",
    "causal rain": r"\brain (causes|caused|reduces|reduced)\b|\beffect of rain\b",
    "download time": r"\b(download|saved|save)(ed)? time\b",
    "citywide": r"\b(citywide|city-wide|bangkok-wide) (trends?|shares?|estimates?|rates?|conclusions?|patterns?)\b",
}

# A hit is allowed when the line negates it or states the rule itself.
ALLOW = re.compile(
    r"\b(not|never|no|nor|without|don't|do not|does not|cannot|can't|isn't|is not|rather than|instead of|"
    r"forbid|forbids|forbidden|banned|avoid|wording|claim rules?|says? \")\b",
    re.IGNORECASE,
)


def _strings(o, path=""):
    if isinstance(o, str):
        yield path, o
    elif isinstance(o, dict):
        for k, v in o.items():
            yield from _strings(v, f"{path}.{k}")
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from _strings(v, f"{path}[{i}]")


def check_text(text: str) -> list[str]:
    """Return the names of banned patterns hit in ``text`` that are not excused by ALLOW."""
    if ALLOW.search(text) or "claims-ok" in text:
        return []
    return [name for name, pat in BANNED.items() if re.search(pat, text, re.IGNORECASE)]


def scan(root: Path = ROOT) -> list[str]:
    hits = []
    for g in DOC_GLOBS:
        for p in sorted(root.glob(g)):
            for n, line in enumerate(p.read_text(encoding="utf-8").splitlines(), 1):
                for name in check_text(line):
                    hits.append(f"{p.relative_to(root)}:{n}: [{name}] {line.strip()[:160]}")
    for f in JSON_FILES:
        p = root / f
        if not p.exists():
            continue
        for path, s in _strings(json.loads(p.read_text(encoding="utf-8"))):
            for name in check_text(s):
                hits.append(f"{f}{path}: [{name}] {s[:160]}")
    return hits


def main() -> int:
    hits = scan()
    for h in hits:
        print(h)
    if hits:
        print(f"\n{len(hits)} claim-wording hit(s). Reword (CLAUDE.md 'Claims'), or negate the phrase.")
        return 1
    print("claims check: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
