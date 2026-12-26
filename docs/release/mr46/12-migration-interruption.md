# 12. Interrupted and simultaneous migrations

| Test, for each of the 137 migrations | Result |
| --- | --- |
| Connection lost before the end | 137 leave the database as it was |
| Half applied, then repeated | 127 end right, 10 stop with an error, 0 end wrong |
| **New:** started twice at the same moment | 137 of 137: applied once; the second start does nothing or stops with an error |
| **New:** while all tables are being read | 107 go through, 30 stop because a table is in use, 0 leave anything behind |
| Rollback scripts | 124 tested: 62 verified schema only, 62 verified reversible |

## What this means for staging

- Apply migrations **one person at a time**, each file in one transaction.
- Set a limit for waiting (`SET lock_timeout = '5s'`). Without it, a waiting migration also stops everyone who comes after it.
- 30 migrations need tables that nobody uses at that moment. Apply them in a maintenance window.

`migration-concurrency.csv` names them. Not tested: a hosted database.
