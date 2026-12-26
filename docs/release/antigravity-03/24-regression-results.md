# 24 — Regression & Verification Results

| Suite / Check | Commit Tested | Exit | Passed | Failed | Skipped | Notes |
|---|---|---|---|---|---|---|
| `npm run typecheck` | Integration head (incl. `AG-D012`, `AG-D013`) | 0 | PASS | 0 | 0 | 0 TypeScript errors |
| `npm run build` | Integration head | 0 | PASS | 0 | 0 | `vite build` + `esbuild server.cjs` (3.0 MB) |
| `npx vitest run src/tests/auditRepairMr46.test.ts` | Integration head | 0 | **12** | 0 | 0 | Covers `AG-D001`–`AG-D013` |
| `npm run smoke:production-boundary` | Integration head | 0 | PASS | 0 | 0 | All case-variant, CORS, `/api`, `/webhooks`, `/taxguard` fail-closed checks |
| `npm run security:white-label` | Integration head | 0 | 107 files | 0 | 0 | 0 findings |
| `node scripts/verify-branding.mjs` | Integration head | 0 | **48** | 0 | 0 | All 48 branding checks passed |
| `node scripts/verify-local-traceability.mjs` | Integration head (after regen) | 0 | PASS | 0 | 0 | 230 reqs, 61 agents, 18 stages (`browserAcceptance: NOT VERIFIED`) |
| `npm run staging:manifest` | Integration head | 0 | PASS | 0 | 0 | Offline manifest verified |
| `node scripts/staging/migration-review-bundle.mjs` | Integration head | 0 | 139 files | 0 | 0 | `REVIEW_ONLY`, `externalApplication: false` |
| `npm run test:db:functions` | Integration head | 0 | **223** (22 files) | 0 | 0 | 144.14s, real disposable PostgreSQL |
| `E2E_PROFILES=superadmin,audit npm run test:e2e` | Integration head | 0 | **51** (4 files) | 0 | 0 | `superadmin`: 30/30 (`47s`); `audit`: 21/21 (`424s`) via local Edge |
| `npm test -- --run --maxWorkers=2` | `8cf06950` (prior checkpoint) | 0 | **5,168** (259 files) | 0 | 1 | Full suite re-run on hosted CI for final pushed commit |
| `npm run test:db` | `8cf06950` (prior checkpoint) | 0 | **586** (96 files) | 0 | 0 | Re-run on hosted CI for final pushed commit |
| `node scripts/production-dependency-smoke.mjs` | `8cf06950` (prior checkpoint) | 0 | PASS | 0 | 0 | 109 prod packages, 0 vulnerabilities |
| `npm run staging:migration:release-candidate` | `b633a7a2` baseline | 0 | PASS | 0 | 0 | 139 entries, 43 replay-safe proposals, 0 missing RLS, 0 unpinned `SECURITY DEFINER`, 13 `NOT VALID` |
| `npm run staging:recovery:local` | `b633a7a2` baseline | 0 | PASS | 0 | 0 | 198 tables, 7,219 rows |
| `E2E_PROFILES=default,provider` | Pending | — | — | — | — | Scheduled on draft PR GitHub Actions |

Machine-readable summary: [test-results.json](test-results.json).
