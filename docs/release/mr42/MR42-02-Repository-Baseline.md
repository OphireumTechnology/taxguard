# 2. Repository baseline (MR42)

**The branch, the pull request and the tested code are the same commit**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-24T19:48:55 UTC on one local computer, with synthetic data.

MR40 and MR41 numbers were compared with their logs: no difference. MR41's first two complete runs have no result, one because the computer was switched off, one because we stopped it. Neither is used here.

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| manifest | `node scripts/staging/migration-manifest.mjs` | 2026-12-24T19:48:55 | 0 | 0 | – | – | – | Passed |
| guard | `node scripts/integration-guard.mjs` | 2026-12-24T19:48:55 | 1 | 0 | – | – | – | Passed |
| trace | `node scripts/verify-local-traceability.mjs` | 2026-12-24T19:48:55 | 1 | 0 | – | – | – | Passed |

| | |
| --- | --- |
| Expected | No uncommitted change; no conflict with main |
| Found | As expected. 125 can be merged cleanly; 126 has conflicts; 127 has none. Two more pull requests touch this work: 124 and 128 (see report 3) |
| Evidence | `git status`, `git fetch`, `gh pr view` |
| Still open | 126 must take in 125 first |
| Meaning for a release | None by itself |
| Next step | Merge order 125, 126, 127 after review |
