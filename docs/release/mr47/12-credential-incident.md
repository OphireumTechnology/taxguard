# 12. Exposed Google keys

**OPEN, highest priority. Blocks staging and production.** We did not use, test, change or revoke the keys. This file names no value and no place.

| Question | Answer |
| --- | --- |
| Open alerts at GitHub | 2 |
| Kind | Two Google API keys |
| Proof that they are revoked | **None** |
| In current files, new commits or the website | None found |
| In the history | Yes. Removing them there does not help; anyone may have a copy |
| Misused? | Not known. Only the owner can see the use |
| Other secrets found | None |

## What the owner must do, for each key

1. Google Cloud, **APIs and Services**, **Credentials**: find the key named in the restricted package.
2. If something needs it, make a new one first, limited to one service and one address.
3. Delete the old key. After one hour, check that it is refused.
4. Look at its use and costs since it was published.
5. Close the alert at GitHub as "revoked".

- [ ] Key 1 revoked. Date and name: ____________
- [ ] Key 2 revoked. Date and name: ____________
- [ ] Use reviewed, result written down
- [ ] Both alerts closed
