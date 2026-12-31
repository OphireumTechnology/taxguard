# 11. Provider integration readiness (MR39)

**No provider was contacted, no real money moved, and no integration is certified.** All tests use stand-ins or a sandbox inside the application.

| Provider | State | Needed from the owner |
| --- | --- | --- |
| Identity and MFA (Supabase) | Tested with a stand-in | Staging project |
| Payments (Stripe events) | Tested with signed synthetic events; off | Choice of provider, test account |
| Email (Resend) | Tested with a stand-in | Sending domain and account |
| OCR (Google Document AI) | Tested with a stand-in | Processor and a new, restricted key |
| Malware scanner | Tested with a stand-in | Choice of scanner |
| Document storage | Tested with a stand-in | Private bucket |
| AI models (OpenAI, Gemini, local) | Tested with a stand-in | Data terms, budget, approval |
| Calendar (Google) | Tested with a stand-in; off | OAuth client, and D13 for storing tokens |
| Alerts (signed webhook) | Tested with a stand-in | Receiving address and a person on call |
| Accounting sync (QuickBooks, Xero) | Authorization steps only | Provider account |
| Electronic signature | Interface only | Contract |
| Electronic filing (IRS MeF) | Interface only; stays off | EFIN or ETIN, a transmitter, IRS testing |
| SMS, bank data | Not built | Decide whether they are wanted |

## Payments

| Rule | Result | Test |
| --- | --- | --- |
| Only a signed, recent event for the right environment counts | Passed | `paymentProviderEvents.db` |
| The same event twice, or several events for one payment, counts once | Passed | Same |
| Events in any order, repeated and at the same moment give the same books (12 random orders) | Passed | Same, new |
| Two full refunds at the same moment never refund more than was paid | Passed | Same, new |
| A lost answer or a busy database: the provider's repeat finishes the work once | Passed | Same, new |
| Partial payments, partial refunds and disputes | Passed | Same |
| More than the balance goes to a manager instead of being booked | Passed | Same |
| One practice's event cannot touch another practice | Passed | Same |
| Differences are listed for a manager | Passed | Same |
| Provider timeout, retry and pause after repeated failures | Passed | `mr38ProviderResilience` |
| A real charge, refund or payout | **Not tested** | Needs a provider |
