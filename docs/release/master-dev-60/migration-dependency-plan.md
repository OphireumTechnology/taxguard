# TaxGuard Executable Migration Dependency Plan (`docs/release/master-dev-60/migration-dependency-plan.md`)

Generated directly from `docs/development/migration-execution-order.json` and `docs/development/staging-migration-manifest.json` (`docs/release/master-dev-60/migration-dependency-plan.json`).

- **Execution Allowed:** `false` (owner approval `D13` required; `OWNER_APPROVED_PROPOSALS = []`).
- **Total Entries:** `160` (`14` core in `supabase/migrations/`, `146` proposals in `docs/proposed-migrations/`, incl. `20270101090000_taxguard_profile_amendments.sql`, `20270101100000_taxguard_case_exceptions_resolutions.sql`, and `20270101110000_taxguard_retention_legal_holds.sql`).
- **Topological Waves:** `69` (`wave 0` → `wave 68`; every prerequisite executes strictly earlier than its dependents).
- **Explicit Rollback Files:** `146/146` proposals (`docs/proposed-migrations/rollback/`, verified `build-rollbacks.ts --check`: `0` stale); **inline rollback comments:** `108` proposals.
- **Proposals with `NOT VALID` constraints:** `6` (review before final validation pass).
- **Proposals with historical non-timestamp prefixes:** `33` (preserve exact DAG execution order; do not treat prefixes as CLI timestamps).
- **Separate excluded draft:** `docs/sql/taxguard-audit-append-only.proposal.sql` (not in composition order).

Nothing in this plan has been applied to any hosted or production database.
