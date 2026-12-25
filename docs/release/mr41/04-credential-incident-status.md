# 4. Credential incident status (MR41)

**Status: OPEN. It blocks staging and production.**

| Question | Answer on 25 December 2026 |
| --- | --- |
| Are the two Google keys still public in the Git history? | Yes |
| Is there evidence that they were revoked or replaced? | **No. None was given to us** |
| GitHub alerts | 2 open |
| Current files, new commits, built website and server | No key |
| Does the scanner find this kind of key? | Yes, since MR40 |
| Was the use of the keys reviewed? | Not known. Only the owner can see it |

We revoked nothing, tested no key and rewrote no history. This file names no values and no locations; the restricted package held by the owner does.

## To close the incident

1. Review the usage and billing of both keys.
2. Create new keys only where needed, limited to one service each.
3. Revoke both old keys.
4. Close both GitHub alerts as revoked.
5. Send us the date and who did it, without any key value.

Closed by: ____________ Date: ____________
