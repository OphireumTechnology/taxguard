# MR34 Phase 5: database reconciliation

Read-only comparison. Nothing here was applied to a hosted database; the hosted database was not modified.

## The two schemas

| | Local PostgreSQL application | Supabase architecture |
| --- | --- | --- |
| Defined in | `src/server/db/schema.ts` (`ensureSchema`, idempotent DDL at start-up) | `supabase/migrations/*` plus the 130 ordered proposals in `docs/proposed-migrations/` (DAG: `docs/development/migration-execution-order.json`) |
| Served by | `src/server/postgresApp.ts` (local development only) | `src/server/productionApp.ts` (Supabase JWT, AAL2) |
| Tables | 53 | 189 |
| Authorization | Application code (`requireAuth`, `assertClientAccess`, role checks) | Row-level security on every exposed table, `SECURITY DEFINER` RPCs with pinned `search_path`, grants to `service_role` only |
| Tested by | `src/tests/*` on PGlite | `src/tests-db/*` on embedded PostgreSQL 17 with all files composed (433 tests on the MR34 merge) |

## Overlap

Counted by `scripts/analysis/compare-local-supabase-schema.mjs`, which compares `CREATE TABLE` column lists:

- 29 table names exist in both schemas. None of them has the same columns. Most local tables use `<thing>_id TEXT` keys. The Supabase tables use `id` and add case, return-version and hash columns. For example:
  - `taxguard_journal_entries` has 10 columns only in the local schema and 15 only in Supabase.
  - `taxguard_filing_packages` has 11 local-only columns and 16 Supabase-only columns.
  - `taxguard_consultation_requests` has 3 local-only columns and 17 Supabase-only columns.
- 24 local tables have no Supabase counterpart by name. Examples are `taxguard_workflow_cases`, `taxguard_coa_accounts`, `taxguard_journal_lines` and `taxguard_onboarding_dossiers`. Supabase models the same concepts under different names (`taxguard_ledger_*`, `taxguard_case_*`).
- A text scan reported 39 Supabase tables without an `ENABLE ROW LEVEL SECURITY` statement. That is an artefact of the scan. Proposals such as `20261012240000_taxguard_durable_ledger.sql` enable row-level security in a loop (`EXECUTE format(...)`). The authoritative check is `src/tests-db/composition.db.test.ts` ("enables RLS on every exposed public table after composing all files"), and it passes.

So the same table name means different data in the two schemas. Code, data or a migration cannot move between them without translation.

## Recommendation

**Make the Supabase migration set the one authoritative schema**, applied in the order of `migration-execution-order.json`. Keep the local PostgreSQL application as a development model only. The reasons, with evidence:

1. **Production already uses it.** `productionApp.ts` serves only Supabase-backed routes. The boundary smoke test (91 checks) confirms the local routes are not reachable in production.
2. **It enforces authorization in the database.** Row-level security and service-role-only RPCs still hold if application code is wrong. The local schema relies entirely on route code, as the MR33 access-control findings showed.
3. **It is the version under migration control,** with rollbacks, the review bundle, the production version map and a replay-safety classification (43 of 130 entries are replay-safe). `ensureSchema` has no versions and no rollback.
4. **It has the broader test base against a real PostgreSQL.**

Consequences to accept:

- Do not deploy the local schema anywhere shared. Mark any local-only behaviour that matters as a gap in the Supabase design.
- Features built only on the local application need porting to Supabase RPCs before they count toward production readiness. That covers the MR33/MR34 intake and questionnaire rules and the MR34 signature and e-file contracts. Their tests describe the behaviour to port.
- Hosted state is unknown until there is read access to the hosted database (owner item). Before any migration, compare the hosted catalogue with `schemaFingerprint` and the production version map.

## Owner decisions this needs

- **D13:** confirm Supabase as the authoritative schema. Until then this is a recommendation.
- Read access to the hosted database, for the fingerprint comparison.
- Approval of each migration batch, in a staging project first. No production migration has been run or prepared to run.
