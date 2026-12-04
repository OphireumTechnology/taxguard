# TAXGUARD MASTER RECOVERY 11.0 — AUTHENTICATION & REGISTRATION ACCEPTANCE MATRIX

**Production Classification:** `DATABASE_COMMISSIONING_INCOMPLETE`
**Verification Scope:** Automated Server/DB/Security Acceptance + Live Production Runbook Gate

---

## 1. End-to-End Authentication & Registration Control Matrix

| Flow / Control | Implementation Path | Local / Isolated PG 15.20 Status | Live Production (`destriataxservices.com` / `api.destriataxservices.com`) Status |
|---|---|---|---|
| Production local auth retirement | `src/server/routes/auth.routes.ts` returns `410 SUPABASE_AUTH_REQUIRED` for legacy `/register`, `/login`, `/forgot-password`, `/google` | **VERIFIED_PASS** | `PENDING_LIVE_COMMISSIONING` |
| Supabase JWT verification | `src/server/supabase.ts` (`verifySupabaseAccessToken`) verifies token signature, expiry, email verification, `authTime`, and MFA `aal` | **VERIFIED_PASS** | `PENDING_LIVE_COMMISSIONING` |
| Atomic client identity & sequential ID allocation | `src/server/atomicClientIdentity.ts` -> `taxguard_register_client_with_onboarding` / `taxguard_provision_client_identity` | **VERIFIED_PASS** (PG 15.20: `006`, replay `006`, rollback+reapply `007`) | `EXTERNALLY_BLOCKED` (pending SQL repair on `yialkjanoxqrlcsbykzc`) |
| Durable session creation & revocation | `src/server/durableSessionTransactions.ts` -> `taxguard_create_session` & `taxguard_revoke_session` | **VERIFIED_PASS** (PG 15.20 + Vitest) | `EXTERNALLY_BLOCKED` (pending SQL repair on `yialkjanoxqrlcsbykzc`) |
| Staff AAL2 MFA & invitation enforcement | `taxguard_create_session` + `src/server/operationalDiagnostics.ts` + `src/server/staffMfa.ts` | **VERIFIED_PASS** | `PENDING_LIVE_COMMISSIONING` |
| Admin password recovery throttling & anti-enumeration | `POST /api/auth/admin-recovery-request` (`src/server/adminRecoveryLimiter.ts`) | **VERIFIED_PASS** | `PENDING_LIVE_COMMISSIONING` |
| Admin existing account reconciliation (preview & execute) | `POST /api/auth/admin/reconcile-accounts/{preview,execute}` (`src/server/accountReconciliation.ts`) | **VERIFIED_PASS** (Vitest: RBAC, cross-tenant denial, zero-PII preview, conflict refusal, idempotent repair) | `PENDING_LIVE_COMMISSIONING` |
| Readiness endpoint fail-closed on missing auth/reg schema | `ProviderReadinessRegistry.checkDatabaseSchemaReadiness` -> `/api/ready`, `/api/health/ready`, `/api/readiness` | **VERIFIED_PASS** (12/12 new fail-closed tests) | `PENDING_LIVE_COMMISSIONING` |
| Resend verification email dispatch & mailbox receipt | Supabase Auth SMTP + Resend domain configuration | `NOT_EXECUTABLE_OFFLINE` | `EXTERNALLY_BLOCKED` |

---

## 2. Live Production Acceptance Protocol (Execute Immediately After SQL Repair & Deploy)

1. **Pre-Repair Gate Check:** Confirm `GET https://api.destriataxservices.com/api/ready` returns `503 {"status":"not_ready"}` if deployed before SQL repair.
2. **Apply SQL Repair:** Execute `docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql` on `yialkjanoxqrlcsbykzc` and run `taxguard_master_recovery_11_production_verification.sql`.
3. **Post-Repair Readiness Check:** Confirm `GET https://api.destriataxservices.com/api/ready` returns `200 {"status":"ready"}`.
4. **New Client Registration Acceptance:**
   - Register a new client at `https://destriataxservices.com/` with a controlled verification email address.
   - Verify Resend delivers the Supabase verification email cleanly (check SPF/DKIM/DMARC headers).
   - Complete verification link and sign in.
   - Verify `POST /api/auth/supabase-session` returns `200` with a permanent sequential `clientId`, active `client` role, and durable session token.
   - Verify browser reload calls `GET /api/auth/me` and preserves the session and `clientId`.
   - Verify logout calls `POST /api/auth/logout`, revokes the row in `taxguard_sessions`, and rejects subsequent reuse of the revoked token (`401`).
   - Sign in again and confirm `resumed: true` with the identical `clientId` and zero duplicate rows in `taxguard_identities`, `taxguard_members`, or `taxguard_clients`.
5. **Existing Account Reconciliation Acceptance:**
   - Sign in as an AAL2 administrator and call `POST /api/auth/admin/reconcile-accounts/preview`.
   - Confirm response contains zero raw email addresses or PII and accurately reports `consistentCount`, `repairableCount`, and `conflictCount`.
   - Execute `POST /api/auth/admin/reconcile-accounts/execute` with `confirmExecution: true` and an audit reason if non-conflicting repairable records are found.
6. **Privilege Boundary Acceptance:**
   - Attempt to call `/api/auth/admin/reconcile-accounts/preview`, `/api/provider-readiness`, and `/api/readiness` with a client session token and confirm `403`.
   - Confirm staff login without AAL2 MFA is denied (`403 STAFF_MFA_REQUIRED`).
