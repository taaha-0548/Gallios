# ABL hackathon redesign — notes

Working log for the `abl-hackathon` branch redesign (brief pasted into the
conversation on 2026-09-26). Updated after every phase, per the brief's §0
"How to work."

## Current structure (read before Phase 1 started)

`apps/gallio-web` — Next.js 14 (App Router, all pages `'use client'`), React
18, Tailwind 3, shadcn/ui on Radix, lucide-react, TanStack Query, vitest.

- **`app/`** — `login`, `applications` (list + `[id]` case detail), `new`
  (intake), `settings`. `layout.tsx` wraps everything except `/login` in
  `AppShell`. `middleware.ts` gates every route except `/login`/`_next`/`api`
  behind a `gallio.hasSession` cookie hint (the real session lives in
  `sessionStorage`, read client-side — see `lib/session.ts`).
- **`components/`** — `AppShell` (nav), `ApplicationTable` (hardcoded sample
  rows), `RiskDashboard` (score + explanation + flags), `ScoringPlayground`
  (the ~1300-line product-selector + loan-parameter + car-loan-detail form +
  pipeline-status panel), `ConnectionsPanel` (consent request/poll/revoke UI),
  `RevokeConsentDialog`, `Surface` (`Panel`/`Group`/`Row` primitives),
  `StatusPill`, `Spinner`, `GallioMark`. `components/ui/*` is shadcn-generated
  (button, badge, dialog, alert-dialog, dropdown-menu, sheet, sonner, table,
  form, label) — color-only, no hardcoded layout, so re-theming happens
  through CSS variables, not component rewrites.
- **`lib/`** — `api.ts` (JWT + `executeScoring`, real `ScoringResponse`
  shape), `consents.ts` + `hooks/useConsent.ts` (full consent CRUD + polling,
  already real, not mocked), `registry.ts` (8 domains, 4 use cases, 28
  institutions — real data, not placeholder), `session.ts`, `staffAuth.ts`,
  `carLoanForm.ts` (the car-loan-specific form state, ~600 lines), `utils.ts`
  (`cn`).
- **`packages/connector-contracts/src/index.ts`** — the real backend contract
  types: `UseCaseKey = 'bnpl' | 'car_loan' | 'home_loan' | 'sme_lending'`,
  `AggregatedData` (has `degraded_domains: DataDomainKey[]` already — the
  "degraded data source" UI state in brief §8 has a real signal to bind to),
  `NormalizedFragment`, `HolderStatus`.

**No `personal_finance` use case exists anywhere in the backend.** The brief's
Application/Decision/Intake screens are written against ABL's real "Personal
Finance" product, but `UseCaseKey` only has `bnpl | car_loan | home_loan |
sme_lending`. Per the brief ("do not change backend services except shared
TS types") and its own data-layer design (§10 — mock/live switch via
`NEXT_PUBLIC_DATA_SOURCE`), this is handled by design: the case workspace and
intake flow are built against the mock fixtures as "Personal Finance", and
only `car_loan` (closest existing real analog) can ever call live
`executeScoring`. This is not a blocker, just recorded so nobody is surprised
`executeScoring('personal_finance', ...)` doesn't exist server-side.

**Verified against `apps/ai-core/app/scoring/*.py` before trusting the
brief's specific numeric claims** (all four agents: `bnpl_agent.py`,
`car_loan_agent.py`, `home_loan_agent.py`, `sme_lending_agent.py`):
- Score range is 300–900 (not "~500–900" as the brief's prose estimated).
- Segment cutoffs are `>=700` low_risk, `>=560` medium_risk, else high_risk —
  identical across all four agents. The old UI's "/1000" gauge and 700/500
  cutoffs were both wrong, confirming the brief's claim.
- Every flag string emitted is lowercase snake_case
  (`high_dti_hard_stop`, `declared_income_below_bank_estimate`, ...) — never
  contains `HARD_STOP` or `DEGRADE` as an uppercase substring. The old
  `RiskDashboard.tsx` severity check (`flag.includes("HARD_STOP")`) could
  never match anything real, confirming the brief's "every flag renders
  green" bug claim exactly.
- Each product has its own hard-stop DTI/LTV, distinct from the SBP 40%
  guidance figure the brief wants shown on the DBR chart: bnpl 65%, car_loan
  55% (+ LTV 90%), home_loan 50% (+ LTV 85%), sme_lending debt-to-equity 3.0x
  (no personal DTI hard-stop). See `lib/policy.ts`'s module comment for why
  these two "40%-ish" numbers must not be conflated.
- No fee, processing-charge or FED calculation exists anywhere in the backend
  — the brief's "16% FED" decision-banner copy is illustrative, not a real
  figure from this codebase. See `lib/policy.ts` and "Open questions" below.

## Open questions (blocking specific phases, not Phase 1)

1. **ABL Personal Finance application form.** §7.4 (Application tab grouping)
   and §7.5 (9-step intake flow) are written against this form's real
   sections (§1–§21, "Company fax" as an example obsolete field, Urdu
   sub-labels). It wasn't attached. I have not fabricated a bank form and
   presented it as ABL's real one — that would be a real credibility risk in
   front of ABL bankers/judges. **Needed before Phase 4's Application tab and
   Phase 6's intake flow can be built as specified.** Everything else in
   Phases 1–5 is unblocked and proceeding without it.
2. **Real schedule of charges (processing fee %, FED/tax treatment).** Needed
   before the Decision banner's "net disbursement after fees" figure can be
   real rather than the clearly-commented placeholder in `lib/policy.ts`
   (`PLACEHOLDER_PROCESSING_FEE_RATE`, `PLACEHOLDER_FED_RATE`).
3. **Additional reference screenshots.** Only one was attached (an Alloy
   entity-risk-rating screen — saved to `docs/design-refs/`
   `alloy-entity-risk-rating.png`). Taktile, Unit21, Sardine, Provenir, nCino
   and Plaid were named but not attached. The brief's written spec (§3–§9) is
   detailed enough to build from directly, so this isn't blocking, but if the
   decision-flow canvas (Phase 6) doesn't match what you have in mind once
   built, more Taktile screenshots specifically would help most — that's the
   pattern the canvas is closest to.

## Phase 1 — Foundation (done)

**Tokens.** `app/globals.css` fully replaced: light theme per brief §3.1
(canvas/surface/border/text scales, accent, five status pairs, six category
tile pairs), the shadcn alias layer (`--primary`, `--popover`, etc.)
re-pointed at the new tokens rather than rewritten, `--radius`/`--radius-panel`
per §3.3's 8px/10px split. Global `tabular-nums` and a
`prefers-reduced-motion` block added (both were brief requirements with no
existing equivalent).

**Fonts.** `app/layout.tsx`: Inter (400/500/600) replaces Public Sans,
JetBrains Mono replaces Geist Mono (reserved for data references only — never
amounts/dates/CNICs/IDs, which use the body font + `tabular-nums`), Noto
Nastaliq Urdu added for the intake form's Urdu sub-labels (not used yet —
first consumer is Phase 6). `geist` and `framer-motion` removed from
`package.json` (both confirmed fully unused by grep before removal —
`framer-motion` had already been stripped from every component in a prior
session's "remove AI-slop" pass).

**Tailwind mapping.** `tailwind.config.ts` rewritten: canonical brief-vocabulary
keys (`canvas`, `surface.muted`, `border.strong`, `text.secondary`/`.tertiary`,
`accent.hover`/`.subtle`/`.text`, `success`/`warning`/`danger`/`info`/`neutral`
+ their `.bg` pairs, `category.*`) plus the exact six-token type scale
(`caption`/`body`/`body-strong`/`title-sm`/`title`/`figure`). **Deliberate
choice:** old Tailwind keys (`background`, `muted`, `status.pending` etc.) and
old fontSize keys (`micro`/`md`/`display`/`display-sm`) were kept as
documented "legacy — do not use in new code" aliases pointing at the same new
color values, rather than deleted outright. Deleting them today would have
required touching every not-yet-rebuilt screen's markup in this same pass —
mechanical, unaccompanied-by-an-actual-rebuild churn across ~104 arbitrary
`text-[Npx]` classes and every `text-muted`/`bg-background` reference in
`ApplicationTable.tsx`, `ScoringPlayground.tsx`, `ConnectionsPanel.tsx`, etc.
Those screens get properly rebuilt to the new component library in Phases
3–6 anyway (per §12); doing a blind rename now would be wasted effort ahead
of that. Net effect: **the entire app already renders in the new light theme
today** (verified — see below), even though most screens' internal structure
hasn't changed yet.

**Font-size lint rule.** `tooling/scripts/check-arbitrary-font-sizes.mjs`
(new) greps `apps/gallio-web/{app,components}` for `text-[Npx]`/`text-[Nrem]`,
wired as `pnpm --filter gallio-web check:font-sizes`. Reports and exits 0 by
default (a `--strict` flag exits 1 instead) — **current baseline: 104
violations**, entirely in files scheduled for a full rebuild in Phases 3–6
(`ScoringPlayground.tsx`, `ApplicationTable.tsx`, `ConnectionsPanel.tsx`,
`StatusPill.tsx`, one in the generated `ui/button.tsx`). Making this
hard-fail today would break the build for unrelated reasons; it should
switch to `--strict` once this count reaches 0.

**`lib/labels.ts` (new).** Every flag/reason/segment dictionary entry was
taken from grepping the real values `apps/ai-core/app/scoring/*.py` emits —
27 flag codes, 11 reason codes — not invented. This directly fixes the
"every flag renders green" bug: severity now comes from this dictionary, not
an uppercase-substring check against lowercase strings.

**`lib/policy.ts` (new).** Score range/cutoffs and each product's hard-stop
DTI/LTV, sourced from the same agents (see "Verified" above). Fee/FED
constants are explicitly commented as placeholders pending real figures (Open
question #2).

**App shell.** `AppShell.tsx` rebuilt: 56px icon rail (Home, Queue, New
application, Decision flow, Analytics, Consents — icons only, `aria-label` +
`title`, active state = `accent-subtle` square) + a 56px top bar (product
mark + inert search/comments/history icon buttons). **Scoping decision:** the
brief's top-bar mock also shows a per-case breadcrumb, version pill and
status chip — those are page *content*, not shell chrome (a Queue or Settings
page has no case to show a breadcrumb for), so they're deferred to the
bespoke `CaseHeader` component Phase 4 builds for the case workspace, not
built into this persistent shell. Search/comments/history are visually
present but functionally inert — no behavior specified for them yet beyond
appearing in the brief's ASCII mock.

**`PageHeader` + `PageContainer` (new).** Shared header/content-column for
list-style pages, used now by `applications`, `new`, `settings` (each just
gets the new chrome; their internal content is untouched, pending their own
rebuild phase). `applications/[id]` (the case workspace) intentionally does
**not** use `PageContainer` — it's a full-width workspace page per §4, so it
kept its existing full-bleed layout with matching 24px padding added.

**Placeholder pages.** `/flow`, `/analytics`, `/consents` created (each a
`PageHeader` + new `EmptyState` component + a one-line note on which phase
builds it for real) so the icon rail has nowhere to 404 to. `EmptyState`
itself (icon, title, one line, optional action — brief §5.2) was pulled
forward from its listed phase because these three pages needed *something*
to render; it's simple enough that building it once now is strictly better
than three ad-hoc copies.

**`/dev/components` gallery (new).** Color swatches, one category tile
(pattern shown for the rest, described in text — building all six now would
duplicate work Phase 5 does anyway once real node types exist), the six-step
type scale, Button variants, Badge variants, StatusPill tones, the
DecisionBadge color→icon mapping (component itself isn't built until Phase
4 — this is a preview of the mapping only), Panel/Group/Row, EmptyState.
Returns 404 outside development via `notFound()` — **confirmed** in the
production build output (`.next/server/app/dev/components.html` literally
contains "This page could not be found"; `next build`'s route-size table
doesn't visually flag this, so don't trust that table alone for this check).

**Existing primitives touched (2 files only, both explicitly "shared
primitive" work, not screen rebuilds):**
- `Surface.tsx`: `Panel` now uses `rounded-lg` (10px, the new panel radius)
  instead of the old flat `rounded` + `shadow-panel` (shadow-panel now
  resolves to `none` per brief §3.3 — cards get a border, not a shadow).
  `Group`'s title lost its all-caps/tracked-letter-spacing treatment (brief
  §1 explicitly calls this out as wrong) — now sentence-case `text-caption`.
- `AppShell.tsx` — see above.

**Dependencies.** Added exactly the five brief §11 pre-approved packages
(`recharts`, `@tanstack/react-table`, `@xyflow/react`, `@dagrejs/dagre`,
`date-fns`) via `pnpm install`; none are consumed by any component yet
(that starts in Phase 2's data layer and Phase 3's DataTable). Removed
`geist`, `framer-motion`.

### Contrast check (brief §3.1's requirement)

Computed WCAG 2.1 contrast ratios (relative luminance formula) for every real
text/background token pair in the new palette:

| Pair | Ratio | AA body (4.5:1) | AA large/UI (3:1) |
|---|---|---|---|
| text on canvas | 16.84 | PASS | PASS |
| text on surface | 17.74 | PASS | PASS |
| text-secondary on surface | 7.56 | PASS | PASS |
| text-tertiary on surface | 4.83 | PASS | PASS |
| text-tertiary on canvas | 4.59 | PASS | PASS |
| accent-text on surface | 7.90 | PASS | PASS |
| accent (as text/icon) on surface | 6.29 | PASS | PASS |
| white on accent (primary button) | 6.29 | PASS | PASS |
| white on accent-hover | 7.90 | PASS | PASS |
| success on success-bg | 4.76 | PASS | PASS |
| warning on warning-bg | 4.84 | PASS | PASS |
| danger on danger-bg | 5.91 | PASS | PASS |
| info on info-bg | 6.16 | PASS | PASS |
| neutral on neutral-bg | 6.87 | PASS | PASS |
| text on accent-subtle (selected row/nav) | 15.86 | PASS | PASS |
| border on surface | 1.24 | fails, but exempt | fails, but exempt |
| border-strong on surface | 1.47 | fails, but exempt | fails, but exempt |

Every real text pair passes AA at both thresholds. The two border pairs are
hairline dividers/input outlines, not text or the kind of essential UI
boundary WCAG 1.4.11 targets — treated as decorative, consistent with
Stripe/Linear/Notion's own hairline conventions, not a real accessibility gap.
If an actual input focus-state border or a required-field indicator ever
needs to *carry meaning* on its own, that pair should be re-checked against
3:1 at that point.

### What was verified before calling Phase 1 done

- `npx tsc --noEmit` — clean.
- `npx vitest run` — all 10 existing test files / 32 tests pass, including
  `AppShell.test.tsx` (rewritten to match the icon-rail — see below).
- `npx next build` — succeeds; `/dev/components` confirmed 404 in the static
  output (see above).
- Every touched/new route (`/`, `/applications`, `/applications/[id]`,
  `/new`, `/settings`, `/flow`, `/analytics`, `/consents`, `/dev/components`)
  fetched with `curl` against the dev server and confirmed HTTP 200 (or the
  intended 404 for `/dev/components` in production) with the expected
  content strings present.
- **Not done: an actual visual screenshot review.** The Claude-in-Chrome
  browser extension wasn't connected in this environment this session, so
  the brief's "take screenshots, review against the brief, fix what doesn't
  match" step could not run. Everything above confirms the pages render
  without errors and contain the right elements/text, but I have not
  eyeballed spacing, alignment or visual polish myself. **Recommend running
  `pnpm --filter @gallio/gallio-web dev` and looking at `/dev/components`,
  `/applications`, and `/new` before treating Phase 1 as visually approved.**

### Test changes

`AppShell.test.tsx` rewritten: the shell moved from a labelled sidebar to an
icon rail, so "renders the three nav items" (which asserted visible text like
`screen.getByText('Applications')`) no longer applies — nav items are icon
buttons identified by `aria-label`/`title`. Rewrote to assert
`getByLabelText(...)` for all six rail items, and changed the "renders the
signed-in staff name" test to check the avatar button's initials (`"AK"`)
rather than a visible full name, since the full name now only appears inside
its dropdown menu (not asserted — opening a Radix portal-based dropdown in
jsdom adds fragility for limited value here).

## Phase 2 — Data layer (done)

**`lib/types/case.ts` (new).** Every view-model type from brief §10:
`CaseSummary`, `CaseDetail`, `Applicant`, `ConsentRecord`, `BankDataSummary`
(+`BankAccountSummary`/`CashFlowMonth`/`DailyBalancePoint`/`IncomeSource`),
`BureauSummary`/`BureauFacility`, `DocumentItem`, `Decision` (with
`policyChecks[]`, `dbr` breakdown, `reasons[]` with direction/impact/evidence,
`verifications[]`, `exposureMatches[]`, `counterOffers[]`,
`excludedAttributes[]`, `scoreBand` with real cutoffs, `modelVersion`/
`policyVersion`, `explanation {en, ur, source}`), `ChecklistItem`,
`AuditEvent`. Components should only ever read these shapes — never a raw
`ScoringResponse`/`ConsentView`.

**`lib/adapters/scoring.ts` + `lib/adapters/consents.ts` (new).** Map real
backend responses into the view models above. **Honesty boundary drawn
explicitly in code comments, not glossed over:** a live `ScoringResponse`
carries a score, risk segment, flags and an explanation — nothing about bank
accounts, bureau facilities, documents, consents or an audit trail, because
those fields don't exist anywhere in the backend's response. The adapter
computes what it honestly can from real fields (`policyChecks`: DBR/LTV vs
`lib/policy.ts`'s real hard-stop constants; `reasons`: every flag through
`lib/labels.ts`) and leaves `verifications`/`exposureMatches`/`counterOffers`
empty rather than fabricating plausible-looking rows to make a live case
"look" as complete as a mock one. `consentViewToRecord` has no such gap —
consent is real and already working, so this one is a straightforward,
complete mapping.

**`lib/mock/` (new): 12 CaseDetail fixtures**, covering every scenario brief
§10 named (clean approve, refer for DBR with counter-offers, decline for
eCIB overdue, undisclosed credit card, loan stacking, degraded bureau,
self-employed, corporate salary-deduction, balance transfer) plus three more
for segment/recommendation coverage (thin-file-but-approved, HNW large
ticket, existing-relationship fast-track). All 12 pass through every
recommendation type and all four segments (tested — see below). Structure:
- `identities.ts` — synthetic CNIC/phone generation in the **same reserved,
  never-issuable ranges** `mock/generate_master_population.py` already
  established (CNIC region 999xx, mobile prefix 039x) — this is the exact
  convention the GitHub takedown incident earlier in this project's history
  made mandatory, not a new choice.
- `rng.ts`, `generators.ts` — deterministic seeded generation (mulberry32,
  same technique as the Python population generator) for the "boring" bulk
  data (24-month bureau payment-history strips, 6-month cash-flow series,
  90-day daily balances) so fixtures render identically every time without
  hand-typing hundreds of data points.
- `caseFactory.ts` — composable builders (`standardChecklist`,
  `standardDocuments`, `standardAudit`, `computeCounterOffers`,
  `consentRecord`) shared across all 12 fixtures, so each case definition in
  `cases.ts` only specifies what's actually distinctive about its story.
- `cases.ts` — the 12 fixtures themselves, plus `MOCK_CASE_SUMMARIES`
  (derived, not hand-duplicated) and `getMockCaseById`.

**The Ahmed Raza / APP-2026-00481 case reproduces the brief's own worked
example** in §7.4 (name, segment, requested Rs 1,000,000/36mo/Floating,
recommendation Refer, DBR 45.5%, assignee Aisha K.) as closely as arithmetic
consistency allows. Its counter-offer amounts (~Rs 604k/805k/1,000,000 at
36/48/60 months) are **not** the brief's "Rs 785,000" — that figure implies a
fee/markup formula this codebase doesn't have (see Phase 1's open question
#2). The case's inline comment explains the substitution; every number in it
is real arithmetic from stated net income and obligations, not a copied
figure with no derivation.

**`lib/dataSource.ts` (new).** The `NEXT_PUBLIC_DATA_SOURCE=mock|live` switch
from brief §10 — but its module comment is explicit about what it can't
close: **there is no backend endpoint that lists applications or persists a
case at all** (`ApplicationTable.tsx`'s own pre-redesign comment already said
this: "no backend Cases table exists"). So the Queue list and a case's
applicant/bank/bureau/document/audit data are always mock, regardless of this
switch. What it actually controls: whether the Decision tab's scoring comes
from calling real `executeScoring` (via the scoring adapter, car_loan only)
or from the case's mock `Decision`.

**`hooks/useCases.ts` (new).** TanStack Query hooks: `useCaseList`,
`useCaseDetail(id)`, and per-tab selector hooks (`useCaseBankData`,
`useCaseBureau`, `useCaseDocuments`, `useCaseDecision`, `useCaseAudit`) that
read from the same cached detail query but expose each tab's slice under its
own query key (`caseKeys.tab(id, tabName)`) — one fetch per case, but a
distinct cache entry per tab, so Phase 4's case workspace can invalidate one
tab without refetching the whole case.

### Tests added (brief's "add tests for new logic")

`lib/policy.test.ts` (score-band boundaries, fee estimation),
`lib/labels.test.ts` (flag severity — including an explicit regression test
for the "every flag renders green" bug this dictionary fixes — reason/segment
fallback), `lib/adapters/scoring.test.ts` (recommendation mapping, real
policy-check derivation, flag→reason conversion), `lib/mock/cases.test.ts`
(12 fixtures, unique IDs, **every CNIC in the reserved region** — enforced as
a hard test assertion, not just a convention — recommendation/segment
coverage, summary/detail consistency).

### What was verified before calling Phase 2 done

- `npx tsc --noEmit` — clean.
- `npx vitest run` — 14 test files / 61 tests pass (8 new files/40 new tests
  this phase).
- `npx next build` — succeeds; bundle sizes unchanged from Phase 1 (expected
  — nothing in the data layer is consumed by any page yet; that starts in
  Phase 3).

## Phases 3–8

Not started. Will log here the same way as Phases 1–2 as each one completes.
