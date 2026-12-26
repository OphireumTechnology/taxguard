# 22 — Edge Function Verification

- **Repository inspection:** `supabase/functions/` **does not exist** in this repository. All server APIs run on Express (`build/server.cjs` / `src/server/`) backed by PostgreSQL RPC functions (`taxguard_*`).
- **PostgreSQL RPC / Function test suite (`npm run test:db:functions`):** Executed locally in this session (see `24-regression-results.md` for final exact counts and exit code).
- **Hosted Edge Functions:** **NOT APPLICABLE / UNTESTED** (no Edge Functions deployed and no hosted staging project provisioned — R6).
