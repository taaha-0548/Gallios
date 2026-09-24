# Gallios mock data pipeline

Stage 1–3 synthetic data for the **28 provider databases** (`bank001_db` … `eco003_db`). Generators follow the master-population → per-provider JSON → Postgres loader pattern described in the generator docstrings.

## Prerequisites

- Python 3.10+ with `numpy` (and `scipy` if you extend distributions)
- Node.js 20+ with `pg` (`npm install pg` from repo root or `mock/` — not yet a workspace package)
- Postgres with all 28 DBs created ([`infra/docker/postgres/init-databases.sh`](../infra/docker/postgres/init-databases.sh))
- **Tables must exist** before load: either run provider containers once (`SEED_ON_STARTUP=true`, TypeORM `synchronize`) or apply full [DATABASE.md](../docs/DATABASE.md) DDL. The Python output includes lookup tables (e.g. `merchants`, `counterparties`) that are **not** in the slim PoC entities under `libs/provider-common`; bank loads need the full bank schema or a trimmed generator output.

## Synthetic identifiers

Every identifier these generators mint sits in a range that can never be issued to
a real person or business, so no record can collide with — or be mistaken for —
somebody's actual data:

| Field | Reserved range | Why it is safe |
|-------|----------------|----------------|
| `cnic` | `999xx-…` | NADRA region codes are `1xxxx`–`8xxxx`; `999xx` is unassigned |
| `phone_number` | `039x-…` | PTA allocates mobile prefixes `0300`–`0349`; `039x` is unallocated |
| `ntn` | `99xxxxx-x` | Outside the FBR-issued 7-digit range |

Field widths and separators match the real formats, so parsers and schemas are
unaffected. **Do not widen these ranges back to realistic values** — a public repo
full of plausible CNICs and live mobile numbers reads as leaked personal data.

`master_population.json` is **not committed** for the same reason; it is
reproducible from the seed below.

## Quick run

From this directory:

```bash
# 1) Master population (1000 individuals + 100 businesses) — required, not committed
python generate_master_population.py --seed 42 --out master_population.json

# 2) All 28 provider JSON files → ../output/
python generate_all.py

# 3) Load into Postgres (defaults match Gallios provider compose on localhost)
#    Start: docker compose -f infra/docker/docker-compose.providers.yml up -d postgres
export DB_HOST=localhost DB_PORT=5434 DB_USER=gallio DB_PASSWORD=gallio
node load_data_to_pg.js

# 4) Verify row counts
node verify_db.js
```

## Scoring demo identity

Platform Core and legacy JSONB seeds use `customerId` **`42101-1234567-1`**. `master_population.json` (generated at step 1, seed **42**) does **not** pin that CNIC. For connector/scoring demos either:

- Query export with a `cnic` from the generated population, or  
- Regenerate with a small patch that forces one archetype row to [`TEST_CNIC`](../libs/provider-common/src/identity/test-identities.ts), or  
- Keep using in-app `SEED_ON_STARTUP` on provider containers.

See [docs/IDENTITY_SEED_MAPPING.md](../docs/IDENTITY_SEED_MAPPING.md).

## Files

| File | Role |
|------|------|
| `generate_master_population.py` | Stage 1 — participation matrix across 28 providers |
| `generate_*_data.py` | Stage 2 — domain rows per provider id |
| `generate_all.py` | Runs all Stage 2 scripts → `../output/{provider}_data.json` |
| `loader_projection.js` | Maps generator output onto the current slim provider-common schema (renames columns, drops non-existent tables, fills required fields) |
| `load_data_to_pg.js` | Stage 3 — projects via `loader_projection.js` then bulk-`INSERT` in FK-friendly order |
| `truncate_all.js` | Wipes every provider DB (`TRUNCATE ... CASCADE`) for a clean re-run |
| `verify_db.js` | Row-count sanity check per database |

## Environment (`load_data_to_pg.js` / `verify_db.js`)

| Variable | Default | Gallios Docker (host) |
|----------|---------|----------------------|
| `DB_HOST` | `localhost` | `localhost` |
| `DB_PORT` | `5434` | maps `5434:5432` on provider Postgres |
| `DB_USER` | `gallio` | |
| `DB_PASSWORD` | `gallio` | |

Inside the Docker network use `DB_HOST=postgres`, `DB_PORT=5432`.

## Re-running from scratch

```bash
# 1) Wipe all provider DBs (seed rows too — providers re-seed TEST identities on restart)
node truncate_all.js

# 2) Load the generated population
node load_data_to_pg.js

# 3) Restart providers so SEED_ON_STARTUP re-inserts TEST_CNIC / TEST_BRN
docker compose -f ../infra/docker/docker-compose.providers.yml --profile all restart
```

## Known gaps vs Nest PoC

- **Generator schema is richer than the current entities** — `loader_projection.js` reconciles the two (e.g. `unit_price`→`price`, `payment_amount`→`amount`, and generator-only tables like `merchants`, `device_history`, `order_items` are dropped or defaulted).
- **`generate_all.py`** expects to be run with cwd = `mock/`; output is repo-root `output/` (regenerable, not committed).
