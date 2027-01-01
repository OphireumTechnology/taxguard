# TaxGuard Master Development 60.0 — Batch 4 Report

- **Branch:** `antigravity/master-development-60.0` (base `83f389af29b1b81f7a0437e196047bfd8a9e451e`)
- **Repository:** `OphireumTechnology/taxguard`
- **Local Workspace:** `D:\TaxGuard\Repository\taxguard-antigravity-04`
- **Release Posture:** **Staging: NO-GO | Production: NO-GO | Live IRS Filing: NO-GO | Synchronization: PARTIAL**
- **A39 Status:** Reserved and fail-closed (`403` / `503` unchanged)
- **Owner Approved Proposals (`OWNER_APPROVED_PROPOSALS`):** `[]`

## 1. Two New Real Durable PostgreSQL Vertical Slices Implemented (8 Routes)

Cumulative across Batch 3 + Batch 4: **12 previously unbacked `VOLATILE_REFUSED` routes now have real, tested PostgreSQL schemas, RPCs, routers, cutover gates, and generated rollbacks** (`profile-amendments` `4` + `case-exceptions` `5` + `retention-archive` `3`), reducing the missing-durable-adapter backlog from `73` → `61` routes (`22` → `19` groups, strictly awaiting `D13` owner approval to enter `OWNER_APPROVED_PROPOSALS`).

### Slice A — `case-authority-exceptions` (5 routes + list)
- **Proposal:** `docs/proposed-migrations/20270101100000_taxguard_case_exceptions_resolutions.sql` + official rollback `docs/proposed-migrations/rollback/20270101100000_taxguard_case_exceptions_resolutions.rollback.sql`.
- **Tables:** `public.taxguard_case_exceptions`, `public.taxguard_case_resolutions` (RLS enabled, zero client-role policies, immutable `BEFORE UPDATE/DELETE/TRUNCATE` triggers, FK to `taxguard_cases`).
- **RPCs (6, all case-scoped via `taxguard_case_actor`, `service_role`-only):** `taxguard_case_exception_list`, `taxguard_case_exception_record`, `taxguard_case_exception_resolve`, `taxguard_case_resolution_create`, `taxguard_case_resolution_get`, `taxguard_case_resolution_resolve` (maker-checker `resolved_by <> created_by`).
- **Router & Cutover:** `src/server/routes/case-exceptions-durable.routes.ts`, registered in `src/server/routeCutover.ts` (`key: 'case-exceptions'`, `path: '/api/case-exceptions'`) and `src/server/productionApp.ts`.
- **Real PG Test:** `src/tests-db/caseExceptionsResolutions.db.test.ts` (**1/1 PASS**).

### Slice B — `operations-retention-archive` (3 routes + release)
- **Proposal:** `docs/proposed-migrations/20270101110000_taxguard_retention_legal_holds.sql` + official rollback `docs/proposed-migrations/rollback/20270101110000_taxguard_retention_legal_holds.rollback.sql`.
- **Architecture Reuse:** Reuses existing core `public.taxguard_retention_policies` table (zero duplicate table). Adds `public.taxguard_legal_holds` and `public.taxguard_archive_verifications` (RLS enabled, zero client-role policies, immutable triggers).
- **RPCs (4, `service_role`-only):** `taxguard_retention_policy_list`, `taxguard_legal_hold_place`, `taxguard_legal_hold_release` (maker-checker `released_by <> placed_by`), `taxguard_archive_verify_record` (case-scoped via `taxguard_case_actor`).
- **Inventory:** 3 manager-only RPCs registered in `docs/development/function-access-inventory.json`.
- **Router & Cutover:** `src/server/routes/retention-archive-durable.routes.ts`, registered in `src/server/routeCutover.ts` (`key: 'retention-archive'`, `path: '/api/retention-archive'`) and `src/server/productionApp.ts`.
- **Real PG Test:** `src/tests-db/retentionLegalHolds.db.test.ts` (**1/1 PASS**).

## 2. Reconciled Migration Inventory & Dependency Plan

- **`migration-execution-manifest.json`:** **`161`** total (`14` core, **`146`** proposals, `1` separate audit draft).
- **`staging-migration-manifest.json`:** **`160`** (`14` core + `146` proposals).
- **`production-migration-version-map.json`:** **`160`** (`46` remapped, strictly increasing, `executionAllowed: false`).
- **`staging-migration-review.json`:** **`160`** (`REVIEW_ONLY`, `externalApplication: false`).
- **`build-rollbacks.ts`:** **`146/146`** proposals have explicit rollback files (`steps: 147`, `manual: 11`, `stale: []`).
- **Note on canonical denominator:** `permanent_database_implementation` stays `14/160` (`8.8%`) honestly because proposed migrations remain unapplied to live production until owner approval (`D13`). `api_integration` stays `61/238` (`25.6%`) honestly because `OWNER_APPROVED_PROPOSALS = []` keeps cutover routes closed in production until owner approval.

## 3. Local Verification Evidence

| Check | Result |
| --- | --- |
| `src/tests-db/caseExceptionsResolutions.db.test.ts` (real PG) | **1/1 PASS** |
| `src/tests-db/retentionLegalHolds.db.test.ts` (real PG) | **1/1 PASS** |
| `src/tests-db/functionAccessInventory.db.test.ts` (real PG) | **1/1 PASS** |
| `src/tests/migrationReadinessAudit.test.ts` (`161` entries) | **20/20 PASS** |
| `src/tests/productionVersionMap.test.ts` / `stagingMigrationManifest.test.ts` | **5/5** / **2/2 PASS** |
| `src/tests/frontendProductionRouteContract.test.ts` (`13` unserved) | **3/3 PASS** |
| `src/tests/traceabilityEvidenceIntegrity.test.ts` | **12/12 PASS** |
| `src/tests/productionBoundary.test.ts` / `productionRoutingBoundary.test.ts` | **5/5** / **6/6 PASS** |
| `npm run typecheck` / `npm run build` | **PASS** (`0` errors; `2,343` modules; `index-CDlmbV8A.css` `275.18 kB` / `36.64 kB` gz; `index-BiyZftrS.js` `935.41 kB` / `244.75 kB` gz) |
| `verify-branding.mjs` / `security:white-label` / `security:secrets` / `smoke:production-boundary` | **48/48** / **109/0** / **3,043/0** / **PASS** |
| `src/tests/migrationInstructions.test.ts` (`160` forward, `147` back, `13` no-back) | **3/3 PASS** |
