# 16. Backup and rollback verification (MR42)

**Rehearsed locally: passed**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-25T08:48:42 UTC on one local computer, with synthetic data.

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| backup | `npm run -s staging:backup:local` | 2026-12-25T08:47:43 | 30 | 0 | – | – | – | Passed |
| recovery | `npm run -s staging:recovery:local` | 2026-12-25T08:48:14 | 29 | 0 | – | – | – | Passed |
| relcand | `npm run staging:migration:release-candidate` | 2026-12-25T08:46:29 | 29 | 0 | – | – | – | Passed |

| | |
| --- | --- |
| Expected | Backup restores the same data; every rollback script works |
| Found | As expected |
| Evidence | `docs/release/mr41/11-backup-and-rollback-evidence.md` |
| Still open | Not rehearsed on a hosted database; the oldest migrations have no rollback script |
| Meaning for a release | Local proof only; it does not replace staging |
| Next step | Repeat on staging |
