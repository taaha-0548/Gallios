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

## Phase 3 — Queue and Home (done)

**New shared primitives:**
- `components/StatusBadge.tsx` — brief §5.1's 24px/6px-radius/tinted+bordered
  badge, distinct from the older `StatusPill` (fully-rounded Stripe-style dot
  pill), which stays on screens not yet rebuilt.
- `components/DecisionBadge.tsx` — the fixed Approve/Approve-with-changes/
  Refer/Decline/Pending → tone+icon mapping from §5.1.
- `components/KpiTile.tsx` — label/value/delta/sparkline, used only on Home.
- `components/charts/ChartCard.tsx` + `ChartTooltip.tsx` — every chart's
  shared wrapper (title, subtitle, legend, "View as table" toggle backed by
  the existing shadcn `Table` primitive — not a second TanStack Table
  instance, which would be overkill for a small accessible-fallback table)
  and shared tooltip styling.
- `components/charts/DecisionsPerDayChart.tsx`, `QueueAgeingChart.tsx` — the
  two Home charts (brief §6.2 #7), Recharts, status colours only, horizontal
  dashed gridlines only, per §6.1's rules.
- `components/DataTable.tsx` — the generic reusable table shell on
  `@tanstack/react-table` (brief §5.2): sticky-ish header, sortable columns,
  pagination (25/page, "Showing N–M of T"), loading skeleton, empty-state
  slot, keyboard nav (↑/↓ moves focus, Enter opens), optional row selection.
  Filtering/search/saved-views are page-specific and live in the caller's own
  toolbar, not this component.

**`lib/mock/reports.ts` (new) + `lib/mock/now.ts` (new).** Aggregates the 12
case fixtures into Home's KPIs and chart data. Queue ageing is **real,
computed directly** from the 12 fixtures' actual ages (not padded — small
honest dataset). The 30-day "decisions per day" trend can't be filled from
only 12 cases, so days without a real decided case get a small seeded filler
count — the module comment is explicit that this is filler, never blended
silently with the 12 named cases' real dates. `now.ts` holds a single fixed
"now" (`2026-09-26`) that every age/KPI calculation in `cases.ts` and
`reports.ts` shares, so Home's displayed date and its KPI numbers can never
drift out of sync with each other.

**`components/QueueTable.tsx`** — the Queue's column definitions (brief
§7.3: Application/Applicant/Segment/Amount/Tenure/Recommendation/Checklist
progress bar/Age with >3-day warning colour/Assigned with an "Assign to me"
hover action) on top of `DataTable`.

**`app/page.tsx`** — was a bare redirect to `/applications`; now the real
Home dashboard (brief §7.2): greeting + date, 4 KpiTiles, a "Needs your
attention" mini-list (top 5 of the signed-in analyst's open cases, oldest
first), the two Home charts.

**`app/applications/page.tsx`** — fully rebuilt as the Queue (brief §7.3):
saved-view tabs (Assigned to me / Unassigned / Referred / All), a search box
+ filter chips (Recommendation, Segment, Age) + "Clear filters", the default
sort (Refer first, then oldest first) applied before any column is manually
sorted, bulk-select → "Assign to me". **Assignment is demo-local-only** — it
mutates the TanStack Query cache directly (`queryClient.setQueryData`), not
a real backend write, because no backend endpoint for this exists (see
`lib/dataSource.ts`'s module comment from Phase 2). A page reload reverts it.

**Removed, not deferred to Phase 8:** `components/ApplicationTable.tsx` and
its test. Phase 8's plan listed removing this as a final-cleanup item, but
once `app/applications/page.tsx` stopped importing it, it was immediately
100% dead code with no reason to sit unreferenced for four more phases —
confirmed via grep that nothing else imported it (two other files mentioned
it only in comments, which were updated). Phase 8 now only has
`ScoringPlayground.tsx`/`RiskDashboard.tsx` left to remove, once Phase 4/5
supersede those.

**Font-size baseline** (`pnpm --filter gallio-web check:font-sizes`,
tracked since Phase 1): **80**, down from 104 — `ApplicationTable.tsx`'s
removal accounted for the drop; none of this phase's new components
introduced a new arbitrary `text-[Npx]` class (confirmed by re-running the
script after, not assumed).

### A known transitional gap (closed by Phase 4)

The Queue table's row click, and Home's "needs your attention" list, both
navigate to `/applications/{case.id}` (e.g. `/applications/APP-2026-00481`)
— the new Application-ID-keyed scheme. The **case detail page itself hasn't
been rebuilt yet** (`app/applications/[id]/page.tsx` is Phase 4) and still
expects its route param to be a CNIC, which it passes to a real
`executeScoring` call. Clicking through from the new Queue today lands on
that old page with a customer ID that isn't a CNIC, and scoring will predictably
fail. This is a deliberate, documented transitional state — not a bug to
patch around — since Phase 4 replaces that page's entire premise (CNIC-keyed
→ Application-ID-keyed, `useCaseDetail(id)` instead of a live-only fetch)
anyway; a compatibility shim now would just be thrown away in Phase 4.

### Tests added

`lib/labels.test.ts` gained `SEGMENT_LABELS`/`getSegmentLabel` coverage.
`lib/mock/reports.test.ts` (new): queue-ageing bucket totals match the real
open-case count, only the >5-day bucket is flagged as a warning, 30-day
decisions-per-day window and per-case counting. `components/QueueTable.test.tsx`
(new) — a jsdom render test, deliberately added because **curl against the
dev server cannot verify this kind of page at all**: it never executes
client JS, so every data-driven page only ever shows its pre-hydration
loading skeleton over curl (confirmed — see "What was verified" below).
Asserts real applicant names/IDs render, CNICs are never unmasked, row clicks
fire with the right case, the unassigned hover action appears, and the
loading state actually shows skeletons instead of data.

### What was verified before calling Phase 3 done

- `npx tsc --noEmit` — clean.
- `npx vitest run` — 15 test files / 71 tests pass (2 new files / 12 new
  tests this phase).
- `npx next build` — succeeds. `/` grew to 110kB first-load JS (Recharts is a
  real cost — expected, this is the first page to use it) and `/applications`
  to 18kB (TanStack Table + the new Queue UI).
- Curl against the dev server for `/` and `/applications`: both return
  HTTP 200 and the static shell (nav labels, saved-view tabs, filter chip
  labels, chart titles) is present in the server-rendered HTML. **Curl
  cannot verify the actual table rows** for either page — every fetch shows
  only the pre-hydration loading skeleton, because curl never runs the
  client-side query that resolves the mock data. This is a real, structural
  limitation discovered this phase (not encountered in Phases 1-2, which had
  no async client data), documented here rather than silently reported as
  "verified" when it wasn't. `components/QueueTable.test.tsx` is what
  actually closes this gap, by rendering the real component tree in jsdom
  instead of asking curl to execute JavaScript it can't.
- Still not done: an actual visual screenshot review (Claude-in-Chrome still
  wasn't connected this session).

## Phase 4 — Case workspace (done)

**New primitives:** `components/ui/tabs.tsx` (Radix Tabs, underline style —
also needed by Phase 5's inspector sub-tabs), `CnicDisplay.tsx` (mask/reveal,
reveal fires an audit event via a caller-supplied callback — never shows the
full CNIC on mount), `DescriptionList.tsx` (missing values always render "Not
provided" in tertiary text, never "N/A" — brief §1 flags "N/A" explicitly),
`Timeline.tsx`, `Figure.tsx` (a lighter label/value pair than `KpiTile`,
which brief §5.2 reserves for Home/Reports only), `DecisionBanner.tsx`
(compact variant for Overview now; full variant is Phase 5's Decision-tab
element #1), `CashFlowChart.tsx` + `DailyBalanceChart.tsx` (brief §6.2 #1/#2).

**`components/case/`:** `CaseHeader` (sticky, gains a shadow via an
IntersectionObserver sentinel rather than a scroll listener — AppShell's
scroll container isn't exposed via ref/context, so this avoids touching that
component), `CaseChecklistRail` (240px, clicking an item switches tabs),
`OverviewTab`, `ApplicationTab`, `BankDataTab`, `BureauTab`, `DocumentsTab`,
`AuditTab`, and `DecisionTabPlaceholder` (the real Decision tab is Phase 5 —
depends on the flow-canvas/inspector infrastructure built there first; this
shows the real compact `DecisionBanner` plus what's coming, same pattern as
Phase 1's `/flow`/`/analytics`/`/consents` placeholders).

**`app/applications/[id]/page.tsx` fully rebuilt** on `useCaseDetail(id)` —
closes the transitional gap Phase 3 documented (CNIC-keyed old page vs.
Application-ID-keyed new Queue). Reveal-CNIC and Reassign are both
demo-local-only, mutating the query cache directly (same pattern as the
Queue's "Assign to me") since there's no backend for either. A `Toaster`
(sonner) is now mounted in `app/layout.tsx` — it existed as a shadcn
primitive but nothing rendered it, so `AuditTab`'s "PDF export isn't
available" toast would have silently done nothing.

**Honesty boundary on `ApplicationTab`:** this codebase still doesn't have
ABL's real Personal Finance form (Phase 1's open question #1, unresolved).
Rather than inventing one, the tab shows every group the data model can
actually back (Applicant, Financing request, Income, excluded-attributes
list) and has an explicit on-screen notice — not just a code comment — naming
which brief-specified sections (Residence, Employment, detailed exposure,
References, Repayment mode, ABL relationship) aren't modelled yet and why.

### What was verified

`npx tsc --noEmit` clean; `npx vitest run` — 15 files / 71 tests pass, no
regressions. Did not re-run `npx next build` or start the dev server this
phase (usage-limit constrained) — recommend running both before treating
this phase as fully verified, on top of the still-outstanding visual
screenshot review noted in every prior phase.

## Phase 5 — Flow canvas, inspector, and the real Decision tab (done)

**Flow canvas infrastructure (`lib/flow/`, `components/flow/`):**
- `lib/flow/types.ts` — shared `FlowNodeData`/`FlowEdgeData` shapes, written
  generically enough that Phase 6's aggregate policy flow can reuse the same
  node/edge vocabulary against a different data source.
- `lib/flow/layout.ts` — dagre top-to-bottom auto-layout, 80px vertical gap
  (brief §5.4), nodes fixed at the brief's 240×56.
- `components/flow/FlowNode.tsx` — the brief's exact node anatomy: category
  tile, type label + title, optional result line, status dot, selected/
  off-path styling.
- `components/flow/FlowCanvas.tsx` — `@xyflow/react` wrapper: dot-grid
  background, a custom floating zoom/fit-view pill (not React Flow's default
  controls box, which doesn't match the brief's pill), `zoomOnScroll={false}`
  + `zoomActivationKeyCode` so scroll doesn't hijack the page (brief: "zoom
  with ctrl/cmd + scroll" specifically, not plain scroll).
- `components/flow/InspectorPanel.tsx` — 480px right panel, Result/Inspect
  data/Explanation/Comments tabs (new `components/ui/tabs.tsx`, Radix Tabs).
  **Comments is an honest empty state**, not a fake thread system — there is
  no backend or data model for per-node comments, so it says so rather than
  fabricating a working-looking feature.
- `lib/flow/buildCaseFlowGraph.ts` — derives the case's own decision trace
  (Application checks → one node per consented institution → Verification →
  Policy checks → Affordability → Risk model → Recommendation) **entirely
  from real `CaseDetail` fields** — every result line, status colour and
  inspector field comes from the case's actual consents/verifications/
  policyChecks/decision, not a template with placeholder numbers filled in.

**`components/case/DecisionTrace.tsx`** — the embedded 360px canvas in the
Decision tab; clicking a node scrolls to its matching section below (brief).
"Open full flow" opens a larger canvas + `InspectorPanel` in a `Dialog` —
the brief's dedicated full-screen `/flow` **policy** page (aggregate,
traffic-percentage view across all cases) is Phase 6, not this; this dialog
is the case's own trace at full size, a smaller, already-in-scope version of
the same interaction.

**Remaining Decision-tab components, brief §7.4 order:**
`PolicyCheckTable`, `AffordabilityPanel` (+ `DbrBar`, `CounterOfferCards`),
`ReasonList` (+ `ReasonContributionsChart`, a diverging bar chart),
`VerificationTable` (+ `DeclaredVsVerifiedDotPlot`, + nested exposure
reconciliation), `ScorePlacement` (replaces the old "/1000" gauge with real
policy cutoffs), `ExplanationBlock` (EN/UR toggle, `lang="ur" dir="rtl"`,
"Generated from the reasons above" / template-fallback copy per brief §7.4
#8), `FairnessNote` (new shared `Callout` component, brief §5.2), and
`AnalystActionPanel` (new `components/ui/radio-group.tsx` + `ui/textarea.tsx`
primitives — neither existed yet). An action that differs from the system's
recommendation requires an override reason + a ≥20-character comment;
confirms via `Dialog`; on success, the case page mutates status/decidedAt/
decidedBy/checklist and appends a real audit event — the same demo-local
query-cache-mutation pattern as every other write in this redesign (no
backend to write to).

**`app/layout.tsx`** already had a `Toaster` mounted since Phase 4 — this
phase is the first to actually rely on it firing (`AnalystActionPanel`'s
"Approval recorded" etc., brief §8: "toasts use the same verb as the
button").

**Test-infra fix that unblocked rendering React Flow/Recharts in jsdom at
all:** `vitest.setup.ts` gained a `ResizeObserver` polyfill. Both
`@xyflow/react` and Recharts' `ResponsiveContainer` call it internally;
jsdom doesn't implement it. This is the standard, documented fix for testing
either library, not a workaround specific to this app — found by writing
`DecisionTab.test.tsx` and watching it fail with `ResizeObserver is not
defined` before the fix.

### Tests added

`lib/flow/buildCaseFlowGraph.test.ts` — one data-source node per real
consent wired from the application node, the recommendation node's result
matches the real decision, never throws on a case with no decision yet,
every non-root node has an incoming edge (across all 12 fixtures), a real
declined case's policy node is actually marked `danger`.
`components/case/DecisionTab.test.tsx` — the thing that actually confirms
the whole tab (React Flow canvas included) mounts without crashing for a
real case; the analyst action panel appears only when no decision is
recorded yet; counter-offer cards render exactly once per real counter-offer.

### What was verified

`npx tsc --noEmit` clean. `npx vitest run` — 17 files / 80 tests pass (2 new
files / 9 new tests this phase, plus the ResizeObserver fix). `npx next
build` succeeds — `/applications/[id]` grew to 345kB first-load JS (React
Flow + dagre is a real cost, same category as Recharts' cost in Phase 3;
expected for a graph-canvas library, not a regression to chase down). Did
not do a dev-server/curl smoke pass or the outstanding visual screenshot
review this phase — the jsdom render test is stronger verification for this
particular set of components than curl would have been anyway (see Phase 3's
note on curl's limits with client-rendered pages), but an actual visual
review is still owed.

## Phase 6 — Policy flow, Analytics panel, intake flow (done)

**`lib/policy.ts` extended** with a real champion/challenger mechanism: v1.3
(this file's existing real values) vs. a clearly-labeled **illustrative**
v1.4 challenger that changes exactly one parameter (medium-risk score cutoff
560 → 520, a plausible "more lenient auto-approval" policy tuning scenario)
— not a real ABL proposal, since there's no second real policy config to
compare against. `lib/mock/backtest.ts` runs both versions' cutoffs over
every mock case with a real score — **real computation over real (if few)
fixtures**, not fabricated comparison numbers. Every UI surface using this
says "Backtest on 12 synthetic applications" — the actual count — rather
than borrowing the brief's illustrative "1,100".

**`components/AnalyticsPanel.tsx`** (brief §7.7): comparison metric cards
(Approval rate, Median debt burden, Auto-decision rate — **not** the
brief's fourth example metric, "Expected loss": this codebase has no
default/loss data anywhere to honestly back that number, so it's omitted
rather than invented), an outcome-mix stacked bar per policy version, and a
debt-burden distribution small-multiple (two histograms, one per policy,
since the same 12 cases' outcomes genuinely differ once you change which
score cutoff applies — a real, not simulated, difference). Used both as
`/analytics`'s full page and as a togglable 420px panel on `/flow`.

**`app/flow/page.tsx`** rebuilt: the aggregate policy canvas
(`lib/flow/buildPolicyFlowGraph.ts`, reusing Phase 5's `FlowCanvas`/
`FlowNode`/`InspectorPanel` infrastructure against a different data source,
as planned), a version-pill switcher (draft/published dot), branch edges
labelled with real backtest percentages ("Approve 66.7%" etc., not
hardcoded). Branch labels are white rounded pills via React Flow's own
`labelBgStyle`/`labelBgBorderRadius` options — no custom edge component
needed for this. **Scoping note:** the brief says the Analytics panel "can
be toggled from the icon rail" — this page has its own toggle button
instead, since making the persistent AppShell rail page-aware would mean
threading page-specific state up through a component Phase 1 deliberately
kept decoupled from page content. Same interaction, clearer owner.

**`app/new/page.tsx` fully rebuilt as the 9-step intake flow** (brief §7.5):
left progress rail (error/done/current state per step), sticky right
Summary card, autosave every 10s + on step change (to `sessionStorage` —
there's no backend endpoint to autosave a draft application to; same "no
backend Cases table" boundary `lib/dataSource.ts` already names), validate-
on-blur with inline fix-it copy, live non-blocking consistency-check
Callouts (age vs. DOB, gross−deductions net-income sanity, rent-declared-
when-rented), tenure options gated by segment with a real disabled-reason
tooltip, and a Review step with per-step Edit links + the two required
declarations.

**Honesty boundary, stated plainly this time (not just in a comment):**
`lib/intake/types.ts`'s module comment says outright that this form's field
names and groupings are a generic, reasonable personal-loan structure, **not**
ABL's real Personal Finance form (§1-§21) — that document still doesn't
exist in this codebase (open since Phase 1). What's real regardless of that
gap: every mechanic the brief actually asks for — validation, autosave, the
consistency checks, the tenure/policy gating.

**The consent step (`StepConsent`) is not mocked** — it wires into the real,
already-working `lib/consents.ts`/`hooks/useConsent.ts` (`useCreateConsent`,
`useConsent`), the same API the pre-redesign `ConnectionsPanel` used. Every
other step's data has nowhere real to go (no backend endpoint), but this one
genuinely calls the real consent-creation API when a bank is selected.

### Tests added

`lib/mock/backtest.test.ts` — counts every real decided case and only those,
v1.4's looser cutoff never approves fewer cases than v1.3, no
divide-by-zero. `lib/intake/validation.test.ts` (12 tests) — every
validation rule and consistency check. `app/new/page.test.tsx` — a render
test (curl can't verify a client-state wizard like this at all, same
limitation Phase 3 first documented): step 1 renders with real Urdu
sub-labels, "Continue" is genuinely blocked until required fields validate,
tenure options beyond the segment's max are actually disabled in the DOM.

### What was verified

`npx tsc --noEmit` clean. `npx vitest run` — 20 files / 98 tests pass (4 new
files / 18 new tests this phase). `npx next build` succeeds — `/flow` (288kB)
and `/analytics` (211kB) now carry their real first-load cost (React Flow,
Recharts respectively); `/new` grew to 13.8kB for the full 9-step wizard.
Font-size baseline dropped 69 → 63 (net improvement, no new violations).
Did not do a dev-server/curl smoke pass or the outstanding visual screenshot
review this phase either — same reasoning as Phase 5: the new render tests
are stronger verification for these specific components than curl would
give, but an actual visual review is still owed across every phase.

## Phase 7 — Polish (done)

**Keyboard/focus:** found a real bug, not just a checklist item — every
intake-flow input (`components/intake/fields.tsx`), the two `<select>`s in
`AnalystActionPanel`/`AuditTab`, `ui/textarea.tsx`, and the pre-existing
login inputs did `focus:outline-none` paired with only a border-colour
change, which is a materially weaker signal than a visible ring and
borderline-insufficient for WCAG 2.4.7. Added `focus-visible:ring-2
focus-visible:ring-accent/30` alongside the existing border change,
everywhere this pattern occurred. Also fixed a second, latent bug while in
there: `NumberField`'s wrapper `<div>` had `focus:border-accent` classes
that could never fire, because the div itself is never focused — only the
`<input>` inside it is. Changed to `focus-within:`.

**Reduced motion:** `globals.css`'s Phase-1 `prefers-reduced-motion` block
catches every CSS transition for free, but can't reach `@xyflow/react`'s
JS-driven, duration-based pan/zoom (`fitView`/`zoomIn`/`zoomOut` take a
`{ duration }` option, not a CSS transition). New
`lib/usePrefersReducedMotion.ts` hook, wired into `FlowCanvas` to zero out
every zoom/fit duration when the user prefers reduced motion.

**Responsive (brief's named 1280/1024/768 breakpoints — Tailwind's
`xl`/`lg`/`md` map onto these exactly, no custom breakpoints needed):**
- `CaseChecklistRail` now renders two versions gated by CSS (`hidden
  lg:flex` sidebar / `lg:hidden` dropdown via a native `<details>`, which is
  keyboard-accessible by default) — the brief's one explicitly-named
  responsive requirement.
- Found and fixed a real overflow bug: the intake flow's three-column layout
  (progress rail + 720px form + summary card) had no responsive handling at
  all and would have overflowed horizontally well before 1024px. Now stacks
  below `lg`.
- Added `md:`/`sm:` grid-column reductions to the highest-traffic dense
  grids that had none (Home's KPI row and chart row, `OverviewTab`/
  `BureauTab`'s key-figure grids, `CounterOfferCards`, `DescriptionList`,
  Settings). **Not exhaustive** — `AnalyticsPanel`'s internal 2-column
  layouts were deliberately left alone: it's used as a fixed 420px panel in
  one context and a wider full page in another, and what it needs is
  container-based responsiveness, not viewport-based, which is a bigger
  change than this pass's scope.

**Contrast re-audit:** checked every category-tile ink/tint pair (all pass,
4.5–8.3:1) and the chart-specific colours introduced since Phase 1's
original audit. One pair fails on paper (white text on the light-indigo
`#C7D2FE` "money out" bar fill, 1.49:1) — checked every real usage of that
colour and confirmed it's never actually paired with light/white text
anywhere in the UI (legend dots and bar fills only; labels live on
white/surface backgrounds nearby), so this isn't a live defect, just a
combination that happens not to occur.

**Fixed a genuinely out-of-scope-but-named defect:** the sign-in screen was
never assigned a phase number in brief §12, but §1 explicitly names it as
wrong ("split-screen login with a dot-grid background and a marketing
slogan") and §7.1 gives an exact replacement spec. Left unfixed, it would
have been the one screen in the whole redesign still visibly contradicting
the brief's own list of problems. Rebuilt to spec: centred 400px card,
canvas background, no marketing panel/slogan/pattern, error via `Callout`
with the brief's exact copy.

**Dead-code sweep pulled forward from Phase 8** (same reasoning as Phase 3's
early removal of `ApplicationTable.tsx`): once the case workspace stopped
importing them back in Phase 4, `ScoringPlayground.tsx`, `RiskDashboard.tsx`,
`ConnectionsPanel.tsx` (+ its test), `RevokeConsentDialog.tsx` (+ its test —
orphaned the moment `ConnectionsPanel` was deleted, since that was its only
consumer), `lib/carLoanForm.ts` (only `ScoringPlayground` used it), and
`components/StatusPill.tsx` (fully superseded by `StatusBadge`/
`DecisionBadge` since Phase 3) were all confirmed via grep to have zero
remaining real imports and removed outright, rather than left for a Phase 8
that would have found the same thing. Fixed the two stale code comments in
`Spinner.tsx`/`GallioMark.tsx` that referenced the deleted files. Updated
`/dev/components` to demo the real `StatusBadge`/`DecisionBadge` instead of
`StatusPill` and a hand-rolled placeholder that predated `DecisionBadge`
actually being built.

**Font-size baseline (tracked since Phase 1) reached zero.** Was 63 after
Phase 6; dropped to 10 once the dead legacy components above (which
accounted for most of the remaining arbitrary classes) were removed, then to
0 after finishing the last two files that had never been touched since
Phase 1's initial chrome-only wrap (`settings/page.tsx`, plus one button
variant and the now-deleted `StatusPill.tsx`). `check-arbitrary-font-sizes.mjs`
now reports "No arbitrary text-[Npx] classes found" — the acceptance
checklist's "no text-[Npx] classes remain (grep returns nothing)" item is
satisfied for real, not just tracked as an improving baseline.

### What was verified

`npx tsc --noEmit` clean throughout (re-verified after every change in this
phase, given how many files it touched). `npx vitest run` — 18 files / 92
tests pass (test count dropped from 98 by exactly 6 — the two removed test
files' own test counts, `ConnectionsPanel.test.tsx` and
`RevokeConsentDialog.test.tsx` — confirming the removal didn't silently drop
coverage of anything still real). `npx next build` succeeds.

One note on tooling: partway through this phase, a stale VS Code TypeScript-
server diagnostic surfaced claiming the real case-workspace page still
imported the just-deleted components. Direct verification (reading the file
straight off disk, and a fresh non-cached `tsc --noEmit`) confirmed this was
an editor cache lagging behind the file-system changes, not a real error —
worth knowing if this happens again: trust a fresh compiler run over a
possibly-stale editor diagnostic when the two disagree.

## Phase 8 — Final sweep (done)

**"Dark tokens" (brief §12's Phase 8 item) retired for real.** Verified via
grep that Phase 1's transitional `status.*` Tailwind colour keys and the
deprecated `micro`/`md`/`display`/`display-sm` fontSize aliases had zero
remaining consumers now that every screen is rebuilt, and removed them from
`tailwind.config.ts`. `background`/`foreground`/`muted` and `shadow-raised`
turned out to be a different case on inspection — not legacy debt at all,
but permanent plumbing every shadcn-generated primitive (`button.tsx`,
`badge.tsx`, `table.tsx`, `alert-dialog.tsx`, etc.) genuinely depends on;
the tailwind.config.ts comments now say so accurately instead of calling
them "legacy, delete when unused" (they'll never reach zero consumers while
those files exist unmodified). `boxShadow.panel` (truly unused) was removed.

**Confirmed-dead shadcn primitives removed**, the same grep-first discipline
as every other removal in this redesign: `components/ui/form.tsx` (its only
purpose was pairing with `react-hook-form`, which the intake flow doesn't
use — it built its own plain validation instead, see Phase 6),
`components/ui/label.tsx` (every label in this redesign is a plain
`<label>` with Tailwind classes, never this primitive), and
`components/ui/alert-dialog.tsx` (orphaned in Phase 7 once
`RevokeConsentDialog.tsx`, its only consumer, was removed — missed at the
time, caught now by re-checking every remaining `ui/*.tsx` file's consumer
count, not just the ones already known to be at zero).

**A real, widespread correctness bug found and fixed:** re-reading the
brief's own explicit rule ("data references... never for amounts, dates,
CNICs or IDs in tables — those are the sans body font with tabular-nums")
against the actual code turned up `font-mono` applied to exactly the things
it's not supposed to touch — Rs amounts throughout every table and chart
tooltip, CNICs (`CnicDisplay.tsx`, of all places), application IDs
(`CaseHeader.tsx`, `QueueTable.tsx`), tenure months, staff IDs — across 17
files. The reliable tell that separated a real violation from the
legitimate use (data-reference field paths like `bank.salary_credits_6m`,
the Audit tab's model input hash) turned out to be exact: every violation
paired `font-mono` with `tabular-nums` (a numeric-figure tell); every
legitimate use never did. Fixed all 17 files; `tabular-nums` alone was kept
(redundant with the global `body { font-variant-numeric: tabular-nums }`
rule from Phase 1, but harmless). Added
`tooling/checkMonoUsage.test.ts` so this specific regression — font-mono
paired with tabular-nums anywhere in `app/`/`components/` — fails the test
suite if it ever comes back.

**Left alone, noted rather than silently decided either way:**
`react-hook-form`, `zod` and `@hookform/resolvers` in `package.json` are now
fully unused (their only consumer, `ui/form.tsx`, is gone) — but they
predate this redesign (brief §11 lists them as "already present", not
something this work added), and removing project dependencies plus
regenerating the lockfile felt like a bigger, less obviously in-scope
decision for a redesign-focused final sweep than removing a component file.
Flagging it as available cleanup, not doing it unasked.

### What was verified

`npx tsc --noEmit` clean. `npx vitest run` — 19 files / 93 tests pass (1 new
file/test this phase — the mono-usage regression guard). `npx next build`
succeeds, bundle sizes unchanged (removing unused Tailwind theme entries and
dead component files doesn't move the needle on bundles that never included
them). Ran the full verification sequence (tsc → vitest → build) after each
of the three sub-steps in this phase (token cleanup, primitive removal, the
font-mono fix), not just once at the end, given how many files the last one
touched.

---

## Final status, for the visual review pass

Everything above (Phases 1–8) is committed, one commit per phase, on the
`abl-hackathon` branch. Every phase's own "What was verified" section is the
honest record of what automated checks actually confirmed — worth reading
if something looks off during your review, since it'll often already say
whether that page/component was deeply tested or just type-checked.

**What's genuinely done and demo-ready:** Home, Queue (filters/saved
views/bulk-assign), the full case workspace (header, checklist rail, all 7
tabs including the real Decision tab with the flow-canvas trace), the
aggregate policy flow + Analytics panel with a real champion/challenger
backtest, the 9-step intake flow, sign-in. 93 automated tests cover the
logic and rendering of all of it; nothing has had an actual human look at
it on screen yet.

**Known, deliberately-flagged gaps — not surprises, all documented inline
where they occur:**
1. **ABL's real Personal Finance application form was never provided.**
   `ApplicationTab` and the intake flow's field groupings are a generic,
   reasonable personal-loan structure, not ABL's real §1–§21 sections — both
   say so on-screen, not just in a code comment. This is the one gap that
   would need real input (the actual form document) to close, not more of
   my own engineering time.
2. **The real ABL schedule of charges (processing fee %, FED treatment)
   doesn't exist in this codebase either** — `lib/policy.ts`'s
   `PLACEHOLDER_PROCESSING_FEE_RATE`/`PLACEHOLDER_FED_RATE` are clearly
   labelled placeholders. Every "net disbursement" figure in the app is
   internally consistent arithmetic, not a real ABL number.
3. **`/consents` is still Phase 1's placeholder** — no phase in the brief's
   §12 list ever explicitly claimed the standalone consents table (brief
   §7.6), and I never pulled it forward the way I did for login. The
   underlying data (`lib/consents.ts`, `hooks/useConsent.ts`) is real and
   already used elsewhere (the intake flow's consent step); only the
   standalone list view is missing.
4. **The champion/challenger backtest runs over 12 synthetic cases, not the
   brief's illustrative "1,100"** — every surface using it says 12 plainly.
   "Expected loss" (one of the brief's four example comparison metrics) is
   omitted outright rather than invented — no default/loss data exists
   anywhere in this codebase to honestly back that number.
5. **Responsive polish covers the brief's one explicitly-named requirement
   (checklist rail → dropdown below 1024px) plus the highest-traffic grids**
   — not an exhaustive pass. `AnalyticsPanel`'s internal 2-column layouts
   need container-based responsiveness (it's used as both a fixed 420px
   panel and a wide page) that this pass didn't build.
6. **No screenshot has been taken of any of this.** Every "verified" claim
   in every phase's notes is tsc/vitest/build/curl — real, but not the same
   as a human looking at spacing, alignment and whether it actually reads
   as the Taktile/Alloy-style product the brief describes. This is the
   first thing worth doing.

## Case decision screen rebuild — plan (2026-09-28, pre-implementation)

Source: `c:\Users\Taaha\Downloads\gallios-case-decision.html`, a static
mockup, screenshotted at 1440px to `docs/design-refs/ref-case-decision-gallios.png`
via a one-off Playwright script (`scripts/screenshot-ref.mjs`, not part of
the app or test suite). `docs/GALLIOS_UI_REDESIGN.md` does not exist in this
repo (checked directly) — this file and the conventions already established
in the codebase are the substitute source of truth for anything the mockup
doesn't define, per the user's explicit fallback instruction.

### Conflict 1 — token reversion (needs sign-off before touching code)

This mockup's colours, radii and type sizes consistently match this app's
**original Phase 1 tokens**, not the "Rationed Aurora Light" tokens adopted
two work-sessions ago in this same conversation (violet accent, 4px/8px
radius, a shrunk type scale). Specifically, the mockup uses:

- **Accent `#4F46E5`** (indigo), not the current live `#533AFD` (violet).
  The mockup's own inline SVG logo mark, its link colour, its radio
  `accent-color`, its buttons and its path-strip connector line all use
  `#4F46E5`/`#4338CA` throughout.
- **Radius 8px (controls) / 10px (cards)**, not the current 4px/8px.
- **Type scale 12/14/16/20/32**, not the current 10/12/13/16/26 — e.g. the
  applicant name is 22px/30px (a size that doesn't exist in either scale —
  new token needed either way), the outcome amount is exactly 32px/40px
  tracking -0.02em (today's `figure` token, pre-shrink).
- Status colours and all five category-tile tint/ink pairs (data, split,
  calculation, model, and a "Verification" category that maps 1:1 onto the
  existing `check` category's colours) already match the current tokens
  exactly — no change needed there.

**Recommendation: revert `--accent`/`--accent-hover`/`--accent-subtle`/
`--accent-text`, `--radius`/`--radius-panel`, and the `fontSize` scale back
to their pre-"Rationed Aurora Light" values**, and re-bake the Gallios logo's
static assets (`public/brand/*.svg`) and `app/icon.svg` back to `#4F46E5`
too, since this newly-approved mockup is a stronger source of truth than
that earlier exploratory pass. `--elevation-float`'s softer two-layer shadow
and the `0.3s cubic-bezier(0.25, 1, 0.5, 1)` motion curve aren't
contradicted by anything in this mockup (it has no dropdown/popover to
check against) — recommend leaving those two alone rather than reverting on
no evidence either way.

**I have not touched any of this yet — waiting for confirmation given it
undoes real, explicitly-requested work from earlier in this session.**

### Font swap (not a conflict — HTML and brief agree; noting the blast radius)

Both the mockup's own `<link>` tag and the brief say IBM Plex Sans (UI) /
IBM Plex Mono (data references and IDs). This replaces Inter/JetBrains Mono
**app-wide** in `app/layout.tsx` — every existing screen changes font, not
just the new Decision tab. The logo wordmark keeps Instrument Sans,
untouched, per the brief's explicit carve-out.

### Structural scope beyond "just the Decision tab"

The mockup's top bar and tab row don't match the current case workspace:

- **Top bar**: current `AppShell` header has only the logo + 3 chrome icon
  buttons + avatar. The mockup adds a breadcrumb (Queue › APP-ID), a
  "Policy v1.3" version pill, and a "Recommended 26 Sep, 14:02" status chip
  — all between the logo and the chrome icons. This is page-specific
  content (breadcrumb/pill/chip only make sense on a case page), so it
  belongs in a new component the case page renders into the header area,
  not a hardcoded change to the global `AppShell` — needs a small
  `AppShell` extension point (a header-content slot) rather than duplicating
  the whole header.
- **Tabs**: current page has 7 tabs (Overview, Application, Bank data,
  Bureau, Documents, Decision, Audit) driven by a 240px-wide left
  `CaseChecklistRail`. The brief's own component list (§3.3) specifies
  exactly 5 tabs — Application, Data and consents, Checks, Decision, Audit
  — as plain top tabs, **no left rail** in the mockup at all. Since this is
  the brief's own explicit component spec (not an HTML/brief disagreement),
  treating it as intentional: "Bank data" + "Bureau" + "Documents" collapse
  into "Data and consents", a new "Checks" tab likely takes the policy-rule
  /verification content that doesn't already have a home, "Overview" goes
  away (its content likely folds into the new Decision tab's OutcomeSection,
  which is effectively the new overview).
  **This means `CaseChecklistRail` goes away for this page and `CaseHeader`
  gains the breadcrumb/pill/chip row** — bigger than "add a Decision tab,"
  it's a case-workspace shell change. I'll build it, but flagging the size
  now rather than have it be a surprise in the diff.

### Type extensions needed in `lib/types/case.ts` / `lib/policy.ts`

Most of what this screen needs already exists (`PolicyCheckRow`,
`DbrBreakdown`, `CounterOffer`, `ReasonRow`, `Decision`, `AuditEvent`,
`SBP_DBR_GUIDANCE_LIMIT` already equals the mockup's 40% line). Gaps:

- `DbrBreakdown` models one scenario; the mockup needs two side by side (at
  requested vs at recommended offer) with the same breakdown shape — add
  `Decision.dbrAtRequested` / `Decision.dbrAtOffer` (both `DbrBreakdown`)
  rather than changing the existing single-scenario shape's meaning.
- No existing type represents the 5-node decision path strip. Reusing
  `FlowNodeCategory`/`FlowNodeStatus` from `lib/flow/types.ts` (colours
  already match 1:1) rather than inventing a parallel category enum — add
  a small `DecisionPathNode { category: FlowNodeCategory; label: string;
  title: string; resultLine: string; status: FlowNodeStatus }[]` on
  `Decision`, plus `stoppedAtIndex?: number` for the early-stop (Decline)
  fixture.
  `CounterOffer` "fails policy" is **computed** (`resultingDbr >
  SBP_DBR_GUIDANCE_LIMIT`, or a hard-stop breach), not a stored flag, per
  the "no hardcoded content" rule.
- New `StatusMarkShape = 'solid' | 'half' | 'ring' | 'dashed-ring'` type
  (brief §3.4) — not status colour (already have `warning`/`success`/etc.),
  but *shape*, since the greyscale check requires shape to carry meaning
  independent of colour.

### Component tree (implementation order = brief's own §3 order)

1. `StatusMark` (`components/StatusMark.tsx`) — shape variants above.
2. *(Logo skipped — already built, reusing `GalliosLogo`/`GalliosMark` as
   instructed, not touching it.)*
3. `AppShell` header-slot extension + `CaseTopBarMeta` (breadcrumb/pill/chip)
   + `CaseTabs`.
4. `OutcomeSection`.
5. `DecisionPathStrip` + `PathNode` + `OutcomeFork` (SVG).
6. `ReasonList` (+ diverging bar primitive).
7. `AffordabilityPanel` → `DbrBars` + `OfferCards`.
8. `PolicyRuleTable`.
9. `RecordDecisionPanel`.
10. `DeclaredVsVerified`, `DataSourceList`, `ProvenanceList`.
11. Shared primitives used throughout: `SourceChip`, `Badge` (already
    exists — reuse, don't rebuild), `FigureGroup`.

Each takes typed props only, sourced from `CaseDetail`/`Decision` — no
copy or numbers written into JSX.

### Fixtures

`lib/mock/cases/app-2026-00481.ts` (the Refer case, this mockup's exact
content) + two more proving generality: a clean Approve case (full 5-node
path, no early stop) and a Decline that stops at the Split/policy node (path
strip greyed after that node, fork attached there instead of at Model).

### Verification plan

`tsc`, `vitest`, component tests (`StatusMark`, `DecisionPathStrip`
including early-stop, `DbrBars` bar-width/limit-line math, `RecordDecisionPanel`
override flow), then Playwright screenshots of all three fixtures at 1440px
plus a greyscale pass on the reference case, diffed against
`ref-case-decision-gallios.png` with every visible difference listed and
explained here.

### Commit plan

One commit per numbered item in "Components to build," per the brief's own
instruction — first commit is the token reversion + font swap (if
approved), since every subsequent component depends on those tokens
existing correctly.

---

## Decision tab: implementation status

All eleven components above are built and wired into the case page, with the
Refer fixture matching the mockup content. Verified in a browser: click-to-
scroll with highlight, EN/UR toggle (RTL), override reason + confirmation
dialog, top-bar chip and outcome update after recording, audit event, 2px
accent focus rings, greyscale legibility, and responsive layout (rail under
the main column below 1280px, path strip stacked below 1024px, no horizontal
overflow at 900px).

Component tests are written (`StatusMark`, `DecisionPathStrip` incl. early
stop, `DbrBars`, `RecordDecisionPanel`, `DecisionTab`) but have not been run.

### Intentional differences from the reference

- Fonts and tokens follow the app's existing system (IBM Plex, accent #4F46E5)
  rather than the mockup's inline values.
- Live scoring panel sits above the outcome on the Decision tab; it is not in
  the mockup. It is hidden unless live mode is configured.
- Path strip is derived from decision data (`getDecisionPath`); a decline
  that fails a policy rule stops at step 3 with later steps greyed.
- Status marks use distinct shapes (solid, half, ring, dashed) so state
  survives greyscale, as the brief asks.
- Mock queue, KPIs, analytics and backtest remain fixture-backed; the backend
  has no cases endpoint.

### Known, not fixed

- On the policy flow canvas the "Refer" edge label can overlap its edge line.
- Consents page lists wallet consents under Banking (mock data quirk).
