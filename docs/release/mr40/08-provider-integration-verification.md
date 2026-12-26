# 8. Provider integration (MR40)

**No provider was contacted. Real communication: none.** Every test uses a stand-in, and every real integration is BLOCKED until the owner has an account or contract.

| Provider | State | Time limit | Repeats | Pause after failures | Repeat-safe | Needed |
| --- | --- | --- | --- | --- | --- | --- |
| Supabase: data, identity, files | Stand-in tested; hosted BLOCKED | **20 s, files 120 s (new, D77)** | Once, only after a duplicate key | No | Request keys in the database | Staging project |
| OpenAI | Stand-in tested; BLOCKED | 30 s | None | Yes | Advice only | Terms, budget |
| Gemini, local models | Stand-in tested; BLOCKED | Up to 30 s | At most 2, only if nothing was sent | No | Advice only | Terms, budget |
| Email (Resend) | Stand-in tested; BLOCKED | 5 s | None | Yes | Key per message | Domain, account |
| Payments (Stripe events) | Synthetic signed events; BLOCKED | Provider sends | Provider repeats | Not needed | Each event once | Test account |
| OCR (Google Document AI) | Stand-in tested; BLOCKED | 10 s | None | Yes | Bound to the file's fingerprint | Processor, new key |
| Malware scanner | Stand-in tested; BLOCKED | 30 s | None | Yes | Signed answer for one file | Choice of scanner |
| Alerts (webhook) | Stand-in tested; BLOCKED | 5 s | 3 | Yes | Key per alert | Address, person on call |
| Calendar (Google) | Stand-in tested; off; BLOCKED | 8 s | 3 | Yes | Fixed event number | OAuth client, D13 |
| Accounting sync | Sign-in steps only; BLOCKED | | | | | Provider account |
| Electronic signature | Interface only; BLOCKED | | | | | Contract |
| Electronic filing (IRS) | Interface only; off; BLOCKED | | | | | EFIN or ETIN, transmitter, IRS tests |
| SMS, bank data | Not built | | | | | Decide whether wanted |

## Checks of incoming messages

| Rule | Result |
| --- | --- |
| Payment event without a valid, recent signature is refused | Passed |
| The same event twice counts once | Passed |
| Events in any order give the same books | Passed |
| Scanner answer with a wrong signature is refused | Passed |

Tests: `paymentProviderEvents.db`, `mr38ProviderResilience`, `mr38OpenAiCircuit`, `databaseCallTimeout`, `authenticatedScanner`.

**D77:** calls to the main database service had no time limit. If the service hung, each request would have waited for minutes. A call that runs out of time is not repeated, because a write may already have been done.
