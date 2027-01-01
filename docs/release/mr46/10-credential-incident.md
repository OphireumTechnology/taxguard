# 10. Exposed Google keys

**OPEN, highest priority. Blocks staging and production.** Two Google keys were published in the past. We have no proof that they were revoked. We did not use, test, change or revoke them. This file names no value and no place.

| Question | Answer |
| --- | --- |
| GitHub alerts | 2 open |
| Kind | Two Google API keys |
| Services | Those that the keys allow. Only the owner of the Google project can see this |
| In current files, new commits or the built website | None found |
| In the history | Yes. Anyone may have copied them, so removing them from the history does not help. Only revoking does |
| Misused? | Not known |

## Inventory of other secrets

The scan of all files, of each new commit and of the built website found nothing. No Supabase, OpenAI, GitHub or payment key was found.

## Replace and revoke, for each key

1. Google Cloud, **APIs and Services**, **Credentials**: find the key named in the restricted package.
2. If something still uses it, make a new key first. Limit it to one service and one address, and store it only at the host.
3. Delete the old key.
4. After one hour, check that a request with it is refused.
5. Close the GitHub alert as "revoked".

## Look at the use

- [ ] Requests of each key by day and service, since it was published
- [ ] Unknown addresses or countries
- [ ] Costs without an explanation
- [ ] New keys, service accounts or members of the project

## Close the incident

- [ ] Key 1 revoked. Date and name: ____________
- [ ] Key 2 revoked. Date and name: ____________
- [ ] Use reviewed, result written down
- [ ] Both GitHub alerts closed
- [ ] Scans repeated by us
