# 18. Final GO/NO-GO (MR36)

## **Production: NO-GO. Staging: NO-GO until the owner authorizes it.**

| Gate that engineering can meet | State |
| --- | --- |
| Unit, database and browser suites | 5,150 tests passed, 0 failed, on `08fbc12d` |
| Build, boundary, secret scan, dependency audit, traceability | Passed |
| Hosted CI on the pushed commit | Pending: read it on pull request 125 |

| # | Open gate | Who |
| --- | --- | --- |
| 1 | D13: Supabase as the authoritative schema | Owner |
| 2 | Staging environment and secrets | Owner |
| 3 | Read access and database fingerprint | Owner |
| 4 | Migration batches approved and rehearsed | Owner |
| 5 | Rollback script rehearsed for each migration batch | Engineering |
| 6 | Backup and restore drill | Owner |
| 7 | Hosted sign-in with MFA for every role | Owner, engineering |
| 8 | Providers commissioned | Owner |
| 9 | 2025 tax figures confirmed | CPA |
| 10 | Outside security test | Owner |
| 11 | Retention, legal hold and consent policy | Owner, counsel |
| 12 | Git history decision (D23) | Owner |
| 13 | Leaked Google keys revoked | Owner |
| 14 | Pull requests decided | Owner |
| 15 | AI provider terms | Owner |
| 16 | Alerts reach a person | Owner |
| 17 | Independent review of pull request 125 | Owner |
| 18 | Production deployment approved | Owner |

## Order of approvals

1. Revoke the two leaked Google keys. This does not depend on anything else.
2. Decide D13.
3. Approve a staging environment and the first migration batch.
4. Start the signature, filing, email and scanner contracts, and the CPA review.
5. Order the outside security test once staging works.
6. Have someone other than the author review pull request 125.

## Restrictions kept

No push to main, force push, merge, deployment, hosted database change, filing or history rewrite. No test was disabled or weakened to pass. No real taxpayer data was used.
