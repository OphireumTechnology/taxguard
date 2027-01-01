# 12. Interrupted migrations

| Test, for each of the 145 migrations | Result |
| --- | --- |
| Connection lost before the end | 145 leave the database as it was |
| Half applied, then repeated | 135 end right, 10 stop with an error, 0 end wrong |
| Started twice at the same moment | 145 applied once |
| While all tables are being read | 114 go through, 31 stop because a table is in use |

How to apply: `docs/production/MIGRATION-INSTRUCTIONS.md`. Not tested: a hosted database.
