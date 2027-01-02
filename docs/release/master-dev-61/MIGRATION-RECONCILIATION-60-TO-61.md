# TaxGuard Master Development 61.0 — Claude & Antigravity Migration Reconciliation

- **Integration branch:** `antigravity/master-development-61.0` (branched cleanly from `origin/claude/master-development-60.0` at `3f715bd7229cec1a405a38994fb5ec6792507596`)
- **Preserved prior Antigravity branch:** `antigravity/master-development-60.0` at `bbb6bf825dd52b26bd200e410525e7a2f206d4c2` (unchanged)
- **Preserved local diff backup:** `D:\TaxGuard\Backups\mr60-b4-traceability-md.patch` and named stash `mr60-b4-traceability-md-before-mr61`

## 1. Confirmed Migration Identifier Collisions Resolved

| Identifier | Claude MR60 (`3f715bd7`) | Antigravity MR60 (`bbb6bf82`) | MD61 Decision | Rationale |
| --- | --- | --- | --- | --- |
| `20270101090000` | `taxguard_profile_changes.sql` | `taxguard_profile_amendments.sql` | **Adopt Claude** | Refuses full TINs (last-4 only), requires verified clean identity document for name/rep/TIN, re-runs duplicate checks, keeps history without mutating existing cases/consents/signatures. |
| `20270101100000` | `taxguard_ledger_evidence.sql` | `taxguard_case_exceptions_resolutions.sql` | **Adopt Claude** | Links verified clean documents to ledger entries with stale-document detection. Antigravity's separate resolution-case workflow moved cleanly to `20270101130000`. |
| `20270101110000` | *(none)* | `taxguard_retention_legal_holds.sql` | **Deferred / Not re-added** | Per Claude review (`ab1bba91`): no deletion path exists yet to be blocked by a legal hold, and archive verification must not trust caller-supplied checksums. |
| `20270101120000` | `taxguard_case_exceptions.sql` | *(none)* | **Keep Claude** | Open points actively block return approval, final authorization, and signature package release in SQL (`answered_by <> closed_by`), with append-only event log. |
| `20270101130000` | *(new)* | *(extracted from `100000`)* | **Add in MD61** | Stage 14 resolution cases (`IRS_NOTICE`, `AUDIT_INQUIRY`, `AMENDED_POSITION`, `PENALTY_ABATEMENT`, `DOCUMENT_DISCREPANCY`, `OTHER`), maker-checker `resolved_by <> created_by`, immutable. |
| `20270101140000` | *(new)* | *(new)* | **Add in MD61** | Stage 15 case monitoring items (`taxguard_case_monitoring_items`), case-scoped via `taxguard_case_actor`, optimistic versioning, immutable delete/truncate guard. |
| `20270101150000` | *(new)* | *(new)* | **Add in MD61** | Operations client/staff requests (`taxguard_operations_requests`), separate from document-vault upload requests (`20261012310000`), client-only respond, version-locked forward transitions. |

## 2. PR #142 Verification (`review/mr60-batch4-ci-closure-20270101`, `26fa48bc`)

- **`26fa48bc` (A19 browser readiness fix):** Applied verbatim (`a1c493a9`) in `src/tests/workforceBrowser.test.ts` — awaits `panel.waitFor()` and `rows.nth(1).waitFor()` while strictly preserving `expect(await rows.count()).toBe(2)`. Verified **1/1 PASS** in local Microsoft Edge.
- **`ca61d327` (`taxguard_case_exception_list` coverage test):** Superseded on `3f715bd7` by Claude's `20270101120000_taxguard_case_exceptions.sql` and `src/tests-db/caseExceptions.db.test.ts` (already CI green on `3f715bd7`). All 11 new MD61 RPCs in `20270101130000`–`20270101150000` are invoked positively and negatively in their real disposable PostgreSQL test suites.

## 3. Reconciled Migration Inventory Counts

- **`migration-execution-manifest.json`:** `164` entries (`14` core, `149` proposals, `1` separate audit draft).
- **`staging-migration-manifest.json`:** `163` entries (`14` core + `149` proposals).
- **`production-migration-version-map.json`:** `163` entries (`46` remapped, strictly increasing, `executionAllowed: false`).
- **`staging-migration-review.json`:** `163` entries (`REVIEW_ONLY`, `externalApplication: false`).
- **`build-rollbacks.ts`:** `150` generated rollback steps (`11` historical single-apply files, `0` stale).
- **`docs/production/MIGRATION-INSTRUCTIONS.md`:** synchronized to `163` forward / `150` back / `13` no-back.
