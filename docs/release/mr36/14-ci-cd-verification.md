# 14. CI/CD and verification (MR36)

## Local verification

Commit `08fbc12d655f71782797cc96b0e9912e729c3266`, Windows 11, Node 22, Edge. Browser suites ran one after another. Total 71 minutes of commands.

| Check | Command | Exit | Seconds | Tests |
| --- | --- | --- | --- | --- |
| manifest | `node scripts/staging/migration-manifest.mjs` | 0 | 0 | – |
| trace | `node scripts/verify-local-traceability.mjs` | 0 | 1 | – |
| branding | `node scripts/verify-branding.mjs` | 0 | 2 | – |
| audit | `npm audit --audit-level=high` | 0 | 3 | – |
| secrets | `npm run security:secrets` | 0 | 3 | – |
| typecheck | `npx tsc --noEmit` | 0 | 40 | – |
| build | `npm run build` | 0 | 12 | – |
| guard | `node scripts/integration-guard.mjs` | 0 | 1 | – |
| whitelabel | `npm run security:white-label` | 0 | 1 | – |
| boundary | `node scripts/production-boundary-smoke.mjs` | 0 | 5 | – |
| unit | `npx vitest run` | 0 | 276 | 4426 passed / 1 skipped (4427) |
| relcand | `npm run staging:migration:release-candidate` | 0 | 22 | – |
| db2 | `npx vitest run -c vitest.db.config.ts --shard=2/2` | 0 | 486 | 219 passed (219) |
| db1 | `npx vitest run -c vitest.db.config.ts --shard=1/2` | 0 | 504 | 230 passed (230) |
| e2e-superadmin | `env E2E_PROFILES=superadmin npm run test:e2e` | 0 | 46 | 30 passed (30) |
| e2e-default | `env E2E_PROFILES=default npm run test:e2e` | 0 | 1930 | 157 passed (157) |
| e2e-provider | `env E2E_PROFILES=provider npm run test:e2e` | 0 | 683 | 68 passed (68) |
| e2e-audit | `env E2E_PROFILES=audit npm run test:e2e` | 0 | 252 | 19 passed (19) |
| workforce | `env TAXGUARD_TEST_CHROMIUM=C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe npx --no-install vitest run workforceBrowser` | 0 | 15 | 1 passed (1) |

- **Lint** is `tsc --noEmit` in this repository, so the typecheck row covers both.
- **Skipped:** 1 unit test, the workforce browser test. It ran separately (last row).
- Concurrency, idempotency and access-control tests are part of the unit and database suites.
- An earlier full run on `5aca5848` also passed. It was repeated because D40 and O2 changed the code afterwards.
- Later commits change only documents. Logs are in `D:/TaxGuard/Temp/claude/s/401316495034/scratchpad/verify` on the test machine; that folder is temporary.

## Hosted CI

| Commit | Result |
| --- | --- |
| `1d172997` (MR35) | All checks passed (runs 50931502277 and 50931495177) |
| MR36 | Runs after the push. Read the result on pull request 125; it is not claimed here |

New jobs: browser matrix (default, provider, audit, superadmin), workforce browser, database function coverage, migration integrity, security boundaries. Diagnostics from failed browser runs are uploaded. Every existing check stays in place.

## Warnings

| Warning | Finding |
| --- | --- |
| Node 20 actions | Main CI now uses `checkout@v5` and `setup-node@v5`. `deploy-pages.yml` and `aistudio-reconcile.yml` still use older versions: they are manual, a contract test pins them, and they cannot be checked without deploying or touching main. GitHub already runs them on Node 24 |
| `url.parse()` (DEP0169), `punycode` (DEP0040) | Seen in the hosted logs. The application does not call `url.parse()`; both come from tooling. Not traced to one package |
| Supabase Preview skipped | The external Supabase integration is not set up for this repository. Not a failed check |

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 11.01 | Portal route audit job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.02 | Workforce browser job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.03 | Super administrator job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.04 | Production function coverage job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.05 | Migration integrity job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.06 | Security boundaries job | IMPLEMENTED BUT UNVERIFIED | Defined; first hosted run follows the push |
| 11.07 | Node 20 deprecation | PARTIALLY IMPLEMENTED | Main CI upgraded; two manual workflows left (report 14) |
| 11.08 | Dependency deprecation warnings investigated | PARTIALLY IMPLEMENTED | `punycode` and `url.parse()` come from tooling; source not traced to one package |
| 11.09 | Redacted diagnostics kept | IMPLEMENTED BUT UNVERIFIED | Upload step added; first hosted run follows |
| 11.10 | Skipped Supabase Preview explained | COMPLETE AND VERIFIED | External integration not configured |
| 11.11 | No automatic merge or deploy | COMPLETE AND VERIFIED | Contract test |
