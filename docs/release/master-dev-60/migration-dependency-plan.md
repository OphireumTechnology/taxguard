# TaxGuard Executable Migration Dependency Plan (`docs/release/master-dev-60/migration-dependency-plan.md`)

Generated directly from `docs/development/migration-execution-order.json` and `docs/development/staging-migration-manifest.json` (`docs/release/master-dev-60/migration-dependency-plan.json`).

- **Execution Allowed:** `false` (owner approval `D13` required; `OWNER_APPROVED_PROPOSALS = []`).
- **Total Entries:** `158` (`14` core in `supabase/migrations/`, `144` proposals in `docs/proposed-migrations/`, incl. new `20270101090000_taxguard_profile_amendments.sql`).
- **Topological Waves:** `69` (`wave 0` → `wave 68`; every prerequisite executes strictly earlier than its dependents).
- **Explicit Rollback Files:** `144/144` proposals (`docs/proposed-migrations/rollback/`, incl. `20270101090000_taxguard_profile_amendments.rollback.sql`, verified `build-rollbacks.ts --check`: `0` stale); **inline rollback comments:** `108` proposals.
- **Proposals with `NOT VALID` constraints:** `6` (review before final validation pass).
- **Proposals with historical non-timestamp prefixes:** `33` (preserve exact DAG execution order; do not treat prefixes as CLI timestamps).
- **Separate excluded draft:** `docs/sql/taxguard-audit-append-only.proposal.sql` (not in composition order).

Nothing in this plan has been applied to any hosted or production database.
