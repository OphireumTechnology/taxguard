# 18 — Database Integrity & Security Controls

- **Disposable PostgreSQL Release Candidate Verification (`c06bd13e` / `b633a7a2` baseline + re-checked locally):**
  - Manifest & review packet entries: **139 / 139** (review-only; `OWNER_APPROVED_PROPOSALS = []`).
  - `public_tables_rls_enabled`: **PASS** (`0` tables missing RLS).
  - `security_definer_search_paths_pinned`: **PASS** (`0` unpinned functions).
  - `not_valid_constraints_reported`: **13** (explicitly inventoried; no hidden invalid constraints).
  - `replaySafeProposalsVerified`: **43 / 43**.
- **Storage RLS:** `20261004000000_taxguard_private_storage_client_scope.sql` uses `RESTRICTIVE` policies for SELECT/INSERT/UPDATE/DELETE on `taxguard-vault`.
- **Known deferred database items:**
  - **R13:** `taxguard_assign_staff` hardening proposal (`20261224090000`) awaits owner approval.
  - **R19:** 144 foreign keys lack dedicated indexes (to measure on staging with representative data).
  - **R20:** Per-user request rate limit is process-local until shared counter proposal is approved.
- **No hosted migration was applied** and no production database was accessed.
