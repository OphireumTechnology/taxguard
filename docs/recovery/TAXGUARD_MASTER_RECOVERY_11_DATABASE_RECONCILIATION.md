# TAXGUARD MASTER RECOVERY 11.0 — DATABASE RECONCILIATION REPORT

**Supabase Production Reference:** `yialkjanoxqrlcsbykzc`
**Validation Engine:** `PostgreSQL 15.20 (Debian 15.20-0+deb12u1)` (Isolated Local Cluster)
**Canonical Migration Chain:** 127 ordered files (`docs/development/migration-execution-manifest.json`)
**Targeted Production Repair Script:** `docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql`

---

## 1. Confirmed Remote Production Baseline vs. Canonical Target

| Database Object | Confirmed Remote Production State (`yialkjanoxqrlcsbykzc`) | Master Recovery 11.0 Repair Action | Post-Repair Verified State (Isolated PG 15.20) |
|---|---|---|---|
| `public.taxguard_identities` | Exists; read verified | Enforce RLS + `SELECT, INSERT, UPDATE` to `service_role`; revoke client roles | **PASS** (zero `DELETE` grant) |
| `public.taxguard_members` | Exists; read verified | Add lifecycle/MFA columns if absent; `SELECT, INSERT` to `service_role`; revoke client roles | **PASS** (zero `DELETE` grant) |
| `public.taxguard_clients` | Exists; read verified | Ensure unique `(tenant_id, owner_uid)` index; `SELECT, INSERT, UPDATE` to `service_role`; revoke client roles | **PASS** (existing `001`–`005` untouched) |
| `public.taxguard_sessions` | Exists; read verified | Add `aal` column + check constraint if absent; `SELECT, INSERT, UPDATE` to `service_role`; revoke client roles | **PASS** |
| `public.taxguard_client_id_sequence` | **DEFECT 1:** Exists; missing `service_role` read/write grants | Grant `SELECT, INSERT, UPDATE` + RLS policy; monotonically sync `id='primary'` to `max(existing numeric client_id)` | **PASS** (`current_sequence` synced `0 -> 5`, next allocated `006`) |
| `public.taxguard_users` | **DEFECT 2:** Exists; missing `service_role` read/write grants | Grant `SELECT, INSERT, UPDATE` + RLS policy; revoke `PUBLIC`, `anon`, `authenticated` | **PASS** |
| `public.taxguard_registration_provisions` | **DEFECT 3:** Missing | Create table, indexes, RLS, `service_role` policy, `SELECT, INSERT, UPDATE` grant | **PASS** |
| `public.taxguard_identity_verifications` | **DEFECT 4:** Missing | Create table, indexes, RLS, `service_role` policy, `SELECT, INSERT, UPDATE` grant | **PASS** |
| `public.taxguard_onboarding_dossiers` | **DEFECT 5:** Missing | Create table, indexes, RLS, `service_role` policy, `SELECT, INSERT, UPDATE` grant | **PASS** |
| `public.taxguard_provision_client_identity` | **DEFECT 6:** Missing | Install canonical `SECURITY DEFINER` RPC (`search_path = pg_catalog, public, pg_temp`), `EXECUTE` to `service_role` only | **PASS** |
| `public.taxguard_register_client_with_onboarding` | **DEFECT 7:** Missing | Install canonical `SECURITY DEFINER` RPC + `taxguard_client_onboarding` & `taxguard_onb_client_owner` prerequisites | **PASS** |
| `public.taxguard_create_session` | **DEFECT 8:** Missing | Install canonical `SECURITY DEFINER` RPC (`search_path = pg_catalog, public, pg_temp`), `EXECUTE` to `service_role` only | **PASS** |
| `public.taxguard_revoke_session` | **DEFECT 9:** Missing | Install canonical `SECURITY DEFINER` RPC (`search_path = pg_catalog, public, pg_temp`), `EXECUTE` to `service_role` only | **PASS** |

---

## 2. Client ID Sequence Preservation Proof

A critical production hazard exists when `taxguard_clients` already contains issued permanent IDs (e.g., `001`–`005`) while `taxguard_client_id_sequence` is missing the `'primary'` row or lags behind. Initializing `current_sequence = 0` without checking existing rows would cause `CLIENT_ID_COLLISION` on the next registration.

Step 4 of `taxguard_master_recovery_11_production_defect_repair.sql` computes the high-water mark across:
- `public.taxguard_clients.client_id`
- `public.taxguard_members.client_id`
- `public.taxguard_identities.user_data->>'clientId'`
- `public.taxguard_registration_provisions.client_id`

It advances `current_sequence` strictly monotonically (`WHERE m.high_water > s.current_sequence`), never decrementing or reissuing an ID.

---

## 3. Isolated Real PostgreSQL 15.20 Dual-Path Execution Results

### Path A — Simulated Partial Production DB (Exact 9-Defect State)
- Pre-repair reproduction confirmed `42501 permission denied` for `service_role` on `taxguard_client_id_sequence` and `taxguard_users`, `0/3` registration tables present, and `0/4` canonical RPCs present.
- Seeded 5 existing clients (`001`–`005`) with an empty `taxguard_client_id_sequence` table.
- Executed `taxguard_master_recovery_11_production_defect_repair.sql`:
  - `current_sequence` synced from empty to `5` (`last_issued_client_id = '005'`).
  - All 5 pre-existing clients remained intact.
  - First new client registration as `service_role` allocated `clientId: "006"` (`resumed: false`).
  - Repeat call for same UID returned `clientId: "006"` (`resumed: true`, zero duplicates).
  - Session lifecycle (`taxguard_create_session` -> `taxguard_revoke_session` -> repeat revoke) returned `{created: true}` -> `{revoked: true}` -> `{revoked: false}`.
  - `8/8` negative `service_role` least-privilege probes (DELETE on 6 tables + direct SELECT on `taxguard_client_onboarding` and `taxguard_onb_consent_versions`) rejected with `42501`.
  - `26/26` `anon` and `authenticated` lockdown probes across all 9 tables and 4 RPCs rejected with `42501`.
  - Second idempotent run of the repair SQL completed with zero errors and kept `current_sequence = 6`.
  - Non-destructive rollback script preserved all 6 clients; re-applying the repair SQL succeeded and next registration allocated `clientId: "007"`.

### Path B — Full 127-File Canonical Migration Chain + Repair Idempotency
- Executed all 127 migrations from `docs/development/migration-execution-manifest.json` cleanly on fresh PostgreSQL 15.20, followed by `taxguard_master_recovery_11_production_defect_repair.sql` with zero errors.
- Verified **194/194 tables have RLS enabled**, **585 public functions** installed, and **0 unpinned `SECURITY DEFINER` functions**.

---

## 4. Live Supabase Commissioning Status

- **Local / Isolated PostgreSQL 15.20:** `VERIFIED_PASS`
- **Remote Live Supabase (`yialkjanoxqrlcsbykzc`):** `EXTERNALLY_BLOCKED` (no live Supabase admin credentials in sandbox; ready for immediate execution via handoff package).
