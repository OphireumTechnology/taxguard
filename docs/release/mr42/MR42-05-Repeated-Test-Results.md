# 5. Repeated test results (MR42)

**15 of 15 rounds passed**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-24T19:47:08 UTC on one local computer, with synthetic data.

Each round has a new server and a new database, because the test changes its case. Nine preparing tests build that case, so a round has ten tests.

| Round | Passed | Failed | Seconds | Started (UTC) |
| --- | --- | --- | --- | --- |
| 1 | 10 | 0 | 249 | 2026-12-24T19:26:02 |
| 2 | 10 | 0 | 240 | 2026-12-24T19:30:10 |
| 3 | 10 | 0 | 240 | 2026-12-24T19:34:11 |
| 4 | 10 | 0 | 240 | 2026-12-24T19:38:11 |
| 5 | 10 | 0 | 239 | 2026-12-24T19:42:10 |
| 6 | 10 | 0 | 249 | 2026-12-24T19:26:32 |
| 7 | 10 | 0 | 240 | 2026-12-24T19:30:41 |
| 8 | 10 | 0 | 240 | 2026-12-24T19:34:41 |
| 9 | 10 | 0 | 240 | 2026-12-24T19:38:40 |
| 10 | 10 | 0 | 238 | 2026-12-24T19:42:40 |
| 11 | 10 | 0 | 250 | 2026-12-24T19:27:02 |
| 12 | 10 | 0 | 240 | 2026-12-24T19:31:11 |
| 13 | 10 | 0 | 240 | 2026-12-24T19:35:12 |
| 14 | 10 | 0 | 239 | 2026-12-24T19:39:11 |
| 15 | 10 | 0 | 238 | 2026-12-24T19:43:10 |

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| form-mapping-15-1 | `node scripts/e2e/repeat-journey.mjs 5 "final/repeat-1.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates ` | 2026-12-24T19:26:02 | 1208 | 0 | – | – | – | Passed |
| form-mapping-15-2 | `node scripts/e2e/repeat-journey.mjs 5 "final/repeat-2.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates ` | 2026-12-24T19:26:32 | 1207 | 0 | – | – | – | Passed |
| form-mapping-15-3 | `node scripts/e2e/repeat-journey.mjs 5 "final/repeat-3.json" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "creates and activates ` | 2026-12-24T19:27:02 | 1207 | 0 | – | – | – | Passed |

| | |
| --- | --- |
| Expected | 15 of 15, without retries |
| Found | 15 of 15; 150 test runs passed, 0 failed, retries: 0 |
| Evidence | `TestResults/final/repeat-*.json` |
| Still open | None |
| Meaning for a release | The repair is proven locally and on GitHub |
| Next step | None |
