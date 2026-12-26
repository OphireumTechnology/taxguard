# TaxGuard Master Recovery 34.0: final engineering report

**Decision: NO-GO for production.** Nothing here was merged, deployed or migrated, and Git history was not rewritten. The hosted database was not touched. All evidence comes from a local machine using synthetic data.

## Source

| | |
| --- | --- |
| Branch | `claude/mr33-integration` (it now contains `claude/mr34-workforce-integration`) |
| Latest code commit | `b1cd098b`; this report is the documentation commit on top of it |
| Base | `main` at `2a63192b` |
| Draft pull request | https://github.com/OphireumTechnology/taxguard/pull/125 (draft, not merged) |
| Hosted Actions at `83eab9e7` | 6 passed, 0 failed, 1 skipped |
| Hosted Actions on the MR34 push | Running when this was written; read them on PR 125 |

## Phase results

| Phase | Result | Document |
| --- | --- | --- |
| 1. Secure push | History scan of every added line (12 rules) and a full scan of every unpublished file: 0 findings. Pushed without force; draft PR opened | `docs/release/mr33/security-database-ci-findings.md` |
| 2. Hosted CI | Green at `83eab9e7`. MR34 result in the Source table above | this report |
| 3. AI workforce A16–A26 | `review/workforce-a26-20261214` (119 commits) merged with both sides' protections kept. All 61 agents (A00–A60) keep their contracts; 17 cross-agent contract tests; regulated decisions still need human review | `ai-workforce-matrix.md` |
| 4. Shared rate limits | PostgreSQL counter with HMAC-keyed buckets and atomic increment. The proposal migration and rollback have **not been applied**. 60 concurrent requests over 30 connections allowed exactly 25 | `shared-rate-limits-proposal.md` |
| 5. Database reconciliation | Recommendation: make the Supabase migration set authoritative. 29 table names overlap but no table has the same columns in both | `database-reconciliation.md` |
| 6. Security acceptance | 12 controls mapped to tests; all pass locally | `security-acceptance-matrix.md` |
| 7. Pull request reconciliation | 55 open PRs classified (56 open, including PR 125 itself): 7 integrated, 21 superseded, 3 selective, 9 conflicting, 9 obsolete, 6 independent review. None closed | `pull-request-reconciliation.md` |
| 8. External integrations | New fail-closed signature and e-file contracts with sandbox providers. **No provider is commissioned or verified** | `external-integration-readiness.md` |

## Local test results

Unit and database suites ran at `55e9db4f`. Since then `b1cd098b` changed only one React panel and two E2E locators; TypeScript is clean, and the E2E runs below include those changes from run 3 on.

| Check | Result |
| --- | --- |
| Unit tests | 4,361 passed, 1 skipped (213 files). The skip is the Edge-driven workforce browser test, run separately: 1 of 1 passed |
| Database suite (embedded PostgreSQL 17, all migrations composed) | 433 of 433 passed (75 files) |
| Browser E2E, provider profile | 68 of 68 passed |
| Browser E2E, default profile | Run 1: suite 07 failed (merge locator ambiguity, fixed). Run 2: suite 05 failed 4 of 4 (checklist race, fixed in `b1cd098b`). Runs 3 and 4: 156 and 155 of 157 passed; one suite each (15, then 13) timed out on the staff login page during set-up, passed in the other runs, no server errors, and suite 13 passes alone. Classed as intermittent under memory pressure (3 GB free of 16 GB), **but no single default run was fully green** |
| Build, TypeScript, production boundary smoke (97 checks), traceability (230 requirements, 61 agents, 18 stages), integration guard (153 paths), whitespace | pass |

## New defects this round

| ID | Severity | Defect | State |
| --- | --- | --- | --- |
| D33 | Medium | Rate limits were counted per process, so several servers multiplied every limit | Repaired in code; shared store waits for migration approval |
| D34 | Medium | Nothing tied a signature to the approval it was for. A transmission had no maker-checker, and a provider callback had no authentication contract | Contract and tests added; providers not commissioned. Production stays `PROVIDER_BLOCKED` |
| D35 | Low | Resuming a case that was not on hold answered `INVALID_CASE_STATE` on one branch and `CASE_NOT_ON_HOLD` on the other | Unified on `CASE_NOT_ON_HOLD` in the merge |
| D36 | Medium | After a checklist was saved, a slow first load could replace the list with one that lacked it (E2E 05) | Repaired (`b1cd098b`) |

## Deployment checklist (none of it done)

1. Owner decision D13: Supabase as the authoritative schema.
2. Staging project with its own database, secrets and MFA identity.
3. Read-only fingerprint of the hosted database against the production version map.
4. Approve and apply the migration batches to staging, including `20261221090000_taxguard_shared_rate_limits.sql`; rehearse rollback and restore.
5. Set `TAXGUARD_RATE_LIMIT_STORE=database` and `TAXGUARD_RATE_LIMIT_KEY_SECRET` in the hosted secret store.
6. Commission providers in their sandboxes and replace the test doubles: signature, e-file, malware scan, OCR, email, payments.
7. Port local-application-only rules (intake, questionnaire, signature/e-file) to Supabase RPCs.
8. CPA confirmation of the 2025 tables.
9. Outside security review and penetration test on staging.
10. Remove the old database files from Git history (D23), only with owner approval.

## Approvals required

Merging PR 125 · staging creation · D13 · hosted database read access · each migration batch · provider contracts · CPA sign-off · history rewrite (D23) · closing any of the 55 other open pull requests · production deployment.
