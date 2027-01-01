# 14. Credential incident (MR42)

**OPEN and BLOCKED: only the owner can revoke the two Google keys**

Commit `809b6a52a4f04f36e943ae5be5b84882918739a3`, checked until 2026-12-24T19:49:34 UTC on one local computer, with synthetic data.

No value and no location is written here.

**New keys, if needed:** one key for each service, limited to that service and to the server's address, kept only in the secret store of the host, never in the repository.

**After the change:** both old keys must be refused by Google, both alerts closed as revoked, the scans in this report repeated, and the usage since the exposure reviewed.

## Commands and results

| Suite | Command | Started (UTC) | Seconds | Exit code | Passed | Failed | Skipped | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| secrets | `npm run security:secrets` | 2026-12-24T19:48:55 | 3 | 0 | – | – | – | Passed |
| secrets-commits | `node scripts/staging/scan-secrets.mjs --range origin/main..HEAD` | 2026-12-24T19:49:31 | 2 | 0 | – | – | – | Passed |
| secrets-build | `node scripts/staging/scan-secrets.mjs --dir dist` | 2026-12-24T19:49:31 | 1 | 0 | – | – | – | Passed |

| | |
| --- | --- |
| Expected | Both keys revoked, alerts closed |
| Found | 2 alerts open. GitHub marks both keys as publicly leaked. No key in current files, new commits or the build |
| Evidence | GitHub alerts; restricted package of the owner |
| Still open | Whether the keys were used by others is unknown |
| Meaning for a release | Blocks staging and production |
| Next step | Steps in `docs/release/mr41/04-credential-incident-status.md` |
