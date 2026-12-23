# TAXGUARD AI: MR38 DEVELOPMENT REPORT

| | |
| --- | --- |
| DEVELOPMENT | PARTIAL |
| FUNCTIONAL VERIFICATION | PARTIAL: everything that can run locally passes; nothing hosted was tested |
| STAGING | NOT READY: no staging environment, and no approval to create one |
| PRODUCTION | **NO-GO** |

## 1. Executive summary

MR38 repaired 21 defects: 12 before the last sprint, 6 during it and 3 during the closure work (Master Completion 34.0). All are fixed and tested.

The closure work also built three missing parts, all closed until the owner approves them: signed payment events with refunds, disputes and reconciliation; the production route for staff access; and a super administrator console with a stored audit log.

Every production database function was checked with valid requests from people who have no right to them. None got client data or changed a client record.

Seventeen gaps remain, each waiting for the owner, a CPA, counsel or a provider. The most urgent is revoking two exposed Google keys.

## 2. Starting SHA

`a768f6a4ae790a17c94586abddc7f8aad11c12d6` (pull request 125). The last sprint started at `4a9eac1e88435a1f21d8652301b195860104dd74`, the closure work at `49571d12`.

## 3. Final SHA

Code: `348a0bbd511dfceee455838924f52c92687961f6`. The next commit adds only these documents and their checksums.

## 4. Files inspected

No complete count was kept. Covered by tools: all tracked files (secrets), all 281 production functions, all 133 migrations, 404 reachable frontend files.

## 5. Files modified

93 files changed, 3843 insertions(+), 690 deletions(-) since `a768f6a4`, without these reports. Most in: `src/server` (35), `src/tests` (17), `src/tests-db` (9), `docs/development` (8), `docs/proposed-migrations` (8), `scripts/release` (4).

## 6. New features

- Authorization replay for database functions, with a report command.
- Google Calendar adapter: off, not mounted.
- Circuit breakers and a signed alert webhook: off by default.
- Recording a reviewed extraction as a fact (local application).
- Proposals `20261224090000` (staff assignment), `20261224100000` (payment events) and `20261224110000` (inspection audit).
- Staff access, super administrator and payment event routes in the production application, closed.

## 7. Repaired features

D41 to D61 in `gap-register.csv`, each with its commit and test.

## 8. Stage by stage

| Stage | State | Missing |
| --- | --- | --- |
| 1 Onboard | Partial | Hosted identity, consent policy |
| 2 Collect | Partial | Scanner, private storage |
| 3 Validate | Partial | OCR provider |
| 4 Record | Partial | Production function (D13) |
| 5 Reconcile | Verified | |
| 6 Review | Verified | |
| 7 Report | Partial | Stored report history |
| 8 Plan | Partial | Advisory policy |
| 9 Prepare | Blocked | CPA review of the 2025 figures |
| 10 Approve | Verified | |
| 11 Sign | Blocked | Signature provider |
| 12 File | Blocked | EFIN, transmitter, IRS testing |
| 13 Government feedback | Blocked | Follows stage 12 |
| 14 Resolve | Blocked | D13 |
| 15 Monitor | Partial | Follows stage 12 |
| 16 Archive | Blocked | Retention policy |
| 17 Renew | Blocked | D13 |
| 18 Repeat | Blocked | D13 |

"Verified" means locally, with synthetic data.

## 9. Client portal

Partial. Works locally from registration to the approved return. Clients can register themselves; the owner must confirm this (R17). Signing, filing and file downloads wait for providers. Uploads that break off leave nothing behind.

## 10. Accountant portal

Partial. Works locally. Its production routes are closed until migrations are approved. Extracted values and tax facts now need real input.

## 11. Reviewer portal

Partial. Works locally; a preparer can never review their own work. Production routes are closed.

## 12. Administrator portal

Partial. Works locally. The staff access and super administrator interfaces are built for production but closed. There is no role change and one practice per installation.

## 13. Database changes

Three new proposals with their rollbacks. Nothing was applied to a hosted database.

## 14. RPC repairs

- `taxguard_assign_staff`: the caller is checked and an audit entry is written (proposal).
- `taxguard_pay_apply_event` and `taxguard_pay_reconciliation`: new (proposal).
- `taxguard_super_admin_record_view`: new (proposal).
- Simultaneous work on one engagement is retried instead of failing.
- Two rollback scripts now refuse when they would delete history.

## 15. Migration verification

133 migrations apply in order to an empty database. The release candidate check passes. None is approved.

## 16. Rollback verification

120 of 120 scripts rehearsed, 0 failed. 13 core migrations need a backup instead.

## 17. D13 status

Not decided. `03-d13-owner-decision-form.md` is ready to sign.

## 18. AI agent improvements

61 identities exist: 60 agents and one reserved. None is commissioned. No repair was needed. See `09-ai-workforce-audit.md`.

## 19. Provider status

15 integrations: 10 tested with stand-ins, 0 in a provider sandbox, 0 live, 3 blocked, 2 not built. See `provider-integration-matrix.csv` and `10-hosted-infrastructure.md`.

## 20. Security remediation

Payment evidence, error answers, logging, function rights and staff assignment. See `11-security-acceptance.md`.

## 21. Credential incident

Not resolved. Both alerts were open on 2026-12-23. The owner's steps are in `04-owner-credential-actions.md`.

## 22. Test results

| Suite | Passed | Failed |
| --- | --- | --- |
| Unit and HTTP | 4,503 | 0 |
| Database (real PostgreSQL) | 482 | 0 |
| Browser | 274 | 0 |

1 skipped in the unit suite because it needs a browser path; run on its own with one (`TAXGUARD_TEST_CHROMIUM`), it passed. The authorization replay passed. The first full run, on `f258661a`, failed two checks: the list of reviewed database functions lacked the two new ones, and the browser code check did not know the new release gate entry. `80152eec` fixes both. It changes one test, one reviewed list and the checksums, and no application code, so the browser suites were not repeated on it. `348a0bbd` adds one database test (sign-out on the final schema), which passes; its file was run on its own.

Full table with commands, times and exit codes: `05-verification-evidence.md`.

## 23. GitHub Actions results

- Pull request 125 at `a768f6a4`: all checks pass.
- Pull request 126 at `1aaff269`: one check fails because of D41, which is fixed here.
- Pull request 127 (built on 126) passes its checks. Its conflicts with this work are in generated files only.
- The MR38 commits have not been pushed, so GitHub has not tested them.

## 24. Staging readiness

Not ready. The plan is MR36 report 16. Needed: approval, a separate Supabase project, a host, and synthetic users.

## 25. Independent review status

Not started and no reviewer appointed. The package is `06-independent-review-package.md`.

## 26. Outstanding development

After a decision or approval: filing, notice, renewal and rollover functions (R4), role changes (R9), the extraction button (R12), calendar token storage (R16). Without any approval: concurrency tests for the remaining writing functions, stored report history, and tracing each screen control to its function.

## 27. Outstanding external dependencies

Identity, signature, filing, OCR, scanner, storage, email, payments, accounting sync, calendar, AI terms, staging host and an outside security test.

## 28. Outstanding approvals

| Who | What |
| --- | --- |
| Owner | See `12-owner-approval-package.md`: D13, migrations, staging, providers, role change rule, pull requests |
| CPA | 2025 figures |
| Counsel | Retention, legal hold and consent |
| Independent reviewer | Security review |

## 29. Production blockers

R1 to R7 in `gap-register.csv`, and every gate below that is not PASS.

## 30. Next actions

1. Owner: revoke both Google keys.
2. Owner: sign the D13 form.
3. Owner: allow this work to be pushed to pull request 125.
4. Owner: merge 125, then 126 and 127 after their updates.
5. Owner: approve staging. CPA: review the 2025 figures.

## Metrics

| Group | Figures |
| --- | --- |
| Requirements | 172 total: 109 verified, 2 implemented but not verified, 22 partial, 4 not started, 0 failed, 23 waiting for approval, 12 waiting for a provider |
| Defects | 21 total: 0 P0, 5 P1, 11 P2, 5 P3. 21 repaired, 0 remaining. 12 before the last sprint, 6 in it, 3 in the closure work |
| Gaps | 15 before, 0 closed, 2 added (R16, split out of D52; R17, client registration), 17 now: 2 partly done, 10 waiting for approval, 3 for a provider or environment, 1 security incident and 1 repository setting open |
| Database | 197 tables, 546 functions (281 used by production, 0 missing), 133 migrations, 120 rollback scripts, 0 failed rollback tests, 13 backup-dependent migrations |
| Testing | 5,259 passed, 0 failed, 1 skipped there and passed on its own: unit 4,503, database 482, browser 274. Replay: 17,480 outsider requests, 0 failures |
| Portals | No percentage: no traced inventory of every control exists |
| AI and integrations | 60 agents and 1 reserved, 0 approved; 15 integrations, 10 mock-verified, 0 sandbox, 0 live |

## Release gates

`release-gates.csv`: staging 13 PASS, 2 BLOCKED; production 8 BLOCKED, 5 NOT_EXECUTED.
