# 5. Credential security

**OPEN. Two exposed Google keys block staging and production.** We have no proof that they were revoked. We used, tested, changed and revoked nothing. This file names no value and no location; the owner has them in a restricted package.

| Question | Answer |
| --- | --- |
| GitHub alerts | 2 open |
| Current files, new commits, built website | No key found |
| Were the keys misused? | Not known. Only the owner of the Google project can see it |
| Limits of the keys | Not known to us |

## Prevention

| Protection | State |
| --- | --- |
| Scan of all files and of each new commit, also of values removed later | In every hosted check |
| Build refuses a secret in a setting for the website | **New** (D115) |
| One filter for text sent to AI, free text included | **New** (D112) |
| Keys only on the server; services without a key say "not configured" | Tested |
| Settings checked before the server starts | Tested |
| Errors and logs without secrets | Tested |

## What the owner has to do, for each key

1. Open Google Cloud, **APIs and Services**, **Credentials**. Find the key named in the restricted package.
2. Look at its use and the billing. Save what you cannot explain, without the value.
3. If something still uses it: make a new key first, for one service and one address, stored only at the host.
4. Delete the old key. Check after one hour that a request with it is refused.
5. Close the GitHub alert as "revoked".
6. Tell us the date and the name of the person, without the key. We repeat the scans.

- [ ] Key 1 revoked, use reviewed. Date and name: ____________
- [ ] Key 2 revoked, use reviewed. Date and name: ____________
