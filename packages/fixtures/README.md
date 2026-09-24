# fixtures

Test and stub-AI JSON only. **Institution data** for scoring flows lives in **provider Postgres** behind Gallios **`apps/*-service`** (`POST /api/export`); see [HOLDER_DEPLOYMENT.md](../../docs/HOLDER_DEPLOYMENT.md) and [PAYLOAD_FLOW.md](../../docs/PAYLOAD_FLOW.md).

| Path | Purpose |
|------|---------|
| `aggregated/*_golden.json` | Expected **`aggregatedData`** (and optional mock score) after live provider export + connector path — used by Platform Core tests and `AI_CORE_STUB_MODE=golden` |

Golden aggregated payloads align with [DATABASE.md](../../docs/DATABASE.md) and domain `features` inside each domain’s `institutions[]`.
