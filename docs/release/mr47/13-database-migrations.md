# 13. Database migrations

**No migration is approved. None was applied to a hosted database.** Everything here ran on local, disposable databases.

| Test, for each of the 139 migrations | Result |
| --- | --- |
| Connection lost before the end | 139 leave the database as it was |
| Half applied, then repeated | 129 end right, 10 stop with an error, 0 end wrong |
| Started twice at the same moment | 139 applied once |
| While all tables are being read | 109 go through, 30 stop because a table is in use |
| **New:** the real files for applying, all in order | 139 applied, all 20 production routes answer "verified" |

## New in MR47

| Proposal | What it does |
| --- | --- |
| `20261226090000` | Internal notes once (D122). Changes two functions, no table |
| `20261226100000` | Reconciliation, research, conclusion once (D123). Changes three functions, no table |

**How to apply:** `docs/production/MIGRATION-INSTRUCTIONS.md`. The files refuse a wrong order, a second person at the same time, a missing approval, and give up after 5 seconds if a table is in use.

Not tested: a hosted database and the program `psql` itself.
