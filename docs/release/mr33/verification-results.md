# MR33 verification results

Code under test: commit `797dd154` on `claude/mr33-integration`; the second round below covers `e4f7f0bc`. Local Windows machine, synthetic data, loopback only.
The browser suites used Microsoft Edge through Playwright against a throw-away PostgreSQL database.

| Check | Main `2a63192b` | Repaired branch |
| --- | --- | --- |
| TypeScript | pass | pass |
| Production build | pass | pass |
| Unit tests | pass (before the new tests existed) | **4,040 of 4,040 passed**, 208 files |
| Database suite | 421 of 421 passed | **428 of 428 passed**, 74 files (two halves run side by side) |
| Browser suite, local sign-in | stopped after 5 of 19 files: 25 failed, 22 skipped, 0 passed | **157 of 157 passed**, 19 files |
| Browser suite, provider sign-in with MFA | not run | **68 of 68 passed**, 9 files |
| Production boundary smoke | fails (D1) | 91 of 91 checks passed |
| Production dependency smoke | not run | pass |
| Integration guard, whitespace, branding (48), white-label, secret scan | pass | pass |
| Migration manifest, review bundle, release candidate | pass | pass: 129 files, 43 replay-safe, row security on, 13 NOT VALID |
| Logical recovery rehearsal | not run | pass: 195 tables, 7,219 rows |
| Physical backup rehearsal | blocked | blocked: needs PostgreSQL 17 tools |
| Traceability check | pass | pass after refreshing 8 evidence hashes |
| `npm audit` | 1 critical (development) | 0 |
| Hosted staging checks | not possible | not possible: no staging environment |
| GitHub Actions | 48971722195 passed | not run: nothing pushed |

A first attempt at the local-sign-in browser suite and the unit rerun was cut off when the computer slept; both were run again in full.

## Four-portal report (from the browser suites)

| Portal | Verified in a real browser | Not verified |
| --- | --- | --- |
| Client | Registration, first sign-in creating exactly one client, onboarding form and consent, MFA enrolment, uploads kept in quarantine, document requests, messages without staff notes, appointments, invoices and card payment in sandbox, credits, confidentiality sweep of every client read, phone-width layout, other clients and firms refused | Stages 9 to 18 show status only; hosted identity provider |
| Accountant | Password and authenticator sign-in, engagement staffing, document review, ledger entries waiting for a reviewer, reconciliation, tax research, diagnostics, conclusions, form mapping, draft return, invoices, access ending when the assignment ends | Filing, signature |
| Reviewer | Independent approval and return, refusal of self-approval, book-to-tax approval, calculation review, refusal of unassigned clients and years, phone-width layout | CPA attestation on a hosted system |
| Administrator | Staff invitation with mandatory MFA and activation by a second administrator, MFA recovery with two administrators and fresh sign-in, session revocation, audit views, AI emergency stop, AI command centre reporting nothing commissioned, accessibility audit | Hosted provider administration |

Cross-role journeys verified: client to manager to accountant appointment; preparer to reviewer to manager approvals; manager reassignment;
new client from first sign-in through Stage 9 readiness; other tenants refused at every step.

## Second round (`e4f7f0bc`: second-person ledger, versioned answers, required tax year)

| Check | Result |
| --- | --- |
| Unit tests | 4,048 of 4,048 passed, 209 files |
| Database suite | 428 of 428 passed, 74 files |
| Build, boundary smoke (91), traceability, integration guard, whitespace, secret scan, branding | pass |
| Browser suites | not rerun: the changes touch only the local PostgreSQL application, which the browser suites do not use |

## MR34 round

Results for the AI workforce merge, shared rate limits and signature/e-file contracts are in `docs/release/mr34/final-engineering-report.md`.
