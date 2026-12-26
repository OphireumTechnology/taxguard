# 11. Security incident status

**OPEN. It blocks staging and production.** We have no evidence that either Google key was revoked. Both GitHub alerts are open. They are not in the current files, new commits or the built website.

We tested, changed and revoked nothing. This file names no value and no location; the owner has them in a separate restricted package.

## What the owner has to do, for each of the two keys

1. Sign in to Google Cloud as the owner of the project named in the restricted package.
2. Open **APIs and Services**, then **Credentials**. Find the key by its creation date.
3. Open its metrics and the billing page. Save what you cannot explain, without the key value.
4. **If something still uses it:** create a new key first. Limit it to one service and to the address of the website or server. Store it only at the host.
5. **Revoke the old key:** delete it there.
6. **Check:** the key is no longer listed; a request with it is refused after one hour; the website still works.
7. Close the GitHub alert with the reason "revoked".
8. Send us the date and the name of the person, without the key. We then repeat the scans.

Removing old copies is a separate decision. It does not replace revoking them.
