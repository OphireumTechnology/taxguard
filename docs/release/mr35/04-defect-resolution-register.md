# 4. Defect resolution register (MR35)

The cumulative register (D1–D37) is `docs/release/mr33/defect-register.md`. This file lists what MR35 found, how each item was classified, and the evidence.

| ID | Severity | Finding | Root cause | Resolution | Commit | Regression evidence |
| --- | --- | --- | --- | --- | --- | --- |
| D37 | Medium | Local password sign-in could be enabled in production by `TAXGUARD_ALLOW_LOCAL_AUTH=true` | `isLocalAuthAuthorized()` honoured the setting in production | Production always refuses. The staging validator refuses that setting, the diagnostics setting and the `TAXGUARD_BOOTSTRAP_*_PASS` settings | `956a95dc` | `src/tests/localAuthProductionRefusal.test.ts` (4 tests), `stagingEnvironmentValidator.test.ts` (4 new cases); 60/60 with `operationalBackend.db.http` |
| G-MON | Gap (closed) | Nothing alerted when an e-file transmission had no confirmed answer, or when a signature request stalled | No backlog query; the request time was not recorded | `integrationBacklog`, the `filing` health probe, three alert conditions, `signature_requested_at` | `2ade4e09` | `src/tests/operationalAlerts.test.ts` (first tests for the alert conditions and tracker); `mr34SignatureAndFiling.test.ts` backlog assertions; 15/15 |
| G-STG | Gap (closed) | The staging validator did not know the MR34 settings | MR34 added settings without validator rules | Rules for the rate limit store and key, integrations mode, and callback secret length and reuse | `2ade4e09` | `stagingEnvironmentValidator.test.ts` › "checks the MR34 rate limit and signature / e-file settings" |
| G-DIAG | Gap (closed) | A stalled staff sign-in in E2E left no evidence: the failure happens before `dumpOnFailure` applies | No diagnostics in `staffLogin` | `reportStalledPage` records the URL, timing, unfinished and failed requests (paths only), page errors and machine memory | `6ebd06c1` | It captured the root cause of E1 below |
| E1 | Environment (not a product defect) | Local E2E failures: round A run 2 (suite 07, 3 tests, 1 root cause) and run 3 (suite 15, 1 test). The same class as the MR34 staff sign-in timeouts | Edge failed to load a module with **`net::ERR_NO_BUFFER_SPACE`**: Windows socket buffer exhaustion. In run 3 it was `react.js` itself, so React never mounted (`rootChildren: 0`, empty page). In run 2 it was the lazy `ReviewerWorkspace.tsx` chunk, and the app correctly showed its "Application Update Available — Reload Portal" boundary. Free memory fell to 201–553 MB several times while the owner's other applications were open, and 429 sockets were in TIME_WAIT at idle. The Vite development server serves hundreds of unbundled modules per page | No product change: the app's handling of a failed chunk is correct. No retry was added to the tests, because a retry would hide the condition. Contexts close on every passing path, and each file closes its browser in `afterAll` (checked), so the suite does not leak them. Round B samples free memory, nonpaged pool and TIME_WAIT | — | Round A logs `scratchpad/logs/mr35-e2e-run{1,2,3}.log`; dumps in `D:\TaxGuard\Temp\taxguard-e2e-8NXU77` (run 2); the stalled-page JSON is in run 3's log. Hosted CI, on a clean runner, passed the default profile twice at `018a3250` |

## Classification of the four round A failures

| Run | Test | Expected or unexpected | Why |
| --- | --- | --- | --- |
| 2 | 07 › Form mapping | Unexpected (environment) | `ReviewerWorkspace.tsx` failed with `ERR_NO_BUFFER_SPACE` (dump `Case-Workflow-Form-mapping-…-1.txt`) |
| 2 | 07 › Draft return | Consequence | Depends on the mapping that the first test creates (`mapping?.stale` undefined) |
| 2 | 07 › accountant case detail | Consequence | Depends on the draft return (`versions.length` 0) |
| 3 | 15-phase13a › C7 commissioning | Unexpected (environment) | `react.js` failed with `ERR_NO_BUFFER_SPACE` before the sign-in form rendered |
