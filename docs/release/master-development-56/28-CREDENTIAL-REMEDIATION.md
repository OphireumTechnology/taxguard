# 28. The exposed Google keys

**OPEN. Highest priority. Blocks staging and production.** GitHub still shows 2 open alerts. We did not use, test, change or revoke the keys, and we name no value and no place.

## What the owner has to do

1. Open the Google Cloud project that owns the keys.
2. Look at the use of each key. Note anything unknown, with dates.
3. If something still needs a key, create a new one, limited to one service and one address, and put it into the settings of that service, never into the code.
4. Delete both old keys.
5. Check that the old keys are refused and that the service still works.
6. Close both alerts at GitHub with the reason "revoked".

Deleting them from the git history is not enough and is not needed first: the repository is public, so the keys count as known. Longer version: `../mr47/12-credential-incident.md`.
