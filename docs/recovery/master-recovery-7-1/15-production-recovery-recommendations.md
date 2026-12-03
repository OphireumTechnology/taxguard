# TaxGuard AI — Master Recovery 7.1
## Deliverable 15: Controlled Git Integration & Production Recovery Recommendations

Generated: 2026-12-03T08:42:18.380Z
Reference Official Repository: `https://github.com/OphireumTechnology/taxguard`
Reference Pull Request: `#93` (`recovery/master-5.4-ci-restoration` @ `c9353372e9f46c2a1b8f4865f800d6f9b3aa20e9`)

### 1. Controlled Git Integration Posture (Phase 14)
- **No Git push, force-push, merge, Railway deployment, or production Supabase mutation was executed from this environment.**
- This workspace (`/app/applet`) contains no `.git` repository and only read-only HTTPS fetch access to GitHub.
- Maintainer integration workflow:
  1. Check out `recovery/master-5.4-ci-restoration` at `c9353372e9f46c2a1b8f4865f800d6f9b3aa20e9` in an authorized engineering workstation.
  2. Create a clean integration branch: `git checkout -b recovery/master-7.1-integration`.
  3. Review and apply `docs/recovery/master-recovery-7-1/01-source-reconciliation-patch.diff`, reconciling `src/server/db/database.ts`, `src/server/routes/clientRegistration.routes.ts`, `src/server/routes/vaultAndLedger.routes.ts`, and `src/server/app.ts` against PR #93's `productionApp.ts` and `clientOnboardingProvisioner.ts`.
  4. Copy `docs/proposed-migrations/20261203000000_master_recovery_7_1_reconciliation.sql` without altering any of the 14 existing `supabase/migrations/*.sql` or 108 `docs/proposed-migrations/*.sql` files.
  5. Run full CI (`npm run typecheck`, `npm run build`, `npm test`, `npm run test:db`, `npm run security:white-label`, Playwright browser suite) before requesting formal CPA/owner PR review.

### 2. Strict Acceptance Classification (Phase 15)
| Verification Layer | Status | Scope & Limitations |
|---|---|---|
| TypeScript & Production Build | **VERIFIED** | `tsc --noEmit` (0 errors), `vite build` + `esbuild server.ts -> build/server.cjs` passed. |
| Automated Regression Suites | **VERIFIED (LOCAL)** | 6 suites / 96 tests passed against real PostgreSQL engine via PGlite (in-memory & on-disk restart). PR #93's 257 additional suites must run in GitHub CI. |
| Compiled Runtime (`build/server.cjs`) | **VERIFIED (LOCAL)** | Verified `NODE_ENV=production`, `/api/health/live`, `/api/health/ready`, `401` diagnostics, `410` prod register, `403` prod login, `503` uncommissioned routes, `SIGTERM` exit 0. |
| Headless Browser Acceptance | **VERIFIED (LOCAL)** | Real Playwright Chromium verified desktop 1440x900, mobile 390x844, Destria branding, 0 page/console/5xx errors, 4 screenshots + trace zip. |
| Hosted Supabase Staging | **NOT VERIFIED / BLOCKED** | No hosted Supabase credentials in workspace. Required before staging sign-off. |
| Railway Production Deployment | **NOT VERIFIED / BLOCKED** | Not deployed; requires staging promotion and external provider commissioning. |
| Live External Providers & A39 | **INTENTIONALLY BLOCKED (503)** | Live IRS MeF, Stripe payments, QuickBooks/Xero writes, email dispatch, private LLM, and A39 remain fail-closed. |
