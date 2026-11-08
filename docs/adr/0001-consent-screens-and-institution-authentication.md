# Gallios runs the consent screens, and institutions authenticate applicants

A fintech opens Gallios's consent screens from its own app, naming the applicant and the product. The applicant picks
institutions there and authenticates at each one, and each institution alone decides who may act for an account,
including a business's. Gallios has no applicant login and records no business owners: the fintech vouches for which
applicant it means, and the institution checks that the person holds the account. This is how Plaid and similar
aggregators work, it keeps the consent wording and the institution's check out of the fintech's hands, and Gallios
needs no identity data of its own.

## Considered options

- **API-only consent, with screens built by each fintech.** Gallios would run no applicant-facing pages, but it couldn't
  show what the applicant was told, and the institution's OTP would pass through the fintech's app.
- **An applicant login on Gallios.** It would let an applicant see their history across fintechs, but needs an identity
  store and an authentication method of our own. The private link on the consent confirmation covers what v1 needs
  (CON-9).
- **Gallios records business owners and decides who may consent for a business.** It would let SME assessments use
  owner data, but Gallios has no reliable source of ownership, and institutions already know who controls their
  accounts.

## Consequences

- A fintech that names the wrong applicant can't pull anyone's data, because the institution sends its OTP to the
  account holder. With the stubs' fixed OTP (`000000`) this protection exists only on paper.
- SME lending assesses the business's own records only. Owner and guarantor data are out of scope for v1.
