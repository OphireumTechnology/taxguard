# 14. Way back, backup and restore

| Check | Result |
| --- | --- |
| Scripts for the way back | 126 tested: 62 verified schema only, 64 verified reversible |
| Migrations without one | 13, the first ones: restore a backup |
| **New:** the real files, all back and forwards again | Passed |
| Way back that would delete newer data | Refused by the script |
| Backup and restore with PostgreSQL's own tools | 198 tables and 9,328 rows, equal |
| Recovery from exported data | 198 tables and 7,219 rows, equal |

Each file: `migration-rollback-verification.csv`. "Schema only" means that the script removes tables, so there was no older data to compare.

## Missing before staging

- [ ] Backup of the hosted database, restored once as a test
- [ ] Longest accepted loss of data and time. **The owner decides**
- [ ] A named person who decides about a way back
