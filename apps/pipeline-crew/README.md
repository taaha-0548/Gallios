# pipeline-crew

Platform-core's agent pipeline: deterministic agents (consent, aggregation,
validation, compliance, features, routing, audit, notification) orchestrated
by a **CrewAI Flow**, in front of AI Core's LangGraph decisioning.

Design, outcomes, audit chain and endpoints: [docs/PIPELINE_AGENTS.md](../../docs/PIPELINE_AGENTS.md).
Tracing, logs, metrics and dashboards: [docs/OBSERVABILITY.md](../../docs/OBSERVABILITY.md).

```
app/
  agents/            one class per responsibility (typed input -> typed output)
  flow/
    pipeline_flow.py CrewAI Flow: @start / @router / @listen wiring
    runner.py        StepRunner: span + retries + metrics + audit + notification per step
    orchestrator.py  Orchestrator: trace, idempotency, retry / halt / manual-review decisions
  observability/     OTel tracing, JSON logging, Prometheus metrics
  policy/            compliance policy (versioned, hashed into audit rows)
  schemas.py         every contract between agents (Pydantic)
  main.py            FastAPI app (internal API, WebSocket, /metrics)
tests/               32 tests, no network (httpx.MockTransport fakes)
```

```bash
python -m venv .venv && . .venv/Scripts/activate   # Windows; or: source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q
uvicorn app.main:app --port 8100
```

CrewAI is pinned (`crewai==1.15.41`): its Flow API changes between releases,
so upgrade deliberately and re-run the tests.
