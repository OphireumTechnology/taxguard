# 10. Browser regression (MR42)

**298 passed, 0 failed, 1 skipped**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T09:25:24 UTC on one local computer, with synthetic data.

The skipped test needs the development website and runs in `e2e-devonly`.

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| e2e-default | `E2E_PROFILES=default E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T08:49:45 | 2139 | 0 | 169 | 0 | 1 | Passed |
| e2e-provider | `E2E_PROFILES=provider E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T08:50:15 | 694 | 0 | 68 | 0 | 0 | Passed |
| e2e-superadmin | `E2E_PROFILES=superadmin E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T09:01:50 | 70 | 0 | 30 | 0 | 0 | Passed |
| e2e-audit | `E2E_PROFILES=audit E2E_BUILT_SITE=1 E2E_KEEP_LOG=1 npm run test:e2e` | 2026-12-25T09:03:00 | 343 | 0 | 21 | 0 | 0 | Passed |
| e2e-devonly | `E2E_PROFILES=default npm run test:e2e -- 15-phase12c-recovery` | 2026-12-25T08:48:58 | 47 | 0 | 10 | 0 | 0 | Passed |

| | |
| --- | --- |
| Expected | No failure and nothing blocked by the page policy |
| Found | As expected |
| Evidence | Logs on drive D; traces are kept for failures only |
| Still open | Other browsers than Chromium; people with a screen reader |
| Meaning for a release | Local proof only; it does not replace staging |
| Next step | None |
