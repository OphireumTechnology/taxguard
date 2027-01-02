# Security

Our own check, **not** an independent security test. That one is still missing (R6).

| Check | Result |
| --- | --- |
| Requests sent again as a wrong person | 22,176 to 334 functions; wrongly answered: 0 |
| Access of every function that names a person | Scoped to a case, or listed with a reviewed reason |
| Secrets in files, website and new commits | None found (patterns with high confidence) |
| Known holes of high severity in used packages | None |
| Server without stored data outside development | Refused, as it should be |
| MFA reset while several workers run | One job is done once; a late worker is refused (`MFA_JOB_FENCE_LOST`) |
| Two exposed Google keys | **Open.** No value and no place is named here |

## Keys: what the owner must do

| Step | What | Done |
| --- | --- | --- |
| 1 | Open the restricted package with the two alerts | No |
| 2 | Create new keys with a limit to the needed services and addresses | No |
| 3 | Put the new keys into the secret store, never into a file of the repository | No |
| 4 | Revoke both old keys | No |
| 5 | Review usage and costs since the keys were exposed | No |
| 6 | Close both alerts as revoked | No |
| 7 | Turn on the search for secrets and for weak packages in the repository settings (R10) | No |

Removing a key from the files does not help: the history of a public repository keeps it. Only revoking helps.
