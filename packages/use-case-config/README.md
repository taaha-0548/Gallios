# use-case-config

Single source of truth for `USE_CASE_CONFIG` per [SRS §4.1](../../docs/srs.md).

Domain lists are the Gallios projection of [use case → DB mapping](../../docs/use%20case%20to%20db%20mapping.md) (provider schemas in [provider_db_diagrams.md](../../docs/provider_db_diagrams.md)).

- **Platform Core:** domain fetch lists, Redis cache hash (`rules_variant`, `model_variant`)
- **AI Core:** rules and ML variant selection

Do not duplicate this JSON in app code. CI should validate both services load this file only.
