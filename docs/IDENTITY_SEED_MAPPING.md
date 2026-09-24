# Cross-domain test identity mapping (PoC)

Scoring partners send `customerId` on Platform Core requests. Connector-stubs maps that value to Gallios export identity fields (`cnic`, `brn`, `ntn`, `mobile_number`).

| Scoring `customerId` | Export field | Used by domains |
|----------------------|--------------|-----------------|
| `42101-1234567-1` | `cnic` | banking, bureau, wallet, telco, utility, investment, fbr |
| `42101-1236543-1` | — | (not seeded; expect 404) |
| `BRN-424012222224` / `NTN-*` | `brn` | ecommerce merchants, SME banking |
| `0300-1234567` | `mobile_number` | wallet, telco (when queried by mobile) |

Constants live in `@gallio/provider-common` (`TEST_CNIC`, `TEST_MOBILE`, `TEST_BRN`, `TEST_NTN`). Each provider container seeds one row per identity when `SEED_ON_STARTUP=true`.
