# Gallios v1: Software Requirements Specification (v2)

Product scope and requirements for v1, written from the side of the people who use Gallios. Decided 2026-11-08.

**How to use this document**

- This is the source of truth for what Gallios v1 should do. It replaces the scope in `docs/srs.md` (v1.8) and the other
  files in `docs/`, which describe an earlier build that drifted out of scope.
- The code is the source of truth for what Gallios does today. Each requirement in §8 carries its status against the
  code at `5a4b87c`, and the `AUDIT.md` IDs that cover the gap.
- `docs/poly_docs/` describes the full PolychoronAI vision. v1 builds a small slice of three of its platforms (§2).
- Engineering design (endpoints, token formats, schemas) is left out on purpose. Settle it per requirement when the
  work starts.

## 1. The product

Gallios is an open-finance API for lenders in Pakistan. A fintech sends a loan applicant through Gallios's consent
screens. The applicant chooses which of their banks, wallets, telcos, utilities, brokers and e-commerce stores to
share from (plus the credit bureau and FBR), and approves. Gallios pulls that data once, turns it into lending
attributes, scores it for the loan product, and returns the assessment to the fintech.
**The fintech makes the lending decision. Gallios never approves or declines.**

What each side gets:

- **Fintech:** a fast, explainable read on an applicant's ability and willingness to repay, built from data it can't
  easily collect itself, with no document collection. It can safely approve applicants with little bureau history but
  plenty of financial activity, whom it would otherwise turn away.
- **Applicant:** a loan decision without gathering bank statements, salary slips and bills, and control over what is
  shared and with whom.

Gallios sells one thing: consented data turned into a credit assessment. An assessment is a score, a risk band, reason
codes, affordability figures, data confidence, and the attributes behind them. Aggregation and scoring are one product.

## 2. Where v1 sits in PolychoronAI

| Platform | In v1 | Not in v1 |
|---|---|---|
| **OFDP** (Open Finance & Data) | L1 connectivity to 28 stubbed institutions in 8 domains; L2 consent (capture, verify, revoke, audit trail); L3–L5 aggregation, normalization, derived attributes; L9 API, sandbox, fintech onboarding, webhooks; L10 audit logs, data minimization | L6 continuously updated customer profile; L7 knowledge graph; L8 forecasting models; L11–L12 copilots and shared services; monetization; event streaming; document intelligence |
| **CRP** (Credit & Risk) | L2 financial intelligence; L4 scoring, affordability, reason codes, confidence; part of L10: decision audit trail, model card | L1 KYC; L3 origination; L5 portfolio risk; L6 fraud and AML; L7 credit operations; L8 portfolio; L9 collections; L11 copilots; pricing |
| **AIP** (API Intelligence) | Layer II developer portal, interactive docs, sandbox, sample app; Layer III webhooks; Layer IV per-fintech credentials, rate limits, audit trail; Layer V tracing, per-fintech request log | Layers I and VI–VIII: discovery and catalog, autonomous operations, self-maintaining APIs, analytics and optimization |

## 3. Users

| User | Who | What they need from Gallios |
|---|---|---|
| Fintech developer | Engineer integrating Gallios into the fintech's app | Get credentials, read docs, test in a sandbox, see what each request did |
| Fintech risk team | Credit officers who set lending policy | Scores, reasons and attributes they can feed into their own policy and defend to a regulator |
| Applicant | An individual (BNPL, car, home) or a business (SME) | A fast decision, no paperwork, a clear view of and control over what is shared |
| Institution | Banks, bureau, FBR, telcos, wallets, utilities, brokers, e-commerce (all stubbed in v1) | Release data only under a consent the applicant gave them, to the requester it was given to |
| Gallios operator | The Gallios team | Onboard fintechs, spot failing providers, prove every data pull had consent |

## 4. Who gets scored

Gallios scores **financially active applicants**: anyone whose consented data meets the product's minimum data
requirement, whether or not they have a credit-bureau history.

- A thin bureau file (little or no loan history) is not a reason to refuse. Thin-file applicants, with little bureau
  history but rich bank, wallet, telco, bill and tax data, are where Gallios adds the most value. For applicants with a
  long bureau history, the fintech can already get most of the picture from the bureau itself.
- Below the minimum, Gallios returns `insufficient_data` and lists what is missing. It never returns a guessed score.
- Each product's minimum is the domains that must return data: banking for every product, plus FBR for car loans.
  v1 has no minimum months of history (DAT-7).

## 5. Products

All four products are full journeys in v1. SME lending is the lead: if one product has to be the most polished, it is
this one.

| Product | Applicant | What the lender needs to know | Domains (current config) |
|---|---|---|---|
| **SME lending** (lead) | A business; each institution decides who may act for it (Q4) | Revenue level and trend, cash flow and seasonality, working capital, existing obligations, tax compliance | banking, bureau, fbr, ecommerce, utility |
| BNPL | Individual | Can they repay a small amount over a few months: income against spending, wallet activity, existing short-term credit, stability | banking, wallet, bureau, telco |
| Car loan | Individual | Can they carry a multi-year instalment: stable income, debt burden, down payment, tax-filer status | banking, bureau, fbr |
| Home loan | Individual | Long-term income stability, debt burden over a long tenure, loan-to-value, assets, bill-payment record, tax-filer status | banking, bureau, fbr, utility, investment |

v1 keeps the variables, knock-outs and domain lists the current scorers use (Q2). They are illustrative: they were not
taken from SBP's Prudential Regulations, and nothing in the product, docs or demo may claim they were (SCO-2).

## 6. The end-to-end journey

1. **The fintech signs up.** It registers in the developer portal, gets sandbox credentials, and subscribes to the
   products it needs.
2. **An applicant applies at the fintech.** The fintech's backend asks Gallios to start a consent session for this
   applicant and product.
3. **The applicant consents on Gallios's consent screens.** They see the fintech's name, the product, the purpose, the data that
   will be read from each domain, and that access is one-time. They pick their institutions, authenticate at each one,
   and approve.
4. **Gallios pulls once.** It reads each consented institution's data, normalizes it and derives the attributes.
5. **Gallios scores** and returns the assessment to the fintech.
6. **The fintech decides** in its own system. The demo fintech app shows this step.
7. **Afterwards,** the applicant can see what was shared and with whom, the fintech can see the request in its log, and
   the operator has an audit record of every pull.

## 7. What ships

| Surface | For | Notes |
|---|---|---|
| Public API | Fintech developers | The product |
| Consent screens | Applicants | Part of the API product: the fintech opens them from its app, Gallios runs them |
| Docs website | Fintech developers | Every call, with working examples, including the consent flow (ACC-4). Its signed-in part is the developer portal |
| Developer portal | Fintech developers | The signed-in part of the docs website, where sign-up lives. Small: register, credentials, subscriptions, request log, sandbox applicants |
| Business website | Fintechs considering Gallios | Static: what Gallios does, the four products, links to the docs and sign-up |
| Demo fintech app | Viva and bank demos | Not part of the product. The current `gallio-web` portal, cut down. Uses only the public API and its own credentials, and is labelled as a demo |

Gallios does not ship an underwriting platform for lenders. Case queues, intake forms and decision panels belong to the
fintech, and survive only inside the demo app.

## 8. Requirements

**Priority:** Must = v1 fails without it. Should = expected for a demo we'd show a bank. Could = if time allows.

**Status** against the code at `5a4b87c`: Exists = works as required. Partial = part of it works. Wrong = built, but
behaves against the requirement. Missing = not built.

### ACC: Fintech access and developer experience (AIP)

| ID | Requirement | Pri | Status | AUDIT |
|---|---|---|---|---|
| ACC-1 | A fintech can register and get its own sandbox credentials without the Gallios team editing config | Must | Partial: exists through the API: `POST /v1/fintechs` takes a name, email and password and returns sandbox credentials, the secret shown once (#24). Credentials are checked against a fintech table, with a seeded demo fintech and no shared config secret (#23). Missing: the sign-up page, which comes in the developer portal (spec 5) | P1 |
| ACC-2 | Secrets never reach a browser, and a fintech can rotate its own | Must | Partial: secrets are stored hashed and checked in constant time (S10, fixed in #23). A fintech rotates its own secret through the API: a developer signs in with email and password, and a rotation stops the old secret and every access token issued before it at once (#25). Browsers may call the API only from sites on `CORS_ALLOWED_ORIGINS` (empty by default, so no browser access) (#28). Still wrong: the demo app still ships its secret in the browser bundle until spec 6 | S4 |
| ACC-3 | Sign-up needs no product. A fintech then subscribes to any number of products, whenever it likes, and can call only those. Products will be sold separately; v1 charges nothing (§9) | Should | Exists | P1 |
| ACC-4 | Interactive docs cover every call, including the consent flow, with working examples | Must | Partial: Swagger exists; the README example fails | P1, B13 |
| ACC-5 | Documented sandbox applicants for every product and outcome, including insufficient-data cases and thin-file applicants: a new archetype with years of bank, wallet, telco and bill history and little or no bureau history, built from the fields the stubs already have (Q3) | Must | Partial: 100 seeded people and about 20 businesses exist but aren't documented as a sandbox. The "thin" archetype has short relationships everywhere, so thin-file applicants aren't represented | none |
| ACC-6 | The developer portal shows the fintech's credentials (never the secret) and a log of its requests (product, outcome, time taken, failed providers) | Should | Missing | P2 |
| ACC-7 | Rate limits apply per fintech | Could | Exists: product API calls are limited per fintech, 100 a minute by default (`FINTECH_THROTTLE_LIMIT`), one allowance across all its products. Sign-up, sign-in and the token call stay limited per IP address (#29) | none |

### CON: Consent (OFDP L2)

| ID | Requirement | Pri | Status | AUDIT |
|---|---|---|---|---|
| CON-1 | The fintech starts consent for a named applicant and product; the applicant completes it on Gallios's consent screens | Must | Wrong: Gallios staff start it, and the scoring call takes the fintech's word for which institutions are consented | P1 |
| CON-2 | The consent screens show the requesting fintech, the product, the purpose, the data read from each domain, and that access is one-time | Must | Missing: the bank page shows a title and an OTP box | none |
| CON-3 | The applicant picks which institutions to share from in each required domain | Must | Missing | P1 |
| CON-4 | The applicant authenticates at each institution, and the institution, not Gallios, grants the access | Must | Wrong: banks only, and Gallios signs the token banks accept, with a secret they all share | S3 |
| CON-5 | No data is pulled from any provider, in any domain, without a granted consent for that applicant, institution and domain | Must | Wrong: only banking needs consent; the other 7 domains are pulled for any CNIC | S1 |
| CON-6 | An access grant works only for the applicant and institution it was granted for | Must | Wrong: the banks and the connector don't check which applicant or institution a grant was for | S2 |
| CON-7 | Access is one-time: used up exactly once by the first successful pull, even under concurrent requests. A pull that fails because a provider was down doesn't use it up. The lifetime is a setting, so it can change once the legal position is clear (Q1) | Must | Partial: single-use for banks, but not atomic, and the debug route never spends it | S7, S8 |
| CON-8 | The applicant can revoke an unused consent, and revocation takes effect everywhere immediately | Should | Wrong: revoking needs a Gallios staff login, and issued grants stay valid until they expire | S3 |
| CON-9 | The applicant can see what they shared, with whom and when, through a link from the consent confirmation | Should | Missing | none |

### DAT: Data and attributes (OFDP L1, L3–L5)

| ID | Requirement | Pri | Status | AUDIT |
|---|---|---|---|---|
| DAT-1 | Connect to 28 stubbed institutions across 8 domains through one normalized format | Must | Exists | none |
| DAT-2 | When a provider fails or refuses, the assessment still returns within a time budget, with that domain marked degraded and the reason | Must | Partial: degraded domains work; provider timeouts are missing and inconsistent | B7 |
| DAT-3 | Businesses are identified as businesses, individuals as individuals | Must | Wrong: business IDs are labelled individual | B9 |
| DAT-4 | Data from several institutions in one domain is combined (salary found at any bank, longest history) | Should | Wrong: only the alphabetically first bank is read | B10 |
| DAT-5 | The assessment includes the attributes behind the score: income and its stability, cash flow, existing obligations, bill-payment record, tax-filing status, business revenue and trend | Must | Partial: computed internally, but only an internal debug route exposes them | none |
| DAT-6 | Only derived attributes leave normalization. Raw provider records aren't passed on, and Gallios stores no application or intake data | Should | Wrong: raw records pass through, and platform-core stores full intake forms | S12, P3 |
| DAT-7 | Each product checks its minimum data: banking data for every product, plus FBR data for car loans. Below it, the result is `insufficient_data` and names the missing domains | Must | Wrong: the scorers make these checks but return `declined` | none |

### SCO: Scoring and explanation (CRP L2, L4)

| ID | Requirement | Pri | Status | AUDIT |
|---|---|---|---|---|
| SCO-1 | Each product returns a score, a risk band, and knock-outs (for example, an open default). Gallios never returns approve or decline | Must | Wrong: returns a `declined` band and a recommended credit limit and tenure, which are decisions. They should become affordability figures (SCO-3) | none |
| SCO-2 | Each product's variables, knock-outs and minimum data are the ones the current scorers use, documented per product and labelled illustrative, not regulatory (Q2) | Must | Partial: the variables and knock-outs exist in the scorers but are documented only in code, and the SME knock-out named after the director reads the business's own bureau record; minimum data is missing (DAT-7) | A1, B11 |
| SCO-3 | Affordability is correct: the instalment includes the interest or profit rate, which the fintech sends with each request (required for car, home and SME; BNPL may send 0; Gallios never assumes a rate), and the assessment returns the debt burden ratio, the maximum affordable instalment and amount, and loan-to-value for car and home | Must | Wrong: the instalment ignores interest (a 20-year home loan's is about 4× too low), and requests carry no rate | B4 |
| SCO-4 | Every assessment has stable reason codes for its top drivers, derived from the rules and the model, and the plain-language explanation is written from those codes only | Must | Wrong: the explanation is free LLM prose, with no codes | A4 |
| SCO-5 | Explanations never expose internal errors. Without the LLM, a template explanation is built from the reason codes | Must | Wrong: LLM error text reaches the fintech and is cached for 24 hours | B5 |
| SCO-6 | Every assessment states its data confidence: which domains were present or degraded, and how much history there was | Must | Partial: degraded domains only | none |
| SCO-7 | The model is trained on the attributes Gallios actually produces, evaluated on held-out data and documented in a model card. Otherwise the product is presented honestly as a rules scorecard | Must | Wrong: a model with only 2 inputs, trained on a US dataset with a synthetic label, which rarely changes an outcome | A1, A2, A3 |
| SCO-8 | The same inputs give the same assessment, and every assessment says which engine and version produced it | Must | Exists | none |

### OPS: Delivery, audit and operations

| ID | Requirement | Pri | Status | AUDIT |
|---|---|---|---|---|
| OPS-1 | Errors use stable codes a fintech can handle | Must | Exists | none |
| OPS-2 | The fintech is notified when a consent completes, is revoked or expires, and when an assessment is ready | Should | Missing | P1 |
| OPS-3 | Every data pull leaves an audit record: which fintech, whose data, which consent, which institution, and the real outcome (success, failed, refused) | Must | Wrong: every source is recorded as successful, and non-banking pulls have no consent to record | B3, S1 |
| OPS-4 | The operator can disable and re-enable a fintech (a script is fine for v1) | Should | Exists: the `fintechs` script (README); a disabled fintech gets `FINTECH_DISABLED` for a token and for its existing access tokens (#27) | P1 |
| OPS-5 | The operator can see failure rates per provider | Could | Missing | none |

### DEM: Demo

| ID | Requirement | Pri | Status | AUDIT |
|---|---|---|---|---|
| DEM-1 | The demo fintech app uses only the public API, the consent screens and its own credentials, and is labelled as a demo | Must | Wrong: the portal is a staff tool holding Gallios's secret, and falls back to a mock session when the backend is down | P2, S4, S5 |
| DEM-2 | The deployed demo shows real backend results, and anything mocked is labelled | Must | Wrong: the deploy runs on client-side mock data, and the default local setup returns hardcoded scores | P2, B2, E6 |
| DEM-3 | Each product has a scripted demo with three applicants: a low-risk thin-file applicant, a high-risk applicant, and one with insufficient data | Should | Missing | none |

AUDIT items not tied to a requirement are engineering hygiene and don't change scope: S6, S9, S11, B1, B6, B8, B12,
B14, E1–E5.

## 9. Out of scope for v1

- Real integrations with banks, the bureau, FBR or anyone else, and real SMS OTP. Providers stay stubs (OTP `000000`).
- Lender-side tools: origination, case management, approval workflows, pricing, disbursement, portfolio monitoring,
  collections. Only the demo app touches these.
- Identity verification and KYC; fraud and AML screening.
- Repeat or ongoing access to an applicant's data, until the legal position is checked (Q1).
- Billing, pricing and metering.
- Free data products, such as spending trends. v1's products are the four assessments.
- Compliance review of fintechs before they get access. It's a back-office process, outside the product.
- Knowledge graphs, event streaming, copilots, autonomous API operations, API catalogs.
- Applicant disputes and data correction.
- Owner or guarantor data for SME applicants. v1 assesses the business's own data only (Q4).
- Production concerns: scaling, high availability, Kubernetes, HSMs.

## 10. Open questions

| ID | Question | Answer |
|---|---|---|
| Q1 | How long may consent last under Pakistani law (SBP rules on data sharing, data-protection legislation)? | Resolved 2026-11-08: no legal input is available, so v1 keeps what the repo does: one consent per pull, used once. |
| Q2 | For each product: which variables, which knock-outs (debt burden caps, down payment or loan-to-value, tenure and amount limits), and what minimum data? | Resolved 2026-11-08: no legal input is available, so v1 keeps the variables and knock-outs the current scorers use, labelled illustrative (§5, SCO-2). Minimum data is the domains the scorers already require (§4, DAT-7). |
| Q3 | Do the stub providers and the synthetic population carry the fields Q2 needs? | Resolved 2026-11-08: v1 uses the fields the stub providers already have. No new provider fields. |
| Q4 | For SME lending, who consents (an authorised owner?), and does the assessment use the owner's personal data as well as the business's? | Resolved 2026-11-08: each institution decides who may authorise access to a business account it holds, and Gallios records no owners. v1 assesses the business's own data only; owner or guarantor data is out of scope (§9). |
| Q5 | How does the applicant identify themselves on the consent screens before authenticating at each institution? | Resolved 2026-11-08: they don't sign in to Gallios. The fintech names the applicant when it starts the consent session, the session's link expires and serves one application, and each institution checks the account holder by OTP (`docs/adr/0001-consent-screens-and-institution-authentication.md`). |

## 11. v1 is done when

1. A developer outside the team can go from sign-up to a first sandbox assessment using only the docs and the portal.
2. All four products run end to end through the demo fintech app, with consent for every domain.
3. Tests show that no data is pulled from any domain without a valid consent for that applicant and institution.
4. Every assessment carries a score, risk band, reason codes, affordability figures and data confidence, and each
   product's knock-outs are documented and labelled illustrative.
5. Each product has a scripted demo covering a low-risk thin-file applicant, a high-risk applicant and insufficient
   data.
6. A fresh clone runs by following the README, and returns real scores, not hardcoded ones.

## 12. Build plan

v1 is built as seven specs, each split into tickets on GitHub. A spec starts once the specs in "After" are done, so
spec 3 can run alongside specs 1 and 2. DAT-1 and OPS-1 already exist.

| # | Spec | Requirements | AUDIT | After |
|---|---|---|---|---|
| 0 | Foundation: the stack starts and scores are real (tickets only, no spec) | §11 #6, apart from the README's example call (spec 5) | B1, B2, B6, E1 | none |
| 1 | Fintech access | ACC-1 (sign-up API), ACC-2, ACC-3, ACC-7, OPS-4 | P1 (fintech accounts), S4 (CORS), S10 | 0 |
| 2 | Applicant consent | CON-1 to CON-9 | P1 (consent), S1, S2, S3, S7, S8, S9, B8 | 1 |
| 3 | Credit assessment | SCO-1 to SCO-8, DAT-3 to DAT-7 | B4, B5, B9, B10, B11, S12, A1 to A4 | 0 |
| 4 | Reliability, audit and webhooks | DAT-2, OPS-2, OPS-3, OPS-5 | B3, B7, P1 (webhooks) | 2 |
| 5 | Docs, developer portal, business website, sandbox | ACC-1 (sign-up page), ACC-4, ACC-5, ACC-6 | P2, B13 | 1, 2 |
| 6 | Demo fintech app | DEM-1 to DEM-3 | P2, S4 (secret in the browser), S5, E6, B14, P3 | 2, 3, 5 |

S6, S11, B12 and E2 to E5 stay in `AUDIT.md` as hygiene outside the specs.
