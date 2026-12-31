"""The explanation agent: what the language model is shown, what the API returns when it fails, and flag coverage.
No network: Groq and Langfuse are replaced by fakes."""
import contextlib
import json
import re
from pathlib import Path

import pytest

from app.explainability import groq_agent as ga

ROOT = next((d for d in Path(__file__).resolve().parents if (d / "packages" / "use-case-config").exists()), None)
LABELS_TS = ROOT / "apps" / "gallio-web" / "lib" / "labels.ts" if ROOT else None

ML_RESULT = {
    "creditScore": 578, "defaultProbability": 0.0644, "recommendedCreditLimit": 22000, "debtBurdenRatio": 0.141,
    "riskSegment": "medium_risk", "flags": ["high_bureau_utilization"], "scoringEngine": "ml", "modelVersion": "3.0.0",
    "modelDiagnostics": {"reconstructionError": 0.7234, "errorThreshold": 5.3771, "inputCoverage": 0.778},
    "_ml_explainability": {"risk_increasing": ["x"], "risk_reducing": ["y"]},
    "explainableDecisionFactors": ["Bureau score lowers the estimated default risk"],
}


def test_the_model_sees_plain_facts_and_no_internal_diagnostics():
    ctx = ga.build_context(ML_RESULT, ML_RESULT["flags"], "bnpl")
    text = json.dumps(ctx)
    for internal in ("reconstructionError", "errorThreshold", "inputCoverage", "_ml_explainability", "modelVersion",
                     "high_bureau_utilization"):
        assert internal not in text
    assert ctx["decided_by"] == "the credit model"
    assert ctx["probability_of_default_percent"] == 6.4 and ctx["debt_burden_percent_of_income"] == 14.1
    assert ctx["flags"][0]["severity"] == "warning" and "utilized" in ctx["flags"][0]["meaning"]
    assert ctx["product"].startswith("buy-now-pay-later")


def test_who_decided_is_stated_for_a_rules_fallback_and_a_hard_stop():
    fallback = dict(ML_RESULT, scoringEngine="rules_fallback", engineNote="segments_conflict:ml=high_risk,rules=low_risk",
                    flags=["model_disagrees_with_rules"])
    ctx = ga.build_context(fallback, fallback["flags"], "car_loan")
    assert ctx["decided_by"] == "the rules scorecard" and "disagreed" in ctx["why_rules_decided"]
    stop = dict(ML_RESULT, riskSegment="declined", scoringEngine="rules", engineNote="hard_stop", flags=["delinquency_90d"])
    ctx = ga.build_context(stop, stop["flags"], "home_loan")
    assert ctx["decided_by"].startswith("a lending rule") and ctx["flags"][0]["severity"] == "hard_stop"


def test_an_unknown_flag_code_is_humanized_not_passed_raw():
    ctx = ga.build_context(ML_RESULT, ["some_new_flag"], "bnpl")
    assert ctx["flags"] == [{"meaning": "Some new flag", "severity": "info"}]


class _Gen:
    def __init__(self):
        self.updates = []

    def update(self, **kw):
        self.updates.append(kw)


class _Langfuse:
    def __init__(self):
        self.gen, self.input = _Gen(), None

    @contextlib.contextmanager
    def start_as_current_observation(self, **kw):
        self.input = kw["input"]
        yield self.gen


def _install(monkeypatch, create):
    lf = _Langfuse()
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setattr(ga, "get_client", lambda: lf)

    class _Client:
        def __init__(self, api_key):
            self.chat = type("C", (), {"completions": type("P", (), {"create": staticmethod(create)})()})()
    monkeypatch.setattr(ga, "Groq", _Client)
    return lf


def test_a_provider_error_never_reaches_the_response(monkeypatch):
    def boom(**kw):
        raise RuntimeError("401 invalid api key gsk_secret_value request id abc")
    lf = _install(monkeypatch, boom)
    out = ga.generate_explanation(ML_RESULT, ML_RESULT["flags"], use_case="bnpl")
    assert out == ga.FAILED and "gsk_" not in out and "401" not in out
    assert any("invalid api key" in u.get("status_message", "") for u in lf.gen.updates)   # kept in the trace only


def test_an_empty_completion_is_a_failure_not_a_blank(monkeypatch):
    usage = type("U", (), {"prompt_tokens": 1, "completion_tokens": 0, "total_tokens": 1})()
    msg = type("M", (), {"content": ""})()
    resp = type("R", (), {"choices": [type("Ch", (), {"message": msg})()], "usage": usage})()
    lf = _install(monkeypatch, lambda **kw: resp)
    assert ga.generate_explanation(ML_RESULT, [], use_case="bnpl") == ga.FAILED
    system, user = lf.input
    assert system["content"] == ga.SYSTEM_PROMPT and "reconstructionError" not in user["content"]


def test_no_key_skips_without_calling_the_provider(monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(ga, "Groq", lambda **kw: pytest.fail("must not be called"))
    assert ga.generate_explanation(ML_RESULT, []) == ga.SKIPPED


@pytest.mark.skipif(not (LABELS_TS and LABELS_TS.exists()), reason="portal source not available")
def test_flag_labels_json_matches_the_portal_dictionary():
    import importlib.util
    spec = importlib.util.spec_from_file_location("sync", ROOT / "apps" / "ai-core" / "scripts" / "sync_flag_labels.py")
    sync = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sync)
    expected = sync.parse(LABELS_TS.read_text(encoding="utf8"))
    stored = json.loads((ROOT / "packages" / "use-case-config" / "flag_labels.json").read_text(encoding="utf8"))
    assert stored == expected, "run: python -I apps/ai-core/scripts/sync_flag_labels.py"


def test_every_flag_the_engine_can_raise_has_a_plain_meaning():
    app = Path(ga.__file__).resolve().parents[1]
    codes = set()
    for f in list((app / "scoring").rglob("*.py")):
        src = f.read_text(encoding="utf8")
        codes |= set(re.findall(r'flags\.append\(\s*"([a-z0-9_]+)"', src))
        codes |= set(re.findall(r'(?:extra_flag|flag)\s*=\s*"([a-z0-9_]+)"', src))
        for group in re.findall(r'_declined\(\s*"[a-z0-9_]+"\s*,\s*\[([^\]]*)\]', src):
            codes |= set(re.findall(r'"([a-z0-9_]+)"', group))
    known = ga.flag_labels()["flags"]
    assert codes and not sorted(codes - set(known)), sorted(codes - set(known))
