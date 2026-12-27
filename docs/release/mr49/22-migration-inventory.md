# 22. Migrations

**None is approved. None was applied to a hosted database.** 147 migrations: 14 of the base and 133 proposals.

| Proposal of MR49 | What it does |
| --- | --- |
| `20261226160000` | Diagnostics: 3 tables, 6 functions for the server |
| `20261226170000` | Compares a stored document with its checksum: 1 function |

| Test, for each of the 147 migrations | Result |
| --- | --- |
| Connection lost before the end | 147 leave the database as it was |
| Half applied, then repeated | 137 end right, 10 stop with an error, 0 end wrong |
| Started twice at the same moment | 147 applied once |

**Order matters:** the document pages stay closed until `20261226170000` is applied. How to apply: `docs/production/MIGRATION-INSTRUCTIONS.md`.
