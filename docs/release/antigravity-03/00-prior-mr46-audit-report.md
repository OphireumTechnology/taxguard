# TaxGuard — Autonomous Audit & Repair Report

## 1. Executive Summary

| Field | Value |
|---|---|
| Repository | `https://github.com/OphireumTechnology/taxguard` |
| Local workspace used | `C:\Users\USER\.gemini\antigravity\scratch\taxguard` (`D:\TaxGuard\Antigravity\taxguard` did not exist) |
| Reference PR | PR #125 (`claude/mr33-integration` at `b633a7a22a21106767cbff830c4e2db843084296`) |
| Repair branch | `antigravity/audit-repair-mr46` |
| Local checkpoint commit | `8cf069504f836d1e3927416cfee64f1cf3757b5b` (**not pushed** — awaiting owner approval) |
| GitHub auth | Authenticated via `gh` CLI as `OphireumTechnology` (scopes: `gist`, `read:org`, `repo`, `workflow`) |
| Hosted CI on PR #125 | All 18 required/scheduled check runs **SUCCESS** (`Supabase Preview` SKIPPED) on `b633a7a2` |
| Confirmed new defects repaired | **11 defects (`D122`–`D132`)** + 1 defensive hardening (`printWindow.opener = null`) |
| Unit & HTTP tests | **259/259 passed, 1 skipped** (**5,168 passed, 0 failed, 1 skipped**) |
| Real PostgreSQL tests | **96/96 passed** (**586 passed, 0 failed**) |
| TypeScript / Build / Scans | All **PASS** (0 vulnerabilities, 0 secret findings, integration guard **PASS**) |
| **Staging decision** | **NO-GO** |
| **Production decision** | **NO-GO** |

> [!CAUTION]
> **NO-GO for Staging and Production.** Code-level defects found in this audit (`D122`–`D132`) are repaired and verified locally, but **external release blockers remain open**: two exposed Google API keys in git history (R1, P0), undecided authoritative database architecture D13 (R2), 20 closed production route groups (R3), uncommissioned external providers / staging / pentest (R6), and unconfirmed 2025 tax rules by a CPA (R7).

---

## 2. Pull Request & Baseline Inspection

| PR | Branch | Head SHA | Base | State | Hosted CI Summary | Assessment |
|---|---|---|---|---|---|---|
| **#125** | `claude/mr33-integration` | `b633a7a2` | `main` | Draft / Open | **All 18 checks SUCCESS** (`Supabase Preview` skipped) | Active baseline. Includes MR45, MR46, internal note/draft idempotency proposals (`20261226090000`, `20261226100000`), and migration apply packet. |
| **#126** | `chatgpt/mr38-release-hardening-20261223` | `1aaff269` | `claude/mr33-integration` | Open | 1 failed (`Production RPC and database coverage`: `durableEngagementRepository.db.test.ts:72` threw `could not serialize access due to concurrent update`) | Hardens startup config against dev settings in production and keeps ambiguous signature reservations durable. Merge conflicts with #125 per MR46 report 19. **Note:** On #125, `durableEngagementRepository.db.test.ts` passed **8/8** locally. |
| **#127** | `chatgpt/mr39-canonical-filing-20261223` | `915bb7e7` | `chatgpt/mr38-release-hardening-20261223` | Open | All checks SUCCESS | Extends Stage 10/11 with append-only manual external receipt recording and two-person attestation (`20261223120000`). Awaits D13 approval. |
| **#128** | `review/stage05-blocking-evidence-20261225` | `e93bdc83` | `main` | Open | `Build and test` FAILED | Superseded on #125: all 18 stage gates on #125 already use `suppliedBlockingReasons(...)`. |
| **#129** | `review/mr46-tax-year-tenant-regression-20261226` | `1d3004e0` | `claude/mr33-integration` | Open | All checks SUCCESS | Adds `durableTaxYearTenantIsolation.db.test.ts` (test-only). |

### Status of Prior `SECURITY-REVIEW.md` Findings on #125

All 4 findings listed in the legacy [SECURITY-REVIEW.md](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/SECURITY-REVIEW.md) are **already remediated** on branch `b633a7a2`:
1. `practice-operations.routes.ts` `GET /jobs` omitting `clientId` — **FIXED** (rejects non-admin callers omitting `clientId`).
2. `stage-two-three.routes.ts` review routes missing assignment checks — **FIXED** (`authorizeStageTwoReviewScope` + `refuseVolatileDocumentReview`).
3. `src/server/auth.ts` logging caller-supplied `x-request-id` / `x-correlation-id` — **FIXED** (uses `randomUUID()`).
4. `supabase/migrations/20261004000000_taxguard_private_storage_client_scope.sql` permissive policy composition — **FIXED** (`RESTRICTIVE` SELECT/INSERT/UPDATE/DELETE policies added).

Note: `.taxguard-pgdata/` exists on `origin/main` (5 tracked files) but is **removed from tracking** on `claude/mr33-integration` / `antigravity/audit-repair-mr46` and ignored in `.gitignore`.

---

## 3. Complete Defect Register (New Findings Repaired in This Audit)

| ID | Severity | Area | File(s) | Root Cause | Minimal Safe Repair | Status |
|---|---|---|---|---|---|---|
| **D122** | High | Authorization / Client Scope | `src/server/routes/portalAndWorkflowRoutes.ts` | `GET /onboarding/queue` and `GET /stage-one/queue` returned all clients' dossiers (`legalName`, `status`, `possibleDuplicates`) across the tenant to unassigned staff. | Added `assignedClientFilter('d.client_id', 2)` with `scopeUid(req.postgresAuth!)`. | **Fixed & Verified** |
| **D123** | High | Authorization / AI Governance | `src/server/routes/adminAndAiRoutes.ts` | `GET /ai-governance/control-center?view=decisions` lacked client assignment filtering (unlike `view=runs`); `view=security-events` required `staffGuard` only instead of admin role. | Joined `taxguard_ai_executions` to filter `decisions` by `assignedClientFilter('e.client_id', 2)`; enforced `isAdminRole(...)` (403 `AUDIT_ADMIN_REQUIRED`) on `security-events`. | **Fixed & Verified** |
| **D124** | High | AI Sensitive-Data Filter | `src/server/ai/sensitiveContent.ts` | `IBAN_SHAPE` was case-sensitive (bypassed by lowercase/hyphenated IBANs); credential regex required digits (bypassed by alphabetic `password=` / `api_key=` / `client_secret=`); numeric card check covered only 15–16 digits (missed 13–14 digit Visa/Diners). | Made `IBAN_SHAPE` case-insensitive with hyphen/space stripping & uppercase normalization; added strict `=`/`:` rules for alphabetic secrets (`password` ≥12, API tokens ≥8) without breaking ordinary prose; widened numeric card check to 13–16 digits (`^[3-6]\d{12,15}$`). | **Fixed & Verified** |
| **D125** | High | DoS / Auth | `src/server/security/authSecurity.ts`, `src/server/routes/authRoutes.ts` | `hashPassword`, `verifyPassword`, and `POST /api/auth/register` accepted arbitrary-length passwords (up to 4 MB JSON body), enabling CPU/memory DoS in `crypto.scryptSync`. | Enforced `MAX_PASSWORD_LENGTH = 1024` across `hashPassword`, `verifyPassword` (returns `false` before `scryptSync`), and `POST /register` (returns `400 PASSWORD_TOO_LONG`). | **Fixed & Verified** |
| **D126** | High | Tenant Param & Input Validation | `src/server/routes/portalAndWorkflowRoutes.ts`, `src/server/routes/vaultAndOperationsRoutes.ts` | `caseBase` routes ignored `:tenantId` URL param and passed unvalidated `Number(taxYear)` to PostgreSQL. Vault routes accepted unvalidated `taxYear`, `version`, negative `limit`/`offset`, arbitrary thread `status`, and unsanitized `fileName` path traversal in `storageKey`. | Passed `req.params.tenantId` into `assertClientAccess` and validated `taxYearFrom` on all `caseBase` routes; added `safeFileName`, `parsePositiveInt`, `parseNonNegativeInt`, `taxYearFrom`, and `OPEN/CLOSED/ARCHIVED` thread status allowlist. | **Fixed & Verified** |
| **D127** | Medium | Accounting / Billing Precision | `src/server/accounting/ledgerService.ts`, `src/server/routes/accountingAndBillingRoutes.ts` | `toCents` coerced `""`, `"   "`, and `null` to `0`, suffered IEEE 754 drift (`1.005` → `100`), and omitted safe-integer check. Invoice line route coerced `quantity: 0` to `1` via `quantity \|\| 1`. | Rewrote `toCents` with strict decimal parsing, exact half-up rounding, and safe-integer bounds; replaced `quantity \|\| 1` with explicit undefined/null/empty check. | **Fixed & Verified** |
| **D128** | Medium | Memory Leak | `src/utils/readTimeLimit.ts` | `caller.addEventListener('abort', give, { once: true })` was never removed on normal request completion, leaking listeners on reused `AbortSignal`s. | Added `caller?.removeEventListener('abort', give)` in `finally`. | **Fixed & Verified** |
| **D129** | Medium | Staff Recovery & Dev Rollover | `src/server/routes/adminAndAiRoutes.ts`, `src/server/routes/practice-operations.routes.ts` | `POST /staff-access/recovery` accepted arbitrary `uid` and caller-supplied `email` without checking membership; dev `POST /api/operations/rollover` skipped `resolveRouteClientContext`. | Verified non-client member existence in caller's tenant and sourced `email` from `taxguard_identities`; enforced `resolveRouteClientContext` on `POST /rollover`. | **Fixed & Verified** |
| **D130** | Medium | Auth Fail-Closed & Headers | `src/server/middleware/authMiddleware.ts`, `src/server/postgresApp.ts` | Non-finite `absolute_expires_at` / `idle_expires_at` caused `new Date(NaN).toISOString()` (`RangeError` 500) instead of failing closed; `X-Powered-By: Express` was exposed by `postgresApp`. | Failed closed with `401 SESSION_INVALID` when either expiry timestamp is non-finite; added `app.disable('x-powered-by')`. | **Fixed & Verified** |
| **D131** | Medium | PDF Generation / Injection | `src/server/routes/accountingAndBillingRoutes.ts` | `GET /billing/clients/:clientId/invoices/:invoiceId/pdf` hardcoded `/Length 120`, omitted `xref`/`startxref`, and did not escape PDF string literals. | Escaped PDF literals `( ) \`, computed exact UTF-8 stream byte length, and emitted valid `xref` + `startxref` table. | **Fixed & Verified** |
| **D132** | Low | Sensitive Logging | `src/server/middleware/authMiddleware.ts` | Security event `details.path` logged raw `req.originalUrl` (including query string parameters). | Logged `req.path` instead of `req.originalUrl` across all 6 authorization/tenant denial events. | **Fixed & Verified** |
| Hardening | Low | Reverse-Tabnabbing Defense | `src/public-v2/assistant/PublicV2AssistantPage.tsx` | `window.open('', '_blank')` retained `opener` reference while writing print document (note: interpolated text was already escaped via `escapeHtml`). | Set `printWindow.opener = null` immediately after opening. | **Fixed & Verified** |

Regression tests added in [auditRepairMr46.test.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/tests/auditRepairMr46.test.ts) (10/10 passing).

---

## 4. Source Code Repair Inventory

Commit: `8cf069504f836d1e3927416cfee64f1cf3757b5b` (`14 files changed, 488 insertions(+), 106 deletions(-)`)
- [PublicV2AssistantPage.tsx](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/public-v2/assistant/PublicV2AssistantPage.tsx)
- [ledgerService.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/accounting/ledgerService.ts)
- [sensitiveContent.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/ai/sensitiveContent.ts)
- [authMiddleware.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/middleware/authMiddleware.ts)
- [postgresApp.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/postgresApp.ts)
- [accountingAndBillingRoutes.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/routes/accountingAndBillingRoutes.ts)
- [adminAndAiRoutes.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/routes/adminAndAiRoutes.ts)
- [authRoutes.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/routes/authRoutes.ts)
- [portalAndWorkflowRoutes.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/routes/portalAndWorkflowRoutes.ts)
- [practice-operations.routes.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/routes/practice-operations.routes.ts)
- [vaultAndOperationsRoutes.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/routes/vaultAndOperationsRoutes.ts)
- [authSecurity.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/server/security/authSecurity.ts)
- [readTimeLimit.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/utils/readTimeLimit.ts)
- [auditRepairMr46.test.ts](file:///C:/Users/USER/.gemini/antigravity/scratch/taxguard/src/tests/auditRepairMr46.test.ts) *(new)*

---

## 5. Additional Unfixed Code Observations (Deferred / Tracked)

1. **`postgresWorkflow.repository.ts:116` (`getOrCreateCase`)**: After `ON CONFLICT ... DO NOTHING`, returns a synthetic default `{ activeStage: 1 }` instead of re-reading the persisted row when a concurrent caller inserted first. (Medium — low risk in sequential flows, worth fixing in MR47.)
2. **`postgresWorkflow.repository.ts:655` (`approveTaxReturn`)**: Overwrites `taxguard_signature_packages` on conflict even if a request is in flight/signed. Addressed by PR #126 (`requireNoExternalReservation`); intentionally not duplicated here to avoid merge conflicts with #126.
3. **`stage-two-three.routes.ts` / `case-authority.routes.ts` / `bookkeeping.routes.ts` / `vaultAndLedger.routes.ts` / `onboardingAndCollection.routes.ts`**: 26 remaining legacy `|| 2025` tax-year fallbacks on non-`postgresApp` routers (dev/in-memory or unmounted behind production cutover).
4. **R23 (Audit log 20s stall)**: Root cause remains unproven (monitored via `slowRequests` middleware).
5. **`.taxguard-pgdata/` on `origin/main`**: Still tracked in `origin/main` history (already removed on PR #125 / repair branch).

---

## 6. Test & Verification Report

| Check | Command | Status | Result |
|---|---|---|---|
| TypeScript | `npm run typecheck` | **PASS** | Exit 0 (0 errors) |
| Production Build | `npm run build` | **PASS** | Exit 0 (`vite build` + `esbuild server.cjs`, 3.0 MB) |
| Production Dependency Smoke | `node scripts/production-dependency-smoke.mjs` | **PASS** | Exit 0, 109 prod packages, 0 vulnerabilities, clean startup |
| Regression Suite (D122–D132) | `npx vitest run src/tests/auditRepairMr46.test.ts` | **PASS** | 10/10 passed |
| Targeted Affected Suites | `vitest run` (10 suites) | **PASS** | 261/261 existing tests passed (10/10 after fixture fix) |
| Full Unit & HTTP Suite | `npm test -- --run --maxWorkers=2` | **PASS** | **259 passed \| 1 skipped (260 files); 5,168 passed \| 1 skipped (5,169 tests), 0 failed** |
| Real PostgreSQL Suite | `npm run test:db` | **PASS** | **96/96 files; 586/586 tests passed, 0 failed** |
| Integration Guard | `node scripts/integration-guard.mjs --base origin/claude/mr33-integration --head HEAD` | **PASS** | 14 changed paths, 0 violations |
| Secret Scan | `node scripts/staging/scan-secrets.mjs` | **PASS** | 2,434 scanned, 224 binary skipped, 0 findings |
| White-Label Bundle Scan | `node scripts/frontend/white-label-bundle-scan.mjs` | **PASS** | 107 scanned, 0 findings |
| Branding Integrity | `node scripts/verify-branding.mjs` | **PASS** | 48/48 checks passed |
| Migration Manifest & Bundle | `npm run staging:manifest` & `migration-review-bundle.mjs` | **PASS** | 139 entries, review-only |
| Migration Release Candidate | `npm run staging:migration:release-candidate` | **PASS** | 139 entries, 43 replay-safe proposals verified, RLS enabled on all public tables, all `SECURITY DEFINER` `search_path`s pinned, 13 `NOT VALID` constraints reported |
| Logical Recovery Rehearsal | `npm run staging:recovery:local` | **PASS** | 198 tables, 7,219 rows, round-trip + tenant isolation + audit immutability PASS |
| Requirements Traceability | `node scripts/verify-local-traceability.mjs` | **PASS** | 230 requirements, 61 agents, 18 stages (`browserAcceptance: NOT VERIFIED`) |
| Patch Formatting | `git diff --check` | **PASS** | 0 whitespace issues |
| Browser E2E (`npm run test:e2e`) | — | **UNTESTED (local)** | Not run in this session (hosted CI passed all 5 browser acceptance jobs on base commit `b633a7a2`) |
| Supabase Edge Functions | — | **UNTESTED (hosted)** | No hosted staging project configured |

---

## 7. Security Audit & Open Gaps Summary

- **No active secrets** exist in the current repository tree, built bundle, or this repair commit (`scan-secrets.mjs`: 0 findings across 2,434 files).
- **R1 (P0 — OPEN, Owner)**: Two exposed Google API keys remain in git history and require revocation/rotation in Google Cloud and alert closure on GitHub.
- **R2 (P1 — BLOCKED_APPROVAL, Owner)**: D13 authoritative database decision remains unsigned.
- **R3–R5 (P1 — BLOCKED_APPROVAL, Owner)**: 20 production route groups, Stages 12–18 durable functions, and staff access API remain fail-closed pending migration approval.
- **R6 (P1 — BLOCKED_EXTERNAL, Owner)**: No commissioned staging environment, external providers (IRS MeF, Form 8879 e-Sign, Stripe, OAuth Calendar), or independent penetration test.
- **R7 (P1 — BLOCKED_APPROVAL, CPA)**: 2025 federal/state tax rules remain provisional awaiting CPA sign-off.
- **Other notable gaps** (from `docs/release/mr46/gap-register.csv`): R8–R28 (super-admin cutover, role-change matrix, Dependabot/code scanning, retention/legal hold/consent policy, Circular 230 claims, branch protection requiring 1 review, `taxguard_assign_staff` proposal `20261224090000`).

---

## 8. Staging Readiness & Explicit Decision

- **Development / PR Review**: **GO** (local checkpoint commit `8cf06950` passes all unit, HTTP, PostgreSQL, build, security scan, traceability, and integration-guard checks).
- **Staging**: **NO-GO** (blocked by R1 exposed Google keys, R2 D13 decision, R3/R5 migration approvals, R6 staging infrastructure, and `main` branch review protection R18).
- **Production**: **NO-GO** (blocked by all staging blockers plus R4 canonical Stages 12–18, R7 CPA confirmation, R11 retention/consent policy, R25 compliance claim proof, and independent pentest).

## 9. Recommended Next Phase

1. **Owner actions (immediate)**: Revoke both exposed Google API keys (R1), enable Dependabot + code scanning + branch protection requiring review (R10, R18), and sign the D13 database decision (R2).
2. **Branch integration (with owner approval)**: Push `antigravity/audit-repair-mr46` (`8cf06950`) or cherry-pick onto `claude/mr33-integration` after review; merge order **#125 → #126 (conflict-resolved) → #127**, plus #129 test regression.
3. **Engineering next batch (MR47)**: Fix `getOrCreateCase` stale default return on conflict, migrate remaining `|| 2025` fallbacks on secondary routers, and continue monitoring R23 (`slowRequests` traces).
4. **Staging commissioning**: Provision isolated staging Supabase + Railway, apply approved migrations via `scripts/staging/migration-apply-packet.mjs` with `lock_timeout = '5s'`, and execute real-browser E2E + provider sandbox acceptance.
