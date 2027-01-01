# TaxGuard Master Development 59.0 — Hosted Infrastructure & 2025/2026 Tax-Rule Readiness

- **Date:** 2027-01-01
- **Status:** Preparation & checklists complete; **zero** live changes executed.
- **Release Posture:** **Staging: NO-GO | Production: NO-GO | Live IRS Filing: NO-GO**

## 1. Hosted Infrastructure Architecture Checklist

| Component | Purpose | Required Pre-Cutover Config / Secret References (Names Only) | Current Readiness |
| --- | --- | --- | --- |
| **GitHub Actions** | Automated CI (`9` jobs: build/test/DB, RPC, migration, security, workforce browser, `default`/`provider`/`audit`/`superadmin` E2E) | Repo secrets & protected `main` branch rules | **READY** (`9/9` green on `42fe8917`, `52790a16`, `48da06c9`, `8f7acb6a`) |
| **GitHub Pages** | Static frontend SPA hosting | `VITE_API_BASE_URL`, custom domain `destriataxservices.com`, SPA fallback `404.html` | **PENDING** staging cutover approval |
| **Railway** | Express API & compiled Node server (`build/server.cjs`) | `NODE_ENV=production`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_ORIGINS`, durable route switches | **PENDING** env/domain verification & `D13` |
| **Supabase** | PostgreSQL, Auth (MFA/invite-only), private Storage | `14` core + `132` approved proposals, Storage buckets (private), RLS verification, PITR backups | **BLOCKED (`D13` + migration approval)** |
| **Resend / SMTP** | Transactional invite, MFA recovery & notification emails | `RESEND_API_KEY`, verified sender domain (`SPF`/`DKIM`/`DMARC`) | **PENDING** external setup & live delivery test |
| **Porkbun DNS / TLS** | Domain `destriataxservices.com` & API subdomain routing | `A`/`CNAME` records, TLS cert check, HSTS headers | **PENDING** operator DNS confirmation |
| **Google Document AI** | Cloud OCR/extraction (`LOCAL`/`CLOUD`/`FAIL_SAFE`) | Rotated/restricted credential (see **`R1`**), processor ID, data processing agreement | **BLOCKED (`R1` + privacy sign-off)** |
| **IRS MeF / E-File** | Authorized electronic filing transmission | EFIN, ERO agreement, MeF ATS certification, explicit human release gate | **NO-GO (hard-disabled)** |

## 2. Deployment, Verification & Rollback Sequence (Staging First)

1. **Snapshot & Backup:** Confirm PITR / logical backup of target staging database before any schema action.
2. **Migration Replay:** Execute approved proposals in strict `docs/development/migration-execution-order.json` DAG order; abort on first error (no partial silent skips).
3. **RLS & Function Privilege Audit:** Re-verify `0` unauthorized `anon`/`authenticated` writes and `0` unsafe `SECURITY DEFINER` search paths.
4. **Backend Health Probes:** Verify `/healthz` (`200`), `/api/health` (`200`), `/api/ready` (`200` only when DB+auth ready), foreign-origin `403`, `/api/cases` fail-closed where gated.
5. **Frontend Smoke & Auth Check:** Verify invitation-only signup, MFA challenge, document upload/quarantine, client isolation, and branding (`48/48`).
6. **Rollback Procedure:** Disable Railway durable feature flags → revert frontend/backend release tag → restore DB snapshot or execute verified non-destructive down migration. **Never** run destructive drops on tables holding authoritative facts.

## 3. 2025 & 2026 Tax-Rule Decision & Validation Register (Zero Invented Rates)

| Tax Domain | Rule Package Status | Required Authoritative Source | CPA Sign-Off | Enforcement Behavior |
| --- | --- | --- | --- | --- |
| Form 1040 (Individual) — 2025 & 2026 | Provisional architecture only | IRS Rev. Proc. inflation adjustments & Form 1040 instructions | **PENDING** | Blocked from final approval/filing until `cpaApproved === true` |
| Form 1065 (Partnership) — 2025 & 2026 | Provisional architecture only | IRS Form 1065 instructions, Schedule K-1 specs | **PENDING** | Provisional calculations only |
| Form 1120-S (S-Corp) — 2025 & 2026 | Provisional architecture only | IRS Form 1120-S instructions, reasonable comp guidance | **PENDING** | Provisional calculations only |
| IRC §274(n) Meals / §162(f) Penalties / §168 Depreciation (`A16`) | Legacy unapproved assumptions | Authoritative IRC + current IRS Pub. 463 / 946 / TCJA sunset status | **PENDING** | `A16BookToTaxBridgeView` explicitly warns *"not a CPA-certified tax position"* |
| Self-employment, Additional Medicare, NIIT, QBI (§199A) | Architecture prepared | Approved thresholds & golden test vectors signed by CPA | **PENDING** | Return readiness remains `BLOCKED` without approved rules |
| Section 7216 Disclosure & Consent | Draft notices present | Legal counsel review of taxpayer consent language | **PENDING** | Required before live AI data processing with real taxpayer data |
