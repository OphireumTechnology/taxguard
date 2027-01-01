# Plan for staging and the way back

**Nothing of this was carried out. Each step needs the written approval of the owner.**

| Step | What | Stop if |
| --- | --- | --- |
| 1 | Owner revokes the two Google keys and closes the alerts | A service still uses a key |
| 2 | Owner decides the official database (D13) | |
| 3 | Review and merge of the pull requests, oldest first | A check is not green on the exact commit |
| 4 | Create an empty staging database with invented data only | The address is the one of production |
| 5 | Backup, then restore it once into a second database | The copies differ |
| 6 | Apply the migrations in the order of `08-MIGRATIONS.csv` | One fails: stop, do not repair by hand |
| 7 | Deploy the exact tested commit | The build is not that commit |
| 8 | Sign-in with a second factor, one journey for each role, wrong person refused | Anything differs from the local result |
| 9 | Outside security test, CPA confirmation | Open critical or high finding |
| 10 | Owner decides about production | |

## Way back

| Situation | Way back |
| --- | --- |
| The new program has a fault | Deploy the commit before |
| A migration has a fault | 144 of 157 have a tested way back in `docs/proposed-migrations/rollback/`. For the others restore the backup of step 5 |
| An agent behaves wrongly | Emergency stop in the governance page; it refuses new work at once |
| Data was written wrongly | Keep the data, stop writing, restore into a second database and compare |

Email, payments, signing, filing and AI providers stay off through all ten steps.
