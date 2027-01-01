# 22. Way back, backup and restore

| Check | Result |
| --- | --- |
| Scripts for the way back | 132 tested: 66 verified schema only, 66 verified reversible |
| Migrations without one | 13, the first ones: restore a backup |
| Backup and restore with PostgreSQL's own tools | 206 tables and 9,328 rows, equal |
| Recovery from exported data | 206 tables and 7,219 rows, equal |

Each file: `migration-rollback-verification.csv`. Missing: a backup of the hosted database, restored once.
