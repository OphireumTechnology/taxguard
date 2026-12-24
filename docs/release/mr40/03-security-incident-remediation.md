# 3. Security incident: two exposed Google keys (MR40)

**Status: open. It blocks staging and production.** Only the owner of the Google project can end it. Engineering revoked nothing and rewrote no history.

This public file names no values and no locations. Affected files, commits, services and the full procedure are in the restricted package held by the owner.

## What was checked

| Check | Result |
| --- | --- |
| Current files | No key |
| New commits of this branch | No key |
| Whole history of all branches | Only the known keys, and invented test passwords |
| Built website and server | No key |
| GitHub alerts | 2 open |
| Usage and billing of the keys | **Not checked. Only the owner can see them** |

## Order of work for the owner

1. Read the restricted package.
2. Check the usage and billing of both keys for calls you do not recognise.
3. Create new keys only for services still in use. Restrict each to one service and to your servers.
4. Enter the new keys in the secret store of the host, never in a file.
5. Revoke the old keys. Do this at once if step 2 shows misuse.
6. Close both GitHub alerts as revoked and record the date.

The incident is closed when both keys are refused by Google, both alerts are closed and the usage review is recorded. Removing the keys from history is optional after that: a revoked key is harmless.

## Prevention

| Measure | State |
| --- | --- |
| Scanner knows Google keys and the keys of the other providers we use | Added (D71). It never prints a value |
| Every pull request scans its new commits | Added to the hosted checks |
| Scan before each local commit | Ready: `npm run hooks:install`. Each developer switches it on |
| GitHub secret scanning and push protection | On |

## When a credential is missing

The production server starts, answers "not ready", and refuses every request that needs the credential. It never falls back to a made-up or public key. Tests: `production-boundary-smoke`, `production-dependency-smoke`, `mr33ProductionRefusals`.
