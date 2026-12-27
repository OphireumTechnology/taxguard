# 23. Way back, backup and restore

| Check | Result |
| --- | --- |
| Scripts for the way back | 134 tested: 67 verified schema only, 67 verified reversible |
| Migrations without one | 13, the first ones: restore a backup |
| Backup and restore with PostgreSQL's own tools | 209 tables and 9,328 rows, equal |
| Recovery from exported data | 209 tables and 7,219 rows, equal |

Each file: `migration-rollback-verification.csv`. Missing: a backup of the hosted database, restored once.

Taking back the diagnostics deletes their runs and findings. Export them first.
