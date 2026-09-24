# Bank AIS consent — design (walk-in fintech)

**Status:** Stub implemented in platform-core, connector-stubs, and bank-service (`ConsentStubModule`). Not a live bank integration.  
**Scope:** Banking consent only. Loan application forms and World Bank mapping are out of scope.  
**Primary real-world story:** the customer **walks into the fintech**, asks for a loan. Staff start the file on the shop PC. The **bank** sends OTP to the customer’s phone (PoC: stub OTP `000000` on `bank-service`); they Allow on the **bank host**. Scoring follows as soon as status is `granted`. A **48-hour pending expiry** is only a safety net if they ignore the SMS — not because the bank takes days.

Swagger: `:3000/docs` tag **Consent**, `:8080/docs` fetch `consentReceipt`, `:3001/docs` tag **ConsentStub**.

---

## 1. Who does what

| Actor | Does | Does not |
|---|---|---|
| **Customer (Ahmed)** | On **his phone**: opens HBL, enters **HBL’s** OTP, taps Allow or Deny | Type HBL PIN on the shop PC; let staff “approve for him” |
| **Fintech staff** | Enter CNIC / product / bank; `POST /v1/consents`; wait until `granted`; then `POST /v1/scoring` | Send the bank OTP; open HBL login on the staff browser; use partner JWT as if it were Ahmed’s yes |
| **Gallios (`platform-core`)** | Store the pending grant; after Allow, issue a **short** receipt; refuse HBL fetch without it | Host the bank login page as the real HBL |
| **HBL (`bank-service` `:3001`)** | SMS OTP to Ahmed’s **bank-registered** mobile; Allow page next to `/api/export`; check the ticket on export | Let Gallios’s API key alone mean “customer consented” |
| **connector-stubs `:8080`** | Forward the ticket on banking `POST /api/export` | Any customer UI |

Paper T&Cs at the desk are **not** an HBL AIS grant. Bureau / wallet / telco / FBR stay as today (partner-attested). eCIB is still a regulator pull, not this ticket.

---

## 2. The flow (locked)

```text
Day 0 — shop
  Ahmed asks for a loan
  Staff (partner JWT) → POST /v1/consents  { cnic, hbl, useCase }
  Gallios stores grant status = pending  (expires in ~48h *if unused*)
  HBL texts OTP within seconds
  Ahmed on his phone: OTP + Allow  (typically ~1 minute)
  Staff dashboard: granted → score immediately
  (If he walks out without doing it, staff can still score when he Allows later, until pending expires)

Anytime before pending expiry — Ahmed’s phone
  HBL Allow page  http://localhost:3001/consent/authorize?consentId=…
  Ahmed enters OTP from HBL SMS → Allow
  Gallios: status = granted; short receipt JWT issued (~15–60 min)

Then — shop LOS / back office
  Poll GET /v1/consents/:id  (or webhook)
  When granted → POST /v1/scoring/…  + consentId
  Connector → HBL POST /api/export
    x-api-key           = Gallios-the-company
    x-consent-receipt   = Ahmed’s Allow
  Aggregate → cache → ai-core  (unchanged)
```

```mermaid
sequenceDiagram
  participant Ahmed
  participant StaffPC
  participant Gallios
  participant HBL
  participant AhmedPhone

  Ahmed->>StaffPC: Walks in asks for loan
  StaffPC->>Gallios: POST /v1/consents
  Gallios->>HBL: pending consent
  HBL->>AhmedPhone: SMS OTP from HBL
  Note over AhmedPhone: typically seconds to a minute
  AhmedPhone->>HBL: OTP plus Allow
  HBL->>Gallios: granted
  StaffPC->>Gallios: GET consents id
  StaffPC->>Gallios: POST scoring plus consentId
  Gallios->>HBL: export plus receipt
  HBL-->>Gallios: account features
```

**Do not:** redirect the **staff** browser to HBL. **Do not** host Allow on connector-stubs `:8080`. **Do not** put an HBL password box inside `gallio-web`.

If Ahmed has no phone / no HBL digital banking: skip AIS; score without banking or send him to an HBL branch.

---

## 3. Two clocks

| Clock | Length | Meaning |
|---|---|---|
| **HBL OTP SMS** | **Seconds** | Same as internet-banking OTP. Not a 1–2 day bank process. |
| **Customer Allow** | **Usually ~1–5 minutes** at the shop if he has his phone. Longer only if he leaves without opening the SMS. | |
| **Pending consent expiry** | **Up to ~48 hours** | Safety window *if* he ignores the SMS. Then `expired`. Not “HBL takes two days.” |
| **Access ticket** | **15–60 minutes after Allow** | Fetch + score only. |

---

## 3b. Bank OTP — do we handle it?

**Production: no.** Sending the consent OTP is **HBL’s** problem (their SMS gateway, their registered mobile, their retry/lockout). Gallios and the fintech must **not** generate, store, or collect that OTP.

**PoC: we only fake HBL.** Because `bank-service :3001` *is* the simulated bank, that app stubs “OTP sent” and accepts `000000`. That is **not** `platform-core` or Jazz/Telenor integration.

| | Gallios / fintech **must** handle | Bank (real HBL / our `:3001` stub) handles | We do **not** build |
|---|---|---|---|
| Start | `POST /v1/consents` — pending grant, `authorizeUrl` | — | — |
| OTP SMS | Nothing. Maybe a reminder “check your HBL SMS” | Generate OTP, SMS to MSISDN on the **bank** customer record | Jazz/Zong SMS API, Twilio, NADRA |
| Enter OTP | Nothing on shop PC / gallio-web | Allow page on **bank origin**; verify OTP | Password box inside the fintech UI |
| After Allow | Bank calls `POST /v1/consents/:id/authorize`; we set `granted` + short receipt | — | Full OAuth/FAPI token server |
| Score | Require `granted` `consentId`; send receipt on export | `ConsentGuard` on `/api/export` | Scoring without a ticket |
| Wait | Staff **poll** `GET /v1/consents/:id` (or later webhook) | — | Sitting on OTP for 2 days as the happy path |
| Failures | `pending` / `denied` / `expired`; 400 if score too early | Wrong OTP, lockout (stub: simple) | Real SCA policy, SIM-swap, device binding |

**Specifically on our side:** consent **state machine**, **gate on scoring**, **ticket on HBL export**, **poll UI**, **never** the SMS pipe.

---

## 4. Why this matches the real world

Fintechs (TrueLayer, Plaid OAuth, UK Open Banking AIS) **start** consent; the **customer** authenticates **at the bank**. They do **not** let the fintech tap Allow.

Walk-in breaks **browser redirect on the same PC** (shop machine ≠ Ahmed’s phone). The fix is **decoupled** consent: HBL SMS OTP to Ahmed; staff only poll. Same as UK OB decoupled / CIBA-lite, with a long **intent** expiry and a short **access** token.

| Follow | Why |
|---|---|
| [UK AIS v4](https://openbankinguk.github.io/read-write-api-site3/v4.0/profiles/account-and-transaction-api-profile.html) | `ConsentId` first, customer authorises at ASPSP, then data APIs |
| [TrueLayer auth link](https://docs.truelayer.com/docs/generate-an-auth-link) | Fintech sends user to the **bank**; Mock Bank ≈ our `:3001` OTP stub |
| [Plaid Link OAuth](https://plaid.com/docs/link/oauth/) | Password **not** inside the fintech app |
| UAE Open Finance / FAPI | Production crypto later — not PoC |
| India Account Aggregator | Different topology (consent manager). **Not** our backbone |

PoC shortcut vs full OAuth: after Allow we mark `granted` and mint a receipt JWT instead of `code` → `access_token`. Document that as a stand-in.

---

## 5. HTTP (for Swagger when we build)

**Create** `POST /v1/consents` (platform `:3000`, partner JWT)

```json
{
  "customerId": "42101-1234567-1",
  "institutionId": "hbl",
  "domain": "banking",
  "useCase": "car_loan",
  "scopes": ["accounts.read", "transactions.read", "loans.read", "cards.read"],
  "purpose": "credit_assessment",
  "pendingTtlSeconds": 172800
}
```

**201**

```json
{
  "consentId": "cns_8f3a",
  "status": "pending",
  "authorizeUrl": "http://localhost:3001/consent/authorize?consentId=cns_8f3a",
  "expiresAt": "2026-08-28T13:00:00.000Z",
  "otpChannel": "bank_sms"
}
```

`authorizeUrl` is for **Ahmed’s phone** (QR / he opens HBL). Staff UI does not navigate there.

**Read** `GET /v1/consents/:id` → `pending` | `granted` | `denied` | `expired` | `revoked`.

**Bank Allow** `GET/POST http://localhost:3001/consent/authorize` — OTP stub (`000000` for seeded CNIC). Then bank calls platform `POST /v1/consents/:id/authorize`.

**Score** (existing route + `consents[]` only when banking is in the list)

```json
{
  "customerId": "42101-1234567-1",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "fbr", "institutionId": "fbr" }
  ],
  "consents": [{ "consentId": "cns_8f3a", "institutionId": "hbl" }]
}
```

Scoring **400 `CONSENT_REQUIRED`** if banking is listed but grant is missing / not `granted`. `loanContext` sliders unchanged.

---

## 6. Swagger (required with the code)

| Host | What to add |
|---|---|
| `:3000/docs` tag **Consent** | Create / get / bank-authorize callback / revoke / receipt. Describe **pending 48h vs ticket 1h**, `otpChannel: bank_sms`, Allow **not** on `:3000` or `:8080`. |
| `:3000/docs` tag **Scoring** | `consents[]`; banking requires granted id; bureau does not. |
| `:8080/docs` | `/v1/fetch` forwards `x-consent-receipt` for banking; **no Allow page**. |
| `:3001/docs` (all banks `:3002`–`:3005`) | `/consent/authorize`; export headers `x-api-key` + `x-consent-receipt`; 403 if ticket bad. |

Distinguish three secrets: **partner JWT**, **bank API key**, **customer receipt**.

When implementing: Nest `@ApiTags` / `@ApiProperty` (do not hand-write a second OpenAPI). Then `pnpm swagger:refresh` and [SWAGGER_UI_REFERENCE.md](./SWAGGER_UI_REFERENCE.md).

---

## 7. Functionality changes (what actually changes in Gallios)

Today: partner JWT → `POST /v1/scoring` → connector fetches HBL with **only** `x-api-key` → score. Consent is assumed off-platform.

After this cut, scoring is **the same engine**, with a **gate in front of banking fetch**.

| Layer | Change | Unchanged |
|---|---|---|
| **platform-core** | Consent **register** + gate. No SMS. | Auth, aggregation, cache, AI client, sliders |
| **bank-service** | **Stub only:** fake HBL SMS + Allow page + check ticket on export | Real HBL SMS in production |
| **connector-stubs** | Banking fetch: fail closed without receipt; send `x-consent-receipt`. Map 403 → `holderStatus.denialReason` `consent_missing` / `expired` / `revoked` / `denied`. | Registry, `buildExportRequest`, non-bank fetches |
| **connector-contracts** | `consentReceipt` on fetch request; extra denial reasons | Fragment envelope |
| **gallio-web** | Staff: create consent → **wait/poll** `GET /v1/consents/:id` → score with `consentId`. Show “OTP sent by HBL.” Do **not** embed bank login. Non-banks: existing Connect checkboxes. | Scoring playground sliders, risk dashboard |
| **ai-core** | None | All agents |
| **Wallet / bureau / telco / FBR / …** | None | Still `{ domain, institutionId }` only |

**SRS [srs.md](./srs.md) §2.3 (when code ships):** banking needs a customer grant at the bank; other domains stay partner-attested. Do not edit SRS until then.

**Out of scope:** loan form, World Bank schema, live NADRA/eCIB, staff Allow, FAPI/mTLS, 90-day connected-app, India AA.

---

## 7b. Known limitations

> **KL-CONSENT-001:** Revoke does not invalidate already-issued unexpired receipts; mitigated by short TTL; introspection deferred.

Platform scoring refuses a revoked consent immediately. Connector-stubs and bank export verify HMAC signature + `exp` only (no Consent.status lookup). A stolen or replayed AccessReceipt JWT can still call `/v1/fetch` or `/api/export` until TTL (`CONSENT_RECEIPT_TTL_SECONDS`, default 1800). Token introspection / jti denylist is out of this cut.

---

## 8. Proposed SRS sentence (banking only)

> For each `dataHolderConnections` entry with `domain=banking`, the partner must supply a `consentId` from `POST /v1/consents` that the customer granted **at that bank** (SCA/OTP from the **bank**, on the customer’s device). Gallios forwards a short-lived receipt to `POST /api/export`. Pending grants may last up to 48 hours. Non-banking domains remain partner-attested.

---

## 9. Checklist

**Design**

- [x] Walk-in primary; Allow on Ahmed’s phone  
- [x] OTP SMS from **HBL**, not the fintech  
- [x] Typical Allow in minutes (bank OTP is instant); pending expiry ~48h only if unused; access ticket ~1h after Allow  
- [x] Allow UI on bank `:3001`, not connector `:8080`  
- [x] Loan form / World Bank deferred  

**With the implementation**

- [x] Platform / connector / bank Swagger as in §6  
- [x] SYSTEM_OVERVIEW fetch step + this file  
- [ ] **KL-CONSENT-001** — introspection so revoke kills live receipts (open)  
- [ ] SRS §2.3 when shipped  
