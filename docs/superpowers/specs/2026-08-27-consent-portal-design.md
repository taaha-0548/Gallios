# Consent-Aware Ops Portal — Design Spec

**Date:** 2026-08-27
**Branch:** feat/bank-consent-stub
**Status:** Approved design, pending implementation plan

## 1. Problem

`apps/gallio-web` (Next.js 14) is a dev mockup for the credit-scoring
portal. It predates the banking AIS consent layer added in this branch
(`3500dfe`) and has zero awareness of it: `lib/api.ts`'s
`executeScoring()` never sends a `consents[]` array, so any banking-inclusive
scoring request now fails with `400 CONSENT_REQUIRED`. The app is also
styled entirely with inline `style={}` objects around a copied Stripe
color scheme (`--stripe-purple: #635bff` is Stripe's literal brand
color), has no staff identity model (every action is attributed to one
shared partner JWT), and its "connections" UI treats consent-backed
banking connections identically to trust-based ones (wallet, bureau,
telco, FBR, ecommerce, investment, utility), which is dishonest about
what's actually being asserted.

This spec covers a full rebuild of `gallio-web` as the real staff
portal, plus the minimum new backend (`apps/platform-core`) needed to
support it: a staff-auth subsystem, since consent actions need a real
human attributed to them, not just a shared partner credential.

## 2. Audience & Scope

**Audience:** internal ops/underwriting staff (not a partner-facing
demo, not a consumer product). Optimize for speed and clarity of
backend state over consumer polish.

**In scope:**
- Full `gallio-web` rebuild on Tailwind + shadcn/ui, replacing the
  inline-style Stripe-clone styling everywhere, not just in new screens.
- A new staff-auth subsystem in `platform-core` (login, session JWT,
  guard on consent endpoints) — real auth, not a localStorage stub.
- The consent creation → pending → granted/denied/expired → revoke
  flow as a native part of the case page, not a bolted-on modal.
- A visual language that honestly distinguishes consent-backed
  (banking) connections from partner-attested (everything else) ones.

**Explicitly out of scope:**
- The bank-side "Allow" stub page (`libs/provider-common/src/consent-stub/consent-stub.controller.ts`)
  stays as raw HTML — it simulates an external bank's UI, not our portal.
- Fixing KL-CONSENT-001 (revoke doesn't invalidate already-issued
  receipts) — the portal surfaces this honestly in copy, doesn't fix
  the underlying backend gap.
- SSE/WebSocket push for consent status — polling is the v1 mechanism.
- Shariah-compliant scoring UI (`ai-core`'s shariah math, merged via
  `bc0b69a`) — orthogonal, flagged as a separate follow-up.
- Staff account management UI — accounts are seeded, no self-service
  creation/invite flow in v1.
- A cross-case standalone "Consents" view — consent visibility lives
  inside `/applications` (list-level status column/filter) and inside
  each case page (the Connections panel), not as its own nav section.

## 3. Tech Stack

- Next.js 14 App Router (unchanged), Tailwind CSS, shadcn/ui
  (Radix-based: Button, Badge, Dialog, AlertDialog, Table, Form,
  Toast/Sonner, DropdownMenu, Sheet).
- React Query for server state — consent status polling, case data,
  mutations — replacing the current hand-rolled `fetch` wrappers in
  `lib/api.ts` where they touch anything stateful.
- lucide-react (already a dependency) for all iconography. No emoji
  anywhere in the UI.
- Drop ad hoc `framer-motion` usage in favor of shadcn's built-in
  transition primitives, except for the one signature animation (§6).

## 4. Staff Auth (new backend subsystem)

Minimal real auth — enough to attribute actions to a human, not a
full IAM system.

**Data model** — new `StaffUser` TypeORM entity in
`apps/platform-core/src/staff-auth/`, table `staff_user`:
`id (uuid)`, `email`, `passwordHash` (bcrypt), `displayName`, `role`
(`underwriter | ops_admin`), `createdAt`, `lastLoginAt`. Seeded via a
migration/seed script — **no self-registration or admin-UI account
creation in v1**; ops_admin accounts are provisioned by running the
seed script with new entries.

**Endpoints** — new `StaffAuthController`, mounted alongside (not
replacing) the existing partner `AuthController`:

| Method | Path | Body | Response |
|---|---|---|---|
| `POST` | `/v1/staff-auth/login` | `{ email, password }` | `{ accessToken, expiresIn, staff: { id, displayName, role } }` |
| `POST` | `/v1/staff-auth/logout` | — | `204` (stateless JWT; client discards token) |
| `GET` | `/v1/staff-auth/me` | — (bearer token) | decoded staff identity |

Staff JWT is signed with a **third, distinct secret** — separate from
both the partner JWT secret and the `CONSENT_RECEIPT_SECRET` — matching
the existing pattern of not reusing signing keys across trust
boundaries.

**Guard** — new `StaffJwtAuthGuard`, applied to `ConsentController`
**in addition to** the existing partner `@Protected()` guard. A
consent-creating/revoking request must carry both a valid partner JWT
(service-to-service trust, unchanged) and a valid staff JWT (which
human triggered it). `req.staffUser` populates
`GrantEventEntity.metadata.initiatedBy` for audit purposes.

**Frontend session** — staff JWT held in memory + `sessionStorage`
(cleared on tab close; a true httpOnly cookie isn't achievable from a
client-only Next.js app without a backend-for-frontend, and that's out
of scope here). `middleware.ts` gates all routes except `/login` on
token presence; a 401 from any API call redirects to `/login`,
preserving the current URL to return to after re-auth.

## 5. Information Architecture

Sidebar shell: **Applications / New Case / Settings** (three items —
no standalone Consents section; consent visibility is folded into
Applications per scope above).

- **`/login`** — email/password, redirects to `/applications`.
- **`/applications`** — case list. Each row carries a consent-status
  indicator (dot + label, e.g. "Granted", "Pending OTP", "Consent
  required") sourced from that case's banking connections, plus filter
  chips ("Consent pending", "Consent expired") so staff can spot stuck
  cases without opening each one.
- **`/applications/[id]`** — the case page. Replaces today's
  monolithic `page.tsx` client-state-machine. Contains: product/loan
  summary, the **Connections panel** (§6), and the risk dashboard once
  scoring runs. "Run Scoring" is disabled (with a tooltip explaining
  why) until every required banking connection is `Granted` with a
  live receipt — this replaces the current silent `400
  CONSENT_REQUIRED` failure mode entirely.
- **`/new`** — start-a-case flow (customer ID/CNIC + loan context),
  replacing `ScoringPlayground`'s inline creation; routes into
  `/applications/[id]` on submit.
- **`/settings`** — minimal in v1: shows the logged-in staff identity.

This also retires `page.tsx`'s hardcoded-ID-pattern connection
auto-discovery (`page.tsx:44-77`) — connections come from real case
state, not string-matched heuristics.

## 6. Consent Panel — States & Data Flow

The Connections panel lives inline in the case page (not a modal).
Per banking connection row, every reachable backend state maps to a
distinct UI state:

| Backend state | Panel shows | Actions |
|---|---|---|
| No consent record yet | "Not connected" | **Request Consent** |
| `pending` (OTP sent) | "Pending · OTP sent" + elapsed timer | (auto-polling) |
| `pending`, lazily expired on read | "Expired" | **Request Consent** (retry) |
| `granted` + live receipt | "Granted · expires in Nm" | **Revoke** |
| `granted`, receipt TTL lapsed (not revoked) | "Access expired — receipt lapsed" | **Request Consent** (re-grant) |
| `denied` (customer declined or OTP lockout) | "Denied" | **Request Consent** (retry) |
| `revoked` | "Revoked" + caveat copy (§7) | — |

**Status ramp** (5 distinct hues, not a recycled 3-color
success/warning/error trio, so staff can tell *denied* — customer said
no — from *revoked* — we pulled it — from *expired* — it just timed
out — at a glance): pending amber, granted teal, denied red, expired
neutral gray, revoked blue. See §8 for exact tokens.

**Data flow:** React Query `useQuery` on `GET /v1/consents/:id`, with
`refetchInterval` active only while status is `pending` (every 4
seconds), stopping on any terminal state, and not polling while the
tab is backgrounded (`refetchIntervalInBackground: false`). "Request
Consent" triggers `POST /v1/consents`, then the panel immediately shows
`pending` and starts polling using the returned `consentId`.
"Run Scoring" reads consent status from the same query cache — enabled
only when every required banking connection is `granted` with
`expiresAt` in the future.

**Signature moment:** when a row's status flips from `pending` to
`granted` (observed via polling, not just on initial load), a brief
verify-pulse animation sweeps the row — a deliberate, one-time
acknowledgment that a real customer just authorized real access. This
is the one animated flourish in the app; everywhere else stays quiet
and functional per shadcn defaults.

## 7. Error Handling & Edge Cases

- **OTP lockout / customer decline** → backend returns `denied`;
  panel shows "Denied" with a retry action. No lockout-mechanism
  detail surfaced to staff — they don't need it, just that it failed
  and can be retried.
- **Stale `CONSENT_REQUIRED` from scoring** (race: receipt expires
  between button-enable and click) → caught and shown as "A
  connection's access expired — reconnect to continue," which also
  invalidates the React Query cache for that consent so the panel
  reflects the true state immediately.
- **Revoke confirm dialog** (shadcn `AlertDialog`): *"This stops the
  bank from sharing new data. Data already fetched in roughly the last
  30 minutes may still be usable by connected systems until it
  naturally expires."* This is the portal being honest about
  KL-CONSENT-001 rather than implying instant hard revocation.
- **Staff session expiry mid-flow** → 401 redirects to `/login`,
  preserving the current case URL so an in-progress pending consent
  isn't lost from context on re-auth.
- **Multiple staff viewing the same case** → not solved with locking;
  server-truth polling means both staff see accurate live status, just
  no "someone else is here" presence indicator. Flagged as an accepted
  gap, not a v1 requirement.

## 8. Visual Design System — "Vault & Verify"

Replaces the current Stripe-purple clone. Metaphor: consent as a
security check clearing — verification, access control — rather than
"Ledger & Seal"'s warmer stamped-document metaphor (considered and
rejected in favor of this direction). Dark-first, but built on CSS
custom properties so a light-mode follow-on is a token swap, not a
rewrite.

**Core palette:**

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#0D1117` | app background |
| `--surface` | `#161B22` | panels, cards |
| `--border` | `#21262D` | hairline dividers only — no heavy card shadows |
| `--accent` | `#2EC4B6` | primary actions, links, focus ring |
| `--text` | `#E6EDF3` | primary text |
| `--text-muted` | `#8B949E` | secondary text, inactive nav |

**Status ramp** (5 distinct hues — do not compress back to 3):

| State | Hex | 
|---|---|
| Pending | `#E6B800` (amber) |
| Granted | `#2EC4B6` (teal — same as accent, reinforces "this is the good state") |
| Denied | `#F85149` (red) |
| Expired | `#8B949E` (neutral gray) |
| Revoked | `#79C0FF` (blue) |

Rendered as dot-indicator pills (a 5-6px filled circle + label), not
filled badge chips — smaller footprint in dense tables, reads closer
to Linear/Vercel/GitHub's status conventions than the current heavy
`.stripe-badge` treatment.

**Typography:** keep Inter for UI/body text — it remains genuinely
strong for dense, data-heavy screens and isn't the axis worth fighting
on. Add a monospace face (JetBrains Mono or IBM Plex Mono) for all
identifiers: consent IDs, customer IDs/CNICs, timestamps, receipt
tokens — reinforces the verification/audit feel and improves scanability
of technical data in tables.

**Iconography:** lucide-react throughout, no emoji anywhere in the
product (nav icons, connection-type icons, status affordances all use
line icons).

**Component patterns:** pulled from the Linear/Vercel/Radix school —
hairline borders instead of shadows, generous row height in tables,
dot-indicator status pills, monospace-aligned data columns, minimal
sidebar with icon+label nav items and an identity block pinned to the
bottom.

## 9. Testing Strategy

- **Backend:** unit tests for `StaffAuthService` (login, JWT issuance,
  bcrypt verification) and `StaffJwtAuthGuard`; integration test
  confirming `ConsentController` now requires both partner and staff
  JWTs.
- **Frontend:** component tests for the Connections panel's state-table
  rendering (mock each of the 7 backend states from §6, assert correct
  status pill + available actions) and for polling start/stop
  behavior (starts on `pending`, stops on any terminal state, respects
  background-tab pause).
- **Manual/E2E walkthrough:** full docker-compose stack, log in as a
  seeded staff account, create a case, request banking consent,
  complete OTP on the (unchanged) stub bank Allow page, confirm the
  panel transitions pending → granted with the verify-pulse animation,
  run scoring, then revoke and confirm the honest-caveat copy appears.

## 10. Open Items Carried Forward (not blocking this spec)

- KL-CONSENT-001 itself (revoke not invalidating live receipts) is a
  backend gap this portal only surfaces honestly — a real fix (receipt
  introspection/jti-denylist) is separate work.
- `markReceiptUsed()` wiring into the live fetch path should be
  verified before the portal implies single-use receipt behavior
  anywhere in copy.
- Shariah-compliant scoring UI is a separate follow-up spec.
