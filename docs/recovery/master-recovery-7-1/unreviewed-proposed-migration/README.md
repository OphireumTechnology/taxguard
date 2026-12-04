# Unreviewed proposed migration (Master Recovery 7.1, from main e901c878)

`20261203000000_master_recovery_7_1_reconciliation.sql` arrived on main in an AI Studio commit without an
execution-plan entry, review mapping or rollback. It is kept here byte-for-byte (same blob as on main) so the
offline migration plan stays complete and executable.

Why it is not in `docs/proposed-migrations/`:

- Its version `20261203000000` collides with the reviewed proposal
  `20261203000000_taxguard_accounting_sync_authorization.sql`; Supabase requires unique versions.
- With it in `docs/proposed-migrations/`, `scripts/staging/migration-manifest.mjs` fails with
  `MIGRATION_PLAN_COVERAGE_FAILED`, which also fails every PostgreSQL test and main's CI.
- `taxguard_accounting_sync_receipts` overlaps the reviewed durable design (`taxguard_accounting_sync_executions`).

Owner decision required: reject it, or assign a unique version, add a plan entry, review mapping and rollback,
and reconcile its tables with the reviewed accounting and registration proposals. It has never been applied.
