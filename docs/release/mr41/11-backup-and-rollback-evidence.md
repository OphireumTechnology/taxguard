# 11. Backup and rollback evidence (MR41)

Rehearsed on one computer with synthetic data. **Not rehearsed on a hosted database.**

| Check | Result |
| --- | --- |
| Migrations applied in order to an empty database | 136, all applied |
| Rollback scripts, newest first, then applied again | 123 of 123. 62 verified schema only, 61 verified reversible |
| Scripts refuse to delete real rows | Passed at every guard |
| Backup with the PostgreSQL 17 tools | 198 tables and 9,328 rows saved in 0.6 s, restored in 2.2 s, and equal. A physical copy of the running server was checked, started and equal |
| Logical export and restart | 198 tables and 7,219 rows equal; data survived a restart |
| All database connections cut under load | 7 of 4,901 requests failed; the next answer came after 29 ms |

Each script: `migration-rollback-verification.csv`. Raw result: `evidence/backup-restore.json`.

## Limits

- The core migrations before the first proposal have no rollback script. Going back needs a backup.
- Restoring to a chosen moment depends on the hosting plan.
- Time and locks with real amounts of data are unknown.
