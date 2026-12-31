# 6. Production function completion (MR36)

Server code calls 278 database functions that a tracked migration defines. **260 ran on real PostgreSQL** in the database and browser suites. The other 18 run in the in-memory suite. "Ran" is PostgreSQL's own counter: it does not prove that every branch was checked.

Repeat: `TAXGUARD_RPC_COVERAGE_DIR=<dir> npm run test:db`, then `node scripts/release/rpc-coverage.mjs <dir>`.

**Production exposure.** Almost none of this is open in production. 17 route groups wait behind the cut-over gate, and the list of approved proposals is empty. The gate was not changed.

## Added in MR36

`uncoveredProductionRpcs.db.test.ts` (15 tests) covers fourteen functions that no suite had run on a real database:

- staff invitation, acceptance, revocation, list and activation with a proven session;
- client profile, type and status; case hold; collection waiver claim; ledger account status;
- legacy staff assignment, own security history and outbox metrics.

Each is tested for success and for refusal of a wrong role or tenant. Where they apply, stale versions, repeats, concurrent requests and audit entries are tested too. No defect was found in these functions.

## By area

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 03.01 | Client onboarding | COMPLETE AND VERIFIED | `onb_*`, `register_client_with_onboarding` |
| 03.02 | Client profile management | COMPLETE AND VERIFIED | `update_client_profile` (first real-database test in MR36) |
| 03.03 | Questionnaire revisions | COMPLETE AND VERIFIED | `collection_save`, `collection_get`, `collection_claim` |
| 03.04 | Document request workflows | COMPLETE AND VERIFIED | `docreq_*` |
| 03.05 | Secure document classification | PARTIALLY IMPLEMENTED | Staff review works; automatic classification needs the OCR provider |
| 03.06 | Source evidence binding | COMPLETE AND VERIFIED | `tax_evidence_trace`, `tax_conclusion_trace`, `tax_run_lineage` |
| 03.07 | Certified financial facts | PARTIALLY IMPLEMENTED | Verified extractions and return stage facts exist; no adapter turns every reviewed extraction into a fact |
| 03.08 | Staff assignments | COMPLETE AND VERIFIED | `practice_assign`, `practice_unassign`, `case_restaff` |
| 03.09 | Case workflow transitions | COMPLETE AND VERIFIED | `case_advance`, `case_return`, `case_set_hold` (hold first tested in MR36) |
| 03.10 | Independent reviews | COMPLETE AND VERIFIED | `tax_return_qc_*`, `tax_run_review`, `tax_conclusion_review` |
| 03.11 | Ledger posting | COMPLETE AND VERIFIED | `ledger_post_entry_once`, `ledger_reverse_entry_once` |
| 03.12 | Reconciliations | COMPLETE AND VERIFIED | `ledger_start_reconciliation`, `ledger_finalize_reconciliation` |
| 03.13 | Financial statements | COMPLETE AND VERIFIED | `ledger_trial_balance_exact`, `ledger_general_ledger_exact`, `phase15Reporting.db` |
| 03.14 | Tax calculations | BLOCKED BY PROFESSIONAL APPROVAL | Mechanism verified; the 2025 figures need a CPA |
| 03.15 | Approved-return sealing | COMPLETE AND VERIFIED | `tax_return_final_authorize`; immutable afterwards |
| 03.16 | Signature packages | COMPLETE AND VERIFIED | `tax_return_signature_release` / `_withdraw`; nothing is signed |
| 03.17 | Filing reservations | BLOCKED BY ARCHITECTURAL APPROVAL | Only in the local application; no canonical function |
| 03.18 | Provider callbacks | BLOCKED BY ARCHITECTURAL APPROVAL | Same |
| 03.19 | Filing acknowledgments | BLOCKED BY ARCHITECTURAL APPROVAL | Same |
| 03.20 | Notice handling | BLOCKED BY ARCHITECTURAL APPROVAL | No canonical table or function |
| 03.21 | Compliance monitoring | PARTIALLY IMPLEMENTED | Deadlines and escalations exist (`practice_deadline_escalations`); no stage 15 item function |
| 03.22 | Document retention | BLOCKED BY PROFESSIONAL APPROVAL | Needs a retention and legal hold policy |
| 03.23 | Renewal and annual rollover | BLOCKED BY ARCHITECTURAL APPROVAL | Canonical tables exist, no functions; carry-over snapshot missing (D13) |
| 03.24 | Every called production function runs in a test | COMPLETE AND VERIFIED | 260 of 278 on real PostgreSQL, the other 18 in the in-memory suite |
| 03.25 | Concurrency, replay and isolation tests for every function | PARTIALLY IMPLEMENTED | Present for the risky writes, not for each of the 278 |
| 03.26 | Production routing boundary preserved | COMPLETE AND VERIFIED | Boundary smoke passes; no local router mounted |

## Functions by calling module

| Module | Functions | Ran on PostgreSQL |
| --- | --- | --- |
| `accountReconciliation.ts` | 1 | 1 |
| `atomicClientIdentity.ts` | 1 | 1 |
| `clientProfileUpdate.ts` | 1 | 1 |
| `db/schema.ts` | 2 | 1 |
| `mfaRecoveryCompletion.ts` | 10 | 6 |
| `mfaRecoveryRequests.ts` | 2 | 2 |
| `routeCutover.ts` | 33 | 33 |
| `routes/client-portal.routes.ts` | 2 | 2 |
| `routes/jobs-durable.routes.ts` | 3 | 3 |
| `routes/practice-operations.routes.ts` | 1 | 1 |
| `routes/reassignment.routes.ts` | 3 | 3 |
| `schemaReadiness.ts` | 1 | 1 |
| `security/sharedRateLimit.ts` | 1 | 1 |
| `securityEventRecorder.ts` | 4 | 4 |
| `staffAccessDirectory.ts` | 2 | 2 |
| `staffActivation.ts` | 1 | 1 |
| `staffInvitationAcceptance.ts` | 1 | 1 |
| `staffInvitationManagement.ts` | 2 | 2 |
| `staffMembershipLifecycle.ts` | 1 | 1 |
| `staffOnboardingStatus.ts` | 1 | 0 |
| `staffRecoveryDirectory.ts` | 1 | 1 |
| `staffSessionManagement.ts` | 5 | 5 |
| `taxguard/appointments/appointmentStore.ts` | 8 | 7 |
| `taxguard/audit/auditCenterStore.ts` | 3 | 3 |
| `taxguard/audit/securityEventSink.ts` | 1 | 1 |
| `taxguard/billing/billingStore.ts` | 12 | 12 |
| `taxguard/bookkeeping/accountingSyncStore.ts` | 9 | 5 |
| `taxguard/bookkeeping/bookToTaxStore.ts` | 9 | 9 |
| `taxguard/bookkeeping/sqlLedgerStore.ts` | 18 | 17 |
| `taxguard/collectionStore.ts` | 4 | 4 |
| `taxguard/communications/communicationStore.ts` | 6 | 6 |
| `taxguard/consultations/consultationStore.ts` | 2 | 2 |
| `taxguard/contact/contactStore.ts` | 3 | 0 |
| `taxguard/documents/documentRequestStore.ts` | 14 | 14 |
| `taxguard/documents/documentVaultStore.ts` | 11 | 11 |
| `taxguard/documents/malwareScanning.ts` | 1 | 0 |
| `taxguard/legal/legalMatterStore.ts` | 4 | 2 |
| `taxguard/onboarding/onboardingStore.ts` | 5 | 5 |
| `taxguard/operations/durableJobWorker.ts` | 3 | 3 |
| `taxguard/practice/caseStore.ts` | 7 | 7 |
| `taxguard/practice/practiceStore.ts` | 20 | 20 |
| `taxguard/taxEngine/taxEngineStore.ts` | 59 | 59 |

## Ran only in the in-memory suite

`taxguard_accounting_sync_cancel`, `taxguard_accounting_sync_finish_write`, `taxguard_accounting_sync_read_state`, `taxguard_accounting_sync_reconcile`, `taxguard_apt_update`, `taxguard_cancel_mfa_recovery`, `taxguard_contact_list`, `taxguard_contact_purge_expired`, `taxguard_contact_submit`, `taxguard_doc_scan_backlog`, `taxguard_ledger_reopen_period`, `taxguard_legal_link_document`, `taxguard_legal_update`, `taxguard_mfa_recovery_history`, `taxguard_mfa_recovery_step`, `taxguard_retry_mfa_reset_job`, `taxguard_revoke_session`, `taxguard_staff_onboarding_status`
