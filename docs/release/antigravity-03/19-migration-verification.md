# 19 — Migration Verification

- **Total migrations inventoried:** **139** (14 core in `supabase/migrations/` + 125 proposed/reconciliation SQL files in DAG order).
- **Offline manifest check (`npm run staging:manifest`):** **PASS**.
- **Review bundle check (`node scripts/staging/migration-review-bundle.mjs`):** **PASS** (139 files, `authority: REVIEW_ONLY`, `externalApplication: false`).
- **Apply packet (`scripts/staging/migration-apply-packet.mjs`):** Preserves original 14-digit version numbers expected by `routeCutover.ts`, enforces `lock_timeout = '5s'`, `statement_timeout = '5min'`, advisory lock serialization, and `taxguard.change_record` requirement.
- **MR47 proposals included on baseline (`c06bd13e`):**
  - `20261226090000_taxguard_internal_note_duplicates.sql` (+ rollback)
  - `20261226100000_taxguard_repeated_drafts.sql` (+ rollback)
- **PR #127 proposal (unmerged):** `20261223120000_taxguard_canonical_external_evidence.sql` (+ rollback).
- **Antigravity 3.0 migration changes:** **None** (all `AG-D001`–`AG-D013` repairs are application-layer; zero migration files modified).
- **Not verified:** Execution via `psql` against a live hosted Supabase database (blocked by R2/R6).
