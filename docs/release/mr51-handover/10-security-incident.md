# 10. Security incident

**Open.** Two Google keys were exposed. Their owner has not confirmed that they are revoked (R1, highest priority).

| What | State |
| --- | --- |
| Values or places in reports | Not written down |
| Tested, used, changed or revoked by us | No |
| Search for secrets before every commit | Clean |
| Next step | The owner revokes both keys in the Google console, checks their use and confirms it |

Removing a key from the code does not end the danger. Only revoking it does.
