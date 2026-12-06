"""SBP regulatory ceilings, loaded from packages/use-case-config/sbp_limits.json.

The effective hard stop in a rules scorecard is ``min(lender policy, SBP limit)``: a regulation is a ceiling, so a
lender may be stricter but never looser. Edit the JSON (not the agents) when SBP issues a circular.
"""
from __future__ import annotations

import json
from pathlib import Path

_FILE = "sbp_limits.json"


def _find() -> Path:
    candidates = [Path("/packages/use-case-config") / _FILE]            # inside the service image
    # Repo checkout: walk up from this file (the image layout is shallower, so never index a fixed depth).
    candidates += [p / "packages" / "use-case-config" / _FILE for p in Path(__file__).resolve().parents]
    candidates += [Path.cwd() / "packages" / "use-case-config" / _FILE,
                   Path.cwd().parent.parent / "packages" / "use-case-config" / _FILE]
    for c in candidates:
        if c.exists():
            return c
    raise FileNotFoundError(f"Could not find {_FILE}. Tried: " + ", ".join(str(c) for c in candidates))


SBP_LIMITS: dict = json.loads(_find().read_text(encoding="utf-8"))
