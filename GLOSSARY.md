# Gallios

An open-finance API for lenders in Pakistan. It pulls an applicant's consented data from institutions, turns it into a
credit assessment, and returns that to the fintech, which makes the lending decision.

## Language

### Who is involved

**Applicant**:
The person or business a fintech asks Gallios to assess.
_Avoid_: customer, borrower, user

**Thin-file applicant**:
An applicant with little or no credit bureau history but years of other financial activity, such as a salary paid into
a bank, daily wallet use and bills paid on time. Gallios adds the most value for them.
_Avoid_: thin (on its own), bureau-thin, credit-invisible, unbanked

**Fintech**:
A company that integrates Gallios's API to assess its own loan applicants. Gallios's customer.
_Avoid_: partner, client, lender

**Developer**:
A person at a fintech who signs in to Gallios to manage the fintech's credentials and products.
_Avoid_: user, admin, account owner

**Institution**:
One organisation Gallios pulls applicant data from, such as HBL or FBR.
_Avoid_: holder, data holder, provider

**Operator**:
A member of the Gallios team running the platform.
_Avoid_: admin, staff

### Fintech access

**Credentials**:
A fintech's client ID and secret. Gallios shows the secret once, when it is created.
_Avoid_: API key, keys

**Access token**:
What a fintech gets in exchange for its credentials, and sends with every API call. It is short-lived.
_Avoid_: token (on its own), API key

**Sandbox**:
Where fintechs use Gallios: stub institutions holding made-up applicants. v1 has no other environment.
_Avoid_: test mode, staging

### Consent and data

**Consent session**:
The consents one applicant gives one fintech for one product application, gathered together.
_Avoid_: Link, link token, item

**Consent screens**:
The web pages Gallios runs where an applicant sees what a fintech is asking for, picks their institutions, and is sent
to each one to authenticate. The fintech opens them from its own app.
_Avoid_: Link, widget, hosted pages

**Consent**:
An applicant's permission for one fintech to read one institution's data, in one domain, for one product, once.

**Access grant**:
What an institution issues once the applicant has authenticated with it. It allows exactly one pull.
_Avoid_: receipt, AccessReceipt, token

**Domain**:
One of the eight kinds of institution: banking, bureau, FBR, wallet, telco, utility, investment, e-commerce.
_Avoid_: source type, category

**Pull**:
One read of one institution's data under one access grant.
_Avoid_: fetch, export

**Attribute**:
A lending variable derived from an applicant's raw data, such as a monthly income estimate.
_Avoid_: feature

### Assessment

**Product**:
A kind of credit assessment Gallios sells, which a fintech subscribes to separately. v1 has four, one per kind of
loan: BNPL, car loan, home loan, SME lending.
_Avoid_: use case

**Subscription**:
A fintech's choice to use one product. A fintech can call only the products it subscribes to.
_Avoid_: plan, enabled products, entitlement

**Assessment**:
What Gallios returns for one application: a score, risk band, knock-outs, reason codes, affordability figures, data
confidence, and the attributes behind them.
_Avoid_: score (for the whole), result, decision

**Knock-out**:
A disqualifying condition, such as an open default, that Gallios reports and the fintech acts on.
_Avoid_: hard stop, decline

**Insufficient data**:
The outcome when an applicant's pulled data falls below the product's minimum. Gallios names what is missing and returns
no score.

### Demo

**Demo fintech app**:
A sample fintech built on the public API to show Gallios end to end. Not part of the product.
_Avoid_: portal, underwriter portal
