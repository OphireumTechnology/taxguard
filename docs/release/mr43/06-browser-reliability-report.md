# 6. Browser reliability report (MR43)

**Every browser check passed**

| Topic | Result |
| --- | --- |
| Form mapping test, 15 times, each with a new server and database, no retry | 15 of 15 passed, 0 test runs failed |
| Audit log screen, 15 times | 15 of 15 times |
| Complete browser suites on the built website | 295 tests, 0 failed |
| Names that match two elements | Exact names since D90 |
| Moving between screens | `loaded()` waits until no request is open |
| Requests of a page that was left | No longer waited for; a page that ends its own request is judged by the next page |
| Late answers for an earlier choice | D92: five tests hold back the answer on purpose |
| Account change, authenticator, expired session | `provider/11-client-mfa`, `15-phase12c-recovery`, `08-durable-staff-security` |
| Time limits | None was raised |

## Still not explained

In one MR40 run the audit log screen gave no answer for 20 seconds (R23). It did not happen again in 60 repeats and in every complete run since. Every failure now records a trace.

Only Chromium (Microsoft Edge) was tested.
