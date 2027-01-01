# 16. Migrations

**None is approved. None was applied to a hosted database.** 154 migrations: 14 of the base and 140 proposals.

| Proposal of MR50 | What it does |
| --- | --- |
| `20261227100000` | Documents of a case for the agents |
| `20261227110000` | Results and decisions of agents cannot be changed |
| `20261227115000` | Compares stored files of a case: 1 table, 4 functions |
| `20261227120000` | Four more checks of the diagnostics |

| Test, for each of the 154 migrations | Result |
| --- | --- |
| Connection lost before the end | 154 leave the database as it was |
| Half applied, then repeated | 144 end right, 10 stop with an error, 0 end wrong |
| Started twice at the same moment | 154 applied once |
| While all tables are being read | 123 go through, 31 stop because a table is in use |

How to apply and take back: `docs/production/MIGRATION-INSTRUCTIONS.md`.
