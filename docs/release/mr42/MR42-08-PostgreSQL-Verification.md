# 8. PostgreSQL verification (MR42)

**659 passed, 0 failed, 0 skipped**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T08:47:43 UTC on one local computer, with synthetic data.

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| db1 | `npx vitest run -c vitest.db.config.ts --shard=1/3` | 2026-12-25T08:38:17 | 427 | 0 | 179 | 0 | 0 | Passed |
| db2 | `npx vitest run -c vitest.db.config.ts --shard=2/3` | 2026-12-25T08:38:17 | 406 | 0 | 153 | 0 | 0 | Passed |
| db3 | `npx vitest run -c vitest.db.config.ts --shard=3/3` | 2026-12-25T08:38:17 | 491 | 0 | 168 | 0 | 0 | Passed |
| functions | `npx vitest run -c vitest.functions.config.ts` | 2026-12-25T08:46:29 | 75 | 0 | 159 | 0 | 0 | Passed |

| | |
| --- | --- |
| Expected | Row security on every table; no right for browser roles |
| Found | As expected; details in `docs/release/mr41/07-database-and-rpc-audit.md` |
| Evidence | `evidence/function-privileges.json`, `evidence/authorization-replay.json` |
| Still open | Hosted database not tested; D13 not decided |
| Meaning for a release | Local proof only; it does not replace staging |
| Next step | Decide D13 |
