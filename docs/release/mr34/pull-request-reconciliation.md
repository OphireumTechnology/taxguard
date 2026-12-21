# Open pull request reconciliation (MR34 Phase 7)

Checked on 2026-12-21 against `claude/mr33-integration` with the AI workforce branch merged (`claude/mr34-workforce-integration`). 56 pull requests were open: 55 classified below, and #125, this integration. **None was closed, commented on or changed; closing needs the owner.**

Method, per pull request: commits not yet in the integration result (`git rev-list`), commits with no equivalent patch (`git cherry`), a trial merge (`git merge-tree`), and whether each file the pull request adds already exists, possibly under a new name.

## Summary

| Class | Pull requests |
| --- | --- |
| Already integrated | 95, 107, 108, 115, 118, 123, 124 |
| Superseded (integrated in reworked form) | 24–34, 64, 92, 96, 103, 109, 110, 111, 113, 114, 117 |
| Requires selective integration | 23, 67, 121 |
| Requires independent review | 53, 73, 74, 81, 83, 101 |
| Conflicting with a later decision | 47, 49, 50, 54, 57, 58, 63, 72, 7 |
| Obsolete | 6, 51, 52, 62, 70, 71, 99, 100, 106 |

#125 is this integration.

## Evidence

### Already integrated
Every commit is in the integration result (0 commits ahead): 95, 107, 108, 115, 118 (A10 requeue verification), 123 (TaxGuard 32.0), 124 (Stage 04 malformed blocking evidence).

### Superseded
| PR | Evidence |
| --- | --- |
| 24–34 (Phase 15 financial reporting, precision, idempotency, retries) | The work is in under renumbered proposals `20261018110000_taxguard_financial_reporting.sql` and `20261018120000_taxguard_report_cent_transport.sql`, with database tests `phase15Reporting.db.test.ts`, `phase15Precision.db.test.ts`, `ledgerWriteRetries`, `billingWriteRetries`, `refundIdempotency`, `adjustmentIdempotency`, `invoiceIdempotency`, `catalogConcurrency`. Of the 35 files #34 adds, 29 exist unchanged; the rest are the renamed proposals and unit tests replaced by database tests. |
| 64 | All 23 files it adds exist. |
| 92 | Recovery 1.0 source restore from early December; later recoveries replaced it. |
| 96 | Its proposal is in as `20261203000100_taxguard_registration_onboarding.sql`; its browser test as `16-client-registration-recovery.e2e.test.ts`. |
| 103 | All 17 files it adds exist. |
| 109 | Both files it adds exist; the durable live-workflow reads are mounted. |
| 110 | All 8 files it adds exist (protected services restored). |
| 111, 114 | Forward-only stage moves and transactional, tenant-scoped resume audit are now in the workflow repository, with row-version checks from the workforce merge. |
| 113 | `main` restored the same eight services on December 12 (`21b1f46b`); seven are identical in size. `src/supabase/auth.ts` is 132 lines shorter here only because registration validation moved, unchanged, to `src/supabase/registrationValidation.ts` (`73a4a10c`), so the phone library loads on demand. |
| 117 | All 6 documents it adds exist; 2 later edits to engineering status are not, and they describe the December 12 state. |

### Requires selective integration
| PR | What is worth taking |
| --- | --- |
| 23 | `src/tests/ciWorkflowPathFilters.test.ts` checks the CI path filters; it needs rewriting for the current workflow. |
| 67 | `scripts/verify-production.mjs`, a one-command production check; it merges cleanly but should be reviewed against `release:readiness`. |
| 121 | Documentation of CI status; rewrite it from the new #125 CI results rather than merge it. |

### Requires independent review
| PR | Why |
| --- | --- |
| 53 | Adds client services (`staffAccessClient`, `sessionApi`, `aiGovernanceClient`, `authValidation`) under names not used now; check whether their checks exist elsewhere before closing. |
| 73, 74 | Ophireum intellectual property inventory and provenance records; an owner and counsel decision, not engineering. |
| 81 | Administrator recovery status wording and provider failure handling; compare with the current `adminRecoveryLimiter.ts`. |
| 83 | Adds a new file under `supabase/migrations`. The integration guard forbids changing applied migrations, so this needs an owner migration decision. |
| 101 | Fail closed on unavailable registration probes; confirm against `schemaReadinessProbe` before closing. |

### Conflicting with a later decision
| PR | Later decision |
| --- | --- |
| 7, 47, 49, 50, 63, 72 | Automatic or Pages-based deployment rules. Releases now use the manual exact-commit workflow with an integration guard. |
| 54, 57, 58 | Home page and logo changes from before the TaxGuard AI rename; they conflict with the current branding checks. The owner decides on design. |

### Obsolete
| PR | Why |
| --- | --- |
| 6 | Linux Rollup lock fix; the current lock file and CI install pass. |
| 51, 52 | Type fixes; the typecheck passes without them. |
| 62 | Fail-closed `server.ts`; the reviewed production boundary `productionApp.ts` and its routing smoke (91 checks) replace it. |
| 70, 71 | Workforce CI and SQL harness repairs; the workforce tests now pass in both suites. |
| 99, 100 | Formatting and traceability of older recovery documents; traceability now verifies. |
| 106 | Separate browser acceptance workflow; replaced by the `browser` job in the main CI. |
