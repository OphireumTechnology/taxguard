# 2. Full development inventory (MR36)

## Requirements denominator

The denominator is the MR36 brief itself: every listed item of phases 01–15 is one requirement, **172 in total**. Items are not weighted, so the count is not a measure of effort or of readiness. "Complete and verified" means verified on a local machine with synthetic data. It is not a hosted or production certification.

| Status | Count |
| --- | --- |
| COMPLETE AND VERIFIED | 99 |
| IMPLEMENTED BUT UNVERIFIED | 7 |
| PARTIALLY IMPLEMENTED | 25 |
| NOT IMPLEMENTED | 6 |
| BLOCKED BY ARCHITECTURAL APPROVAL | 10 |
| BLOCKED BY PROVIDER | 12 |
| BLOCKED BY PROFESSIONAL APPROVAL | 4 |
| BLOCKED BY OWNER AUTHORIZATION | 9 |
| **Total** | **172** |

The product's own register, `docs/taxguard-master-traceability.json`, is a second and stricter denominator. Of its 230 requirements, 60 are implemented and validated, 70 implemented but insufficiently tested, 24 missing or incomplete, 68 need human policy or regulatory approval and 8 need external infrastructure. MR36 refreshed its evidence hashes and did not raise any status.

## Inventory

| Item | Count | Source |
| --- | --- | --- |
| Canonical routes audited | 30, in 7 sessions and 2 widths = 420 visits | `evidence/portal-route-audit.json` |
| Interactive controls | 2,101 in 226 files, 0 without effect | `evidence/control-inventory.json` |
| Production database functions called by server code | 278 | `evidence/rpc-coverage.json` |
| Canonical tables / functions / triggers | 196 / 542 / 145 | report 5 |
| Migration manifest entries | 130, of which 43 replay-safe | `relcand.log` |
| Environment settings | 137 | report 12 |
| AI agents | 61 (A39 reserved) | report 10 |

The control inventory is static: it shows that a control is wired, not that the result is right.

## Every requirement

### Phase 01

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 01.01 | Remote head, branch and working tree verified | COMPLETE AND VERIFIED | Remote `1d172997` before work; tree clean |
| 01.02 | MR33–MR35 reports inspected and reconciled with Actions results | COMPLETE AND VERIFIED | Reports 3, 14, 15 |
| 01.03 | Inventory of routes, components, server modules, functions, migrations, adapters and tests | COMPLETE AND VERIFIED | Report 2; `evidence/control-inventory.json`, `rpc-coverage.json`, `portal-route-audit.json` |
| 01.04 | Gaps classified and prioritized | COMPLETE AND VERIFIED | Report 3 |

### Phase 02

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 02.01 | Tables, columns, types, nullability, keys, unique and check constraints, indexes compared | COMPLETE AND VERIFIED | `schemaReconciliation.db.test.ts`; report 5 |
| 02.02 | Functions, signatures and triggers compared | COMPLETE AND VERIFIED | Same |
| 02.03 | RLS policies, grants and role memberships reconciled | COMPLETE AND VERIFIED | Local schema has none; canonical counts in report 5 |
| 02.04 | Storage policies reconciled | BLOCKED BY OWNER AUTHORIZATION | Bucket policy exists only on the hosted project; no read access |
| 02.05 | Audit relationships, tenant and tax-year isolation | COMPLETE AND VERIFIED | Database suite, incl. `engagementScopedAccess`, `ledgerYearScope`, `composition` |
| 02.06 | All 23 local-only tables mapped to canonical entities | COMPLETE AND VERIFIED | 19 equivalent, 3 partial, 1 without a counterpart; `evidence/d13-local-table-mapping.json` |
| 02.07 | Supabase accepted as the authoritative schema (D13) | BLOCKED BY OWNER AUTHORIZATION | Owner decision; report 4 |
| 02.08 | Rollback scripts for the existing proposals | PARTIALLY IMPLEMENTED | Few proposals have a script (report 3, gap 8) |
| 02.09 | Migration proposals and rollbacks for the partial and missing concepts | BLOCKED BY ARCHITECTURAL APPROVAL | The brief allows these only after D13; design contracts in report 4 |

### Phase 03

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

### Phase 04

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 04.01 | Client portal | PARTIALLY IMPLEMENTED | Works locally; signature, notices and files need providers |
| 04.02 | Accountant portal | PARTIALLY IMPLEMENTED | Works locally; its production routes wait for approval |
| 04.03 | Bookkeeper portal | PARTIALLY IMPLEMENTED | Default profile covers it; not a session in the route audit; no bank feed |
| 04.04 | Reviewer portal | PARTIALLY IMPLEMENTED | Works locally; production routes wait for approval |
| 04.05 | Manager portal | PARTIALLY IMPLEMENTED | Works locally; production routes wait for approval |
| 04.06 | Administrator portal | PARTIALLY IMPLEMENTED | Works locally; staff access API has no production route |
| 04.07 | Super administrator portal | PARTIALLY IMPLEMENTED | Browser-verified; no tenant management, no production API, audit entries in memory |
| 04.08 | AI workforce command center | PARTIALLY IMPLEMENTED | Shows live governance state; no agent is commissioned |
| 04.09 | Inventory of interactive controls | COMPLETE AND VERIFIED | 2,101 controls in 226 files, 0 without effect (static check) |
| 04.10 | Each action traced to service, route, function, authorization, audit and test | PARTIALLY IMPLEMENTED | Component, handler and API call are inventoried; the rest is per module, not per control |
| 04.11 | Privileged actions enforced on the server | COMPLETE AND VERIFIED | Route audit, access-control and database suites |

### Phase 05

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 05.01 | Synthetic account through the authorized provisioning path | COMPLETE AND VERIFIED | `bootstrapSuperAdministrator`; per-run random values |
| 05.02 | Sign-in | COMPLETE AND VERIFIED | Defect D38 fixed |
| 05.03 | MFA | COMPLETE AND VERIFIED | Wrong code refused, form kept |
| 05.04 | Dashboard | COMPLETE AND VERIFIED | Every dashboard opens; role unchanged |
| 05.05 | User management | COMPLETE AND VERIFIED | Page and durable directory |
| 05.06 | Tenant management | NOT IMPLEMENTED | One tenant per deployment; the console says so |
| 05.07 | Security center | COMPLETE AND VERIFIED | Page rendered, accessibility checked |
| 05.08 | Audit center | COMPLETE AND VERIFIED | Same |
| 05.09 | AI control center | COMPLETE AND VERIFIED | Same |
| 05.10 | Platform settings | COMPLETE AND VERIFIED | Same |
| 05.11 | Account recovery | BLOCKED BY PROVIDER | Closed without a commissioned identity provider, and says so |
| 05.12 | Session revocation | COMPLETE AND VERIFIED | Own page (D40 fixed); revocation on real PostgreSQL; provider suites 08, 09, 12 |
| 05.13 | Role changes | NOT IMPLEMENTED | No function changes a member's role; a new invitation is needed |
| 05.14 | Administrative invitations | COMPLETE AND VERIFIED | Proven session, second approver; nobody can be invited as super administrator |
| 05.15 | Cross-tenant restrictions | COMPLETE AND VERIFIED | With a positive control |
| 05.16 | Privilege escalation protection | COMPLETE AND VERIFIED | Browser and database |
| 05.17 | O1: canonical redirect without a loop | COMPLETE AND VERIFIED | Every role, both widths |
| 05.18 | Durable audit of dashboard inspection | BLOCKED BY ARCHITECTURAL APPROVAL | Memory only; needs a schema proposal |

### Phase 06

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 06.01 | 01 Onboard | PARTIALLY IMPLEMENTED | Gate verified; hosted identity and consent policy missing |
| 06.02 | 02 Collect | PARTIALLY IMPLEMENTED | Gate verified; scanner and private storage not commissioned |
| 06.03 | 03 Validate | PARTIALLY IMPLEMENTED | Gate verified; OCR not commissioned |
| 06.04 | 04 Record | PARTIALLY IMPLEMENTED | Gate verified; extraction-to-fact adapter incomplete |
| 06.05 | 05 Reconcile | COMPLETE AND VERIFIED | Second person finalizes |
| 06.06 | 06 Review | COMPLETE AND VERIFIED | Reviewer is never the preparer |
| 06.07 | 07 Report | PARTIALLY IMPLEMENTED | Statements verified; no stored report history |
| 06.08 | 08 Plan | PARTIALLY IMPLEMENTED | Review gate verified; advisory policy not approved |
| 06.09 | 09 Prepare | BLOCKED BY PROFESSIONAL APPROVAL | 2025 Form 1040 only; figures need a CPA |
| 06.10 | 10 Approve | COMPLETE AND VERIFIED | Sealed and immutable |
| 06.11 | 11 Sign | BLOCKED BY PROVIDER | Fails closed |
| 06.12 | 12 File | BLOCKED BY PROVIDER | Fails closed |
| 06.13 | 13 Government feedback | BLOCKED BY PROVIDER | Fails closed; nothing fabricated |
| 06.14 | 14 Resolve | BLOCKED BY ARCHITECTURAL APPROVAL | Rule only; no canonical notice table |
| 06.15 | 15 Monitor | PARTIALLY IMPLEMENTED | Rule verified; unreachable behind stage 12 |
| 06.16 | 16 Archive | BLOCKED BY PROFESSIONAL APPROVAL | Closed; no custody authority or retention policy |
| 06.17 | 17 Renew | BLOCKED BY ARCHITECTURAL APPROVAL | Verified in isolation in the local application |
| 06.18 | 18 Repeat | BLOCKED BY ARCHITECTURAL APPROVAL | Same |

### Phase 07

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 07.01 | Agent specifications | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.02 | Agent handlers | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.03 | Specialist validation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.04 | Evidence requirements | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.05 | Provider contracts | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.06 | Model selection | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.07 | Durable job queues | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.08 | Processing claims | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.09 | Concurrency limits | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.10 | Idempotency | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.11 | Retry classification | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.12 | Cancellation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.13 | Human escalation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.14 | Audit records | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.15 | Versioned policies | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.16 | Token accounting | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.17 | Cost monitoring | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.18 | Model response validation | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.19 | Prompt-injection defenses | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.20 | Sensitive-data minimization | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.21 | Provider availability | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.22 | Global and individual kill switches | COMPLETE AND VERIFIED | Local tests with synthetic data (report 10) |
| 07.23 | A39 stays reserved; agents advisory only | COMPLETE AND VERIFIED | Report 10 |
| 07.24 | Agents commissioned for real work | BLOCKED BY OWNER AUTHORIZATION | 0 of 61; needs provider terms and owner approval |

### Phase 08

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 08.01 | Electronic signatures | BLOCKED BY PROVIDER | Interface, callback check and sandbox double exist |
| 08.02 | Electronic filing | BLOCKED BY PROVIDER | Same; needs EFIN/ETIN and IRS testing |
| 08.03 | OCR | BLOCKED BY PROVIDER | Adapter exists, off |
| 08.04 | Malware scanning | BLOCKED BY PROVIDER | Signed client exists; uploads stay quarantined |
| 08.05 | Document storage | BLOCKED BY PROVIDER | Adapter exists; hosted bucket not checked |
| 08.06 | Email | BLOCKED BY PROVIDER | Sender exists, off |
| 08.07 | SMS | NOT IMPLEMENTED | No adapter; owner to decide whether it is wanted |
| 08.08 | Payments | BLOCKED BY PROVIDER | Sandbox only |
| 08.09 | Bank data | NOT IMPLEMENTED | No adapter; owner to decide |
| 08.10 | AI model providers | BLOCKED BY PROVIDER | Gateways exist, off |
| 08.11 | Alert delivery | NOT IMPLEMENTED | Alerts are logged; nothing sends them to a person |
| 08.12 | Consistent interface: authentication, callback verification, replay, idempotency, redacted logs | PARTIALLY IMPLEMENTED | Complete for signature and filing, partial elsewhere |
| 08.13 | Circuit breaking | NOT IMPLEMENTED | No circuit breaker exists |
| 08.14 | Uncommissioned integrations stay off | COMPLETE AND VERIFIED | Validator and tests |

### Phase 09

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 09.01 | Configuration registry with classification | COMPLETE AND VERIFIED | 137 settings; `environmentRegistry.ts` |
| 09.02 | `.env.example` with placeholders and explanations | COMPLETE AND VERIFIED | Generated; a test fails on drift |
| 09.03 | Staging validation | COMPLETE AND VERIFIED | 30 development-only settings refused |
| 09.04 | Production startup validation | PARTIALLY IMPLEMENTED | Development-only settings are reported, not refused |
| 09.05 | D37 cannot be bypassed by configuration | COMPLETE AND VERIFIED | `localAuthProductionRefusal.test.ts` |

### Phase 10

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 10.01 | Authentication | COMPLETE AND VERIFIED | Local; report 13 |
| 10.02 | MFA | COMPLETE AND VERIFIED | Local; report 13 |
| 10.03 | Session security | COMPLETE AND VERIFIED | Local; report 13 |
| 10.04 | JWT validation | COMPLETE AND VERIFIED | Local; report 13 |
| 10.05 | Tenant isolation | COMPLETE AND VERIFIED | Local; report 13 |
| 10.06 | Role-based authorization | COMPLETE AND VERIFIED | Local; report 13 |
| 10.07 | RLS | COMPLETE AND VERIFIED | Local; report 13 |
| 10.08 | Function grants | COMPLETE AND VERIFIED | Local; report 13 |
| 10.09 | Pinned SECURITY DEFINER search paths | COMPLETE AND VERIFIED | Local; report 13 |
| 10.10 | File upload security | COMPLETE AND VERIFIED | Local; report 13 |
| 10.11 | Private storage | BLOCKED BY OWNER AUTHORIZATION | Hosted bucket policy cannot be read |
| 10.12 | Shared rate limiting | COMPLETE AND VERIFIED | Local; report 13 |
| 10.13 | Callback authentication | COMPLETE AND VERIFIED | Local; report 13 |
| 10.14 | Audit-chain integrity | COMPLETE AND VERIFIED | Local; report 13 |
| 10.15 | Idempotency | COMPLETE AND VERIFIED | Local; report 13 |
| 10.16 | Maker-checker separation | COMPLETE AND VERIFIED | Local; report 13 |
| 10.17 | Approved-return immutability | COMPLETE AND VERIFIED | Local; report 13 |
| 10.18 | Dependency security | COMPLETE AND VERIFIED | Local; report 13 |
| 10.19 | Secret exposure | BLOCKED BY OWNER AUTHORIZATION | Current code clean; **2 Google API keys are public in Git history** and must be revoked |
| 10.20 | Error redaction | COMPLETE AND VERIFIED | Local; report 13 |
| 10.21 | Production environment boundaries | COMPLETE AND VERIFIED | 97 checks |
| 10.22 | 13 unvalidated constraints investigated | BLOCKED BY OWNER AUTHORIZATION | Review tool and test exist; validating needs hosted data |
| 10.23 | D23 options documented | COMPLETE AND VERIFIED | Report 13; no rewrite done |
| 10.24 | GitHub alerts reviewed | COMPLETE AND VERIFIED | 2 secret alerts open; Dependabot off; no code scanning |
| 10.25 | Outside penetration test | BLOCKED BY OWNER AUTHORIZATION | Not commissioned |

### Phase 11

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 11.01 | Portal route audit job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.02 | Workforce browser job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.03 | Super administrator job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.04 | Production function coverage job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.05 | Migration integrity job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.06 | Security boundaries job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.07 | Node 20 deprecation | PARTIALLY IMPLEMENTED | Main CI upgraded; two manual workflows left (report 14) |
| 11.08 | Dependency deprecation warnings investigated | PARTIALLY IMPLEMENTED | `punycode` and `url.parse()` come from tooling; source not traced to one package |
| 11.09 | Redacted diagnostics kept | IMPLEMENTED BUT UNVERIFIED | Upload step added; first hosted run follows |
| 11.10 | Skipped Supabase Preview explained | COMPLETE AND VERIFIED | External integration not configured |
| 11.11 | No automatic merge or deploy | COMPLETE AND VERIFIED | Contract test |

### Phase 12

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 12.01 | Open pull request inventory refreshed | COMPLETE AND VERIFIED | 56 open |
| 12.02 | Classification reassessed | COMPLETE AND VERIFIED | Unchanged; report 15 |
| 12.03 | Closing or merging unrelated pull requests | BLOCKED BY OWNER AUTHORIZATION | Not done |

### Phase 13

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 13.01 | Staging architecture and exact instructions | COMPLETE AND VERIFIED | Reports 16, 17 |
| 13.02 | Staging environment exists and is accepted | BLOCKED BY OWNER AUTHORIZATION | Not created |

### Phase 14

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 14.01 | Every listed suite run on the final code commit | COMPLETE AND VERIFIED | Report 14 |

### Phase 15

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 15.01 | 18 reports with a documented denominator | COMPLETE AND VERIFIED | This set |
