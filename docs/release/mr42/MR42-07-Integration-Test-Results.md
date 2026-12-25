# 7. Integration test results (MR42)

**The parts work together, also with pull requests 126 and 127**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T09:36:57 UTC on one local computer, with synthetic data.

## This branch with 126 and 127, in a local branch that was never pushed

Commit `56f015ce1a34691e5f58065bba9241ee8ccbd53b`. This check ran with the later MR43 code; the MR42 code alone was not checked together with 126 and 127.

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| typecheck | `npx tsc --noEmit` | 2026-12-25T11:48:03 | 34 | 0 | – | – | – | Passed |
| build | `npm run build` | 2026-12-25T11:48:03 | 12 | 0 | – | – | – | Passed |
| unit | `npx vitest run` | 2026-12-25T11:48:37 | 347 | 0 | 5060 | 0 | 0 | Passed |
| db1 | `npx vitest run -c vitest.db.config.ts --shard=1/3` | 2026-12-25T11:48:37 | 472 | 0 | 186 | 0 | 0 | Passed |
| db2 | `npx vitest run -c vitest.db.config.ts --shard=2/3` | 2026-12-25T11:48:37 | 451 | 0 | 149 | 0 | 0 | Passed |
| db3 | `npx vitest run -c vitest.db.config.ts --shard=3/3` | 2026-12-25T11:48:37 | 537 | 0 | 173 | 0 | 0 | Passed |
| functions | `npx vitest run -c vitest.functions.config.ts` | 2026-12-25T11:57:34 | 125 | 0 | 223 | 0 | 0 | Passed |
| e2e-default | `E2E_PROFILES=default E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T11:59:39 | 2157 | 0 | 175 | 0 | 1 | Passed |
| e2e-provider | `E2E_PROFILES=provider E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T12:00:09 | 675 | 0 | 68 | 0 | 0 | Passed |
| e2e-superadmin | `E2E_PROFILES=superadmin E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T12:11:24 | 65 | 0 | 30 | 0 | 0 | Passed |
| e2e-audit | `E2E_PROFILES=audit E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T12:12:29 | 360 | 0 | 21 | 0 | 0 | Passed |

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| authorization | `npm run test:db:authorization -- "final/authz"` | 2026-12-25T09:25:24 | 692 | 0 | – | – | – | Passed |
| races | `node scripts/release/race-report.mjs "final/race" "final/race.json"` | 2026-12-25T09:36:57 | 1 | 1 | – | – | – | **Failed** |
| load | `npm run -s test:load -- "final/load.json"` | 2026-12-24T19:47:09 | 82 | 0 | – | – | – | Passed |
| security | `npm run -s test:security -- "final/security.json"` | 2026-12-24T19:48:31 | 23 | 0 | – | – | – | Passed |
| boundary | `node scripts/production-boundary-smoke.mjs` | 2026-12-24T19:49:32 | 7 | 0 | – | – | – | Passed |
| dependency | `node scripts/production-dependency-smoke.mjs` | 2026-12-24T19:49:32 | 14 | 0 | – | – | – | Passed |

| | |
| --- | --- |
| Expected | No failure; no request answered to a person without the right |
| Found | As expected. In the final run the report about simultaneous use **failed**: 22 production functions are called only in the browser suites, and the new command collected no evidence there. No function showed a conflict. The command was repaired in MR43 (D98), where the check covers them. |
| Evidence | `docs/release/mr41/evidence/` |
| Still open | Real providers |
| Meaning for a release | Integration readiness: NOT READY |
| Next step | Provider test accounts |
