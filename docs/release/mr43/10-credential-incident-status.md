# 10. Credential incident status (MR43)

**OPEN. It blocks staging and production.**

| Question | Answer on 25 December 2026 |
| --- | --- |
| GitHub alerts | 2 open |
| Evidence that the two keys were revoked or replaced | **None was given to us** |
| Are they still public in the Git history? | Yes |
| Current files, new commits, built website and server | No key |
| Was the use of the keys reviewed? | Not known. Only the owner can see it |

We revoked nothing, tested no key and rewrote no history. This file names no values and no locations; the restricted package held by the owner does.

## To close the incident

1. Review the usage and billing of both keys.
2. Create new keys only where needed: one for each service, limited to that service and to the server's address, stored only at the host.
3. Revoke both old keys and check that Google refuses them.
4. Close both GitHub alerts as revoked.
5. Send us the date and who did it, without any key value. We then repeat the scans.

Closed by: ____________ Date: ____________
