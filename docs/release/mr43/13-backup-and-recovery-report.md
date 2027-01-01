# 13. Backup and recovery report (MR43)

**Rehearsed locally: passed. Not rehearsed on a hosted database.**

| Check | Result |
| --- | --- |
| Backup with the PostgreSQL 17 tools | 198 tables and 9,328 rows saved in 0.7 s, restored in 3.5 s, and equal. A physical copy of the running server was checked, started and equal |
| Logical export and restart | 198 tables and 7,219 rows equal; data survived a restart |
| All database connections cut under load | 6 of 3,188 requests failed; the next answer came after 331 ms |

## Unknown until staging exists

- How long a restore takes with real amounts of data.
- How far back the hosting plan can restore. This decides how much work could be lost.
- Uploaded files: they are stored outside the database and need their own backup.

Before staging opens, the owner should set two limits: how long a restore may take, and how much work may be lost.

Raw result: `evidence/backup-restore.json`.
