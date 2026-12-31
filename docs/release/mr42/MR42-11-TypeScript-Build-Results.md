# 11. Type check and build (MR42)

**Both passed**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-24T19:49:33 UTC on one local computer, with synthetic data.

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| typecheck | `npx tsc --noEmit` | 2026-12-24T19:48:55 | 37 | 0 | – | – | – | Passed |
| build | `npm run build` | 2026-12-24T19:48:55 | 13 | 0 | – | – | – | Passed |
| secrets-build | `node scripts/staging/scan-secrets.mjs --dir dist` | 2026-12-24T19:49:31 | 1 | 0 | – | – | – | Passed |
| whitelabel | `npm run security:white-label` | 2026-12-24T19:49:32 | 1 | 0 | – | – | – | Passed |

| | |
| --- | --- |
| Expected | Exit code 0 |
| Found | As expected |
| Evidence | `TestResults/final/` |
| Still open | None |
| Meaning for a release | Local proof only; it does not replace staging |
| Next step | None |
