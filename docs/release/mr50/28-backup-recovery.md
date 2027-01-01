# 28. Way back, backup and restore

| Check | Result |
| --- | --- |
| Scripts for the way back | 141 tested: 68 verified schema only, 73 verified reversible |
| Migrations without one | 13, the first ones: restore a backup |
| Backup and restore with PostgreSQL's own tools | 210 tables and 9,328 rows, equal |
| Recovery from exported data | 210 tables and 7,219 rows, equal |

Each file: `migration-rollback-verification.csv`. Missing: a backup of the hosted database, restored once.

Taking back the diagnostics deletes their runs and findings. Export them first.

Taking back the byte checks or the protection of agent history deletes no document and no result, but the kept comparisons go. Export them first.
