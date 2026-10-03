# Seeded applicants (100 synthetic people)

The provider databases used to hold one identity (`42101-1234567-1`). With `SEED_PERSONAS=100` each provider also seeds
100 synthetic people, consistently across banking, bureau, tax, wallet, telco, utility and investment, plus about 21
business owners (a business record in banking, bureau, tax, utility and, for 12 of them, e-commerce) for SME lending.

- Generator: `libs/provider-common/src/seed/personas.ts` (pure and deterministic: the same index is always the same person).
- Seeders: `libs/provider-common/src/seed/persona-seeders.ts`, one per provider, called from each provider's existing
  `SEED_ON_STARTUP` hook. Idempotent: a person who exists is skipped, and the original identity is untouched.
- Switch: `SEED_PERSONAS` (0-100). Default 100 in `docker-compose.providers.yml` and in the Render blueprint; unset or 0
  seeds only the original identity.

## Who is in it

The first 12 are the portal's queue applicants, under the CNICs the portal derives for them (`99969-9939104-4` Kashif
Iqbal, `99994-4901543-0` Tariq Mahmood, and so on). Remove `NEXT_PUBLIC_LIVE_DEMO_CNIC` and each queue application then
scores as itself. The other 88 use region codes `998xx`, which NADRA never issues.

| archetype | people | shape |
|---|---|---|
| prime | 20 | high income, little debt, clean record, long history |
| steady | 30 | mid income, moderate debt, clean record |
| stretched | 17 | debt service over a third of income, cards near their limit, an occasional 30-day slip |
| thin | 13 | no real credit history, short relationships |
| delinquent | 9 | 60 and 90 day lates, maxed cards |
| defaulter | 5 | an open default (hard decline for every product) |
| hnw | 6 | very high income, large portfolio, fixed deposits |

Not everyone exists in every provider (about 60% have a wallet, 90% telco and utility, a quarter an investment account),
so some applications score with a domain missing.

## What changed in the connector

`packages/export-to-features` used to report several values as constants (bureau utilisation 0.35, no delinquencies, no
defaults, telco tenure 36 months and 95% on time). It now derives them from the provider data: utilisation from card
limits, delinquency counts and days past due from repayment history, defaults, inquiries, a thin-file flag, account
history, average monthly inflow and outflow, verified salary, fixed deposits, telco tenure and on-time rate, utility
punctuality, wallet flows, filing status and portfolio liquidity. With no cards the old neutral 0.35 utilisation remains.

## Measured on the local stack (100 people, BNPL / car loan / home loan, 300 runs, no errors)

| archetype | average score (BNPL) | decisions |
|---|---|---|
| prime | 692 | medium risk, 3 low risk |
| steady | 668 | medium risk |
| stretched | 626 | 10 medium risk, 7 declined by a hard stop |
| thin | 687 | medium risk |
| delinquent | 617 | 3 medium risk, 6 declined |
| defaulter | declined | 5 of 5 |
| hnw | 691 | medium risk |

## Limits, honestly

- The model scores on two ratios (debt burden and card utilisation), the same for all four products, so a person's score is
  nearly the same across products. The other domains reach the decision as flags and rule checks (`low_telco_tenure`,
  `thin_credit_file`, `high_ltv`), not as score movement.
- All thin-file people score 687 identically (no debt, neutral utilisation), slightly above steady people. A model that
  uses more than two features would fix that; this one cannot.
- Dates are relative to when the database is seeded, so the 12-month history is always current. Amounts are fixed per person.

## Local note

Start the providers with `.env` but override the callback address, or the bank's approval goes to itself:

    PLATFORM_CORE_BASE_URL=http://host.docker.internal:3000 docker compose -f infra/docker/docker-compose.providers.yml --env-file .env --profile scoring up -d
