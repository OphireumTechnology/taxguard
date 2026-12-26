# 20 — Rollback & Recovery Verification

- **Local logical recovery rehearsal (`npm run staging:recovery:local` on baseline `b633a7a2`):**
  - Status: **`LOGICAL_ROW_ROUNDTRIP_PASS`** (loopback only, synthetic data).
  - Tables: **198** · Rows: **7,219**
  - Export time: `589 ms` · Restore time: `2,792 ms`
  - Schema & tenant isolation: **PASS** · Restart persistence: **PASS** · Billing projection: **PASS** · Security audit immutability: **PASS**.
  - Physical `pg_basebackup` / PITR rehearsal: **NOT_RUN_BY_THIS_COMMAND** (requires hosted staging — R6).
- **Rollback scripts:** All proposals generated with `scripts/staging/build-rollbacks.ts` and rehearsed by `src/tests-db/rollbackRehearsal.db.test.ts` (included in `test:db` **96/96 passed** on `8cf06950`).
- **Operational instructions:** `docs/production/MIGRATION-INSTRUCTIONS.md`.
