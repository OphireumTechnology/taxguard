# 8. Provider integration report (MR41)

**No provider was contacted, because no test account exists. Integration readiness: NOT READY.** Results below come from stand-ins and prove only our side.

| Provider | Stand-in tests | Real integration | Needed |
| --- | --- | --- | --- |
| Supabase: data, identity, files | Passed | BLOCKED | Staging project |
| Payments (Stripe events) | Passed | BLOCKED | Test account |
| Email (Resend) | Passed | BLOCKED | Domain, account |
| Text recognition (Google Document AI) | Passed | BLOCKED | Processor, new key |
| Virus scanner | Passed | BLOCKED | Choice of scanner |
| AI models (OpenAI, Gemini, local) | Passed | BLOCKED | Terms, budget |
| Alerts | Passed | BLOCKED | Address, person on call |
| Calendar (Google) | Passed; switched off | BLOCKED | OAuth client, D13 |
| Accounting sync | Sign-in steps only | BLOCKED | Provider account |
| Electronic signature | Interface only | BLOCKED | Contract |
| Electronic filing | Interface only; switched off | BLOCKED | IRS authorization, transmitter, IRS tests |

Time limits, repeats and pauses after failures did not change; the table is in `docs/release/mr40/08-provider-integration-verification.md`.
