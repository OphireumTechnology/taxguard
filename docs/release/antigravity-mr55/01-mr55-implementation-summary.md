# MR55 Implementation Summary — Durable R12, Lock Safety, Stage 10 Authority & Positive Edge E2E

- **Repository:** `OphireumTechnology/taxguard`
- **Workspace:** `D:\TaxGuard\Repository\taxguard-antigravity-04`
- **Branch:** `antigravity/mr48-complete-system`
- **Starting commit:** `2e088574b7b5467493732182bd34404a8f676147` (CI `51991206343` — 1 failure: `TRACEABILITY_INVENTORY_DRIFT` from MR54 docs written after traceability build; fixed in MR55 by rebuilding traceability last)
- **Release Posture:** Development Review: GO (draft/review branches only) | Staging: NO-GO | Production: NO-GO | Live IRS Filing: NO-GO

## Functional Modules Completed in MR55

1. **Durable R12 Backend Slice (`AG-D025`, review-only pending D13):**
   - Proposal migration [20261227090000_taxguard_reviewed_facts_lineage.sql](../../proposed-migrations/20261227090000_taxguard_reviewed_facts_lineage.sql) + rollback script [20261227090000_taxguard_reviewed_facts_lineage.rollback.sql](../../proposed-migrations/rollback/20261227090000_taxguard_reviewed_facts_lineage.rollback.sql).
   - Creates RLS-locked, `service_role`-revoked `public.taxguard_reviewed_fact_lineage` and `SECURITY DEFINER` RPCs `taxguard_doc_record_fact` & `taxguard_doc_list_facts` with pinned `search_path = pg_catalog, public, pg_temp`, exact `(document_id, version)` FK, checksum provenance, duplicate prevention, and `DISPUTED -> SUPERSEDED` lifecycle.
   - Wired into `DocumentVaultStore.recordFact()` / `listFacts()` and `src/server/routes/vault.routes.ts` (`POST /api/vault/clients/:clientId/extractions/:fieldId/record` and `GET /api/vault/clients/:clientId/facts`), denying `client`, `prospective_client`, and `practice_manager` with `403 FACT_PROMOTION_FORBIDDEN`.
   - Updated `docs/development/migration-execution-order.json`, `staging-migration-manifest.json`, and review bundle (`146` entries, `0` missing RLS, `0` unpinned `search_path`, `43` replay-safe proposals).
2. **Exact Document-Version Lineage (`src/server/db/schema.ts`, `postgresWorkflow.repository.ts`, `vaultAndOperationsRoutes.ts`):**
   - Added idempotent additive columns on `taxguard_reviewed_facts`: `source_document_version`, `source_document_sha256`, `source_extraction_id`, `supersedes_record_id`, `invalidation_reason`, `invalidated_at`, `invalidated_by`, and `'SUPERSEDED'` status value.
   - `insertCertifiedFact`, `recordFactFromExtraction`, and `approveTaxReturn` validate exact `source_document_version` (no latest-version fallback when version is recorded).
   - Added `GET /vault/clients/:clientId/facts` and `supersedesRecordId` correction/supersession support on `vaultAndOperationsRoutes.ts`.
3. **Canonical AB-BA Deadlock-Free Lock Ordering:**
   - Upload replacement (`POST /vault/clients/:clientId/upload`) and document review rejection/replacement (`POST /vault/clients/:clientId/documents/:documentId/review`) both lock `taxguard_workflow_cases -> taxguard_documents -> taxguard_reviewed_facts -> taxguard_tax_calculations`.
   - Upload replacement allocates `nextVersion` **inside** the transaction after locking existing `taxguard_documents` rows.
   - `approveTaxReturn` reports `DISPUTED_FACTS_EXIST` before `CURRENT_REVIEW_REQUIRED` for actionable refusal messaging.
4. **Authoritative Stage 10 Approval Eligibility Evaluator (`src/server/taxguard/approvalEligibility.ts`):**
   - Single evaluator validating exact accepted source versions, zero `DISPUTED` facts, zero `DOCUMENT_CHANGED_AFTER_APPROVAL` events for the tax year, independent reviewer sign-off, calculation status, no newer certified facts, and cryptographic `hash_seal`.
   - Wired into `postgresStageEvidence.ts` (Stage 10–12 gates) and `signatureAndFiling.ts` (`currentApproval` for signature request, callback, and filing transmission reservation).
5. **Default-Denied Frontend Capability (`StaffDocumentReviewPanel.tsx`):**
   - Changed prop default from `canRecordFact = true` to **`canRecordFact = false`** (fail closed if capability is unknown); explicitly passed `canRecordFact` on `AccountantDashboard.tsx` and `ReviewerDashboard.tsx` and `canRecordFact={false}` on `PracticeManagerDashboard.tsx`.
6. **Real Multi-Connection PostgreSQL & Positive-Path Edge E2E Verification:**
   - Expanded `src/tests-db/r12Stage10Concurrency.db.test.ts` to 5 deterministic scenarios (`5/5` PASS): `AG-D020`, 8-way race with exact lineage assertion, **Branch A** (approval commits first, immutable history preserved, evaluator returns `DOCUMENT_CHANGED_AFTER_APPROVAL`), **Branch B** (rejection commits first, `409 DISPUTED_FACTS_EXIST`, calc `PROVISIONAL`), and concurrent replacement uploads (`[2, 3]`) + `SUPERSEDED` fact correction + `GET /facts`.
   - Added `src/tests/approvalEligibility.test.ts` (`5/5` PASS).
   - Preserved negative-path `src/tests-e2e/28-r12-facts-stage10.e2e.test.ts` (`2/2` PASS) and added real positive-path durable `src/tests-e2e/29-r12-positive-durable.e2e.test.ts` (`1/1` PASS in Microsoft Edge).

## Upstream Branch Check (Read-Only — Untouched)
- `origin/claude/mr48-integration` (PR #131): `401e9cd41214dcc63633abe0991bc5e4ef2c3709`
- `origin/antigravity/master-development-4.1` (PR #132): `6b869a64a3ee58cce5c1ba1ec30cc20046228dc8`
- `origin/claude/mr49-diagnostics` (PR #133): `f596d1362cd58ac49cd86aac480672d9c2b7c2a0` (added MR49 reports over `fa8223a7`; uses proposals `20261226160000` & `20261226170000` — zero collision with our `20261227090000`).
- `origin/review/a09-verified-collection-20261226`: `946785b4fdff96db3e754108c2620d022942679e` (actively modifying `src/server/ai/workforce/sqlWorkforceStore.ts` — left untouched to avoid merge conflicts for `R33`).

## MR56 Checkpoint — Durable Invalidation Trigger, Fact History UI & Full Edge Supersession E2E

- **Proposal `20261227090000` updated (unapplied review-only):** Added `public.taxguard_doc_invalidate_fact_lineage()` + trigger `trg_taxguard_doc_invalidate_fact_lineage` (`AFTER UPDATE OF status, quarantine_status ON public.taxguard_documents`) and matching rollback `DROP TRIGGER`/`DROP FUNCTION` so any document version leaving `VERIFIED+CLEAN` atomically marks its exact-version `RECORDED` facts `DISPUTED` with `invalidation_reason`, `invalidated_at`, `invalidated_by`, and an audit log entry.
- **Frontend & service wiring:** Added `VaultFact`, `vaultService.listFacts()`, optional `supersedesRecordId` on `recordFactFromExtraction()`, live **Certified & Disputed Facts** panel, and **Supersede disputed fact** `<select>` in `StaffDocumentReviewPanel.tsx` (gated by `canRecordFact`).
- **Verification:** `MANIFEST=0`, `BUNDLE=0`, `RC=0` (`146` entries, `43` replay-safe, `0` missing RLS, `0` unpinned `search_path`), `UNIT=0` (`69/69`), `TYPECHECK=0`, `BUILD=0` (Vite 8.25s + esbuild 82ms), and real Microsoft Edge E2E `E2E_MR56=0` (`4/4` — `28` negative `2/2` + `29` full `v1 -> replace v2 -> DB trigger DISPUTED -> UI supersession -> v1 SUPERSEDED / v2 RECORDED` `2/2`).
- **Remaining external/owner blockers unchanged:** `R1`, `R2`/`D13`, `AG-D014`, `R7`/`R30` + `qualDivTax`, `R32`/`R33` (deferred while `origin/review/a09-verified-collection-20261226` edits `sqlWorkforceStore.ts`), `R3–R6`, `R10`, `R11`, `R17`, `R18`, `R25` legal sign-off, `R29`, `R31`, `A39` reserved `503`, and Drive C: scratch repo deletion approval.
- **Release Posture:** Development Review: GO (draft/review branches only) | Staging: NO-GO | Production: NO-GO | Live IRS Filing: NO-GO.

## MR57 Checkpoint — CI Recovery (`AG-D026`–`AG-D031`) & Post-Approval Recovery Proof

- **CI `51993702833` (`5975921e`) root causes repaired (7/9 passed → 2 failed jobs reproduced & fixed locally):**
  1. **`AG-D026` (`composition.db.test.ts` + `migrationReadinessAudit.test.ts`):** Added explicit `REVOKE ALL ON FUNCTION public.taxguard_doc_invalidate_fact_lineage() FROM PUBLIC, anon, authenticated, service_role;` in `20261227090000_taxguard_reviewed_facts_lineage.sql`.
  2. **`AG-D027` (`functionAccessInventory.db.test.ts`):** Enforced real engagement-year authorization via `public.taxguard_staff_scope(p_tenant, p_client, p_actor, v_role, engagement_id, tax_year)` inside both `taxguard_doc_record_fact` and `taxguard_doc_list_facts` (zero whitelisting!). Also added checksum length validation, locked extraction-to-document identity recheck, and `SUPERSEDED_FACT_SCOPE_MISMATCH` guard enforcing matching `engagement_id` and `category` on supersession.
  3. **`AG-D028` (`rollbackDataSafety.db.test.ts`):** Added non-destructive `ROLLBACK_REFUSED_DATA_PRESENT` guard to `20261227090000_taxguard_reviewed_facts_lineage.rollback.sql`.
  4. **`AG-D029` (`migrationInstructions.test.ts`):** Updated `docs/production/MIGRATION-INSTRUCTIONS.md` counts to `146` forwards / `133` rollbacks (`back/146_`, `back/145_`).
  5. **`AG-D030` (`migrationReadinessAudit.test.ts`):** Regenerated `docs/development/migration-execution-manifest.json` + `.md` via `scripts/migrations/build-migration-manifest.mjs`.
  6. **`AG-D031` (`productionVersionMap.test.ts`):** Regenerated `docs/development/production-migration-version-map.json` via `scripts/staging/production-version-map.mjs --write` **after** `migration-manifest.mjs --write` (`146` entries, `44` remapped, strictly increasing).
- **Post-approval recovery test:** Added scenario 6 to `src/tests-db/r12Stage10Concurrency.db.test.ts` proving `Approval 1 → evidence change → ineligible (DOCUMENT_CHANGED_AFTER_APPROVAL) → replacement v2 → fact supersession → new calc → renewed review → Approval 2 ELIGIBLE` while both `appr1` and `appr2` remain preserved in DB.
- **Exact-suite verification:** `composition` `6/6`, `functionAccessInventory` `1/1`, `rollbackDataSafety` `2/2`, `migrationInstructions` `3/3`, `migrationReadinessAudit` `20/20`, `productionVersionMap` `5/5`, `r12Stage10Concurrency` `6/6`, Edge E2E `28` + `29` `4/4`, `RC=0` (`146` entries, `0` missing RLS, `0` unpinned `search_path`).
- **Release Posture:** Development Review: GO (draft/review branches only) | Staging: NO-GO | Production: NO-GO | Live IRS Filing: NO-GO.
