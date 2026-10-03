# New applications

Staff can capture a loan application in the portal (`/new`). It is saved, appears in the queue, and opens as a case that
can be scored.

## The flow

1. **Loan product**: BNPL, car loan, home loan or SME lending. The choice sets the amount limits, the tenures offered, which
   data providers are asked, and what step 8 collects.
2. Applicant, residence, employment, income and existing exposure (as before).
3. **Financing request**: amount and tenure limited to the product (BNPL Rs 10k to 1M; car Rs 300k to 15M; home Rs 1M to
   100M with 5 to 20 year tenures; SME Rs 500k to 100M).
4. **Product details**: vehicle (car), property (home), business registration number and financials (SME), or optional
   merchant details (BNPL). These are what scoring needs beyond the common loan context.
5. Bank consent, documents, declarations, submit.

The applicant step can be filled from any of the 100 seeded people (`SEEDED_APPLICANTS.md`). Only they have records at the
data providers, so only they can be scored; anyone else is saved but has nothing to score against.

## Where it is stored

| Mode | Where | Visible to |
|---|---|---|
| live (`NEXT_PUBLIC_DATA_SOURCE=live`) | platform-core `applications` table (Postgres) | every staff user |
| mock (default, no backend) | this browser's localStorage | that browser only |

API (staff-authenticated: partner bearer token plus `x-staff-token`): `POST /v1/applications`, `GET /v1/applications`,
`GET /v1/applications/:idOrReference`, `PATCH /v1/applications/:idOrReference` (status, assignee). A missing product detail is
a 400 naming the fields. References are `APP-YYYY-NNNNN` from a database counter, starting at 01001 so they never collide with
the fixed demo cases (00448 to 00481). The table is created by TypeORM on first start; there is no migration step.

## Scoring a new case

The Decision tab's live panel scores the application as itself: its own CNIC (the business registration number for SME), the
income it declared, and the product details it captured. The `NEXT_PUBLIC_LIVE_DEMO_CNIC` override applies only to the fixed
demo cases.

## Known limits

- A scoring result and a recorded decision live in the browser session. They are not saved: after a reload the case is back to
  "Pending". The applications table stores the application, not the decision.
- The queue also lists the 12 fixed demo cases (always mock), so a real application sits among them.
- Receivable and payable ageing, which SME scoring accepts, is not collected at intake (it is sent as zeros).
