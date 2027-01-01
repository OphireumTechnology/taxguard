# Ready for a hosted system?

**Staging: NO-GO. Production: NO-GO.**

| Service | Our side | Missing |
| --- | --- | --- |
| Hosted database | 160 migrations tested locally | D13, approval, an empty staging project |
| Sign-in | Tested with a stand-in | Hosted test project |
| File storage | Tested with a stand-in | Bucket and keys |
| Virus check | Files stay locked without one | Provider |
| Text recognition | Tested with a stand-in | Provider; proposals still need a person |
| Email and text messages | Tested with a stand-in; off | Provider and consent policy |
| Payments | Only signed messages count; off | Provider account |
| Signature | Interface only; off | Provider |
| Filing with the IRS | Interface only; off | IRS permission and a transmitter |
| AI provider | Gateway with limits and emergency stop; off | Contract and budget |
| Monitoring | Local | Hosted service |

Nothing was created, bought, connected or deployed in this round.

## Order for staging, after approval

1. Owner revokes the two keys.
2. Owner decides D13.
3. Pull requests are reviewed and merged, oldest first.
4. An empty staging database with invented data only.
5. Backup, and one restore into a second database.
6. Migrations in order. Stop at the first failure.
7. Deploy exactly the tested commit.
8. One journey for each role, and a wrong person who is refused.
9. Outside security test and confirmation by a CPA.
