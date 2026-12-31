# 37. Backup and restore

| Check | Result |
| --- | --- |
| Backup and restore with PostgreSQL's own tools | 212 tables, 9,328 rows, equal |
| Copy of the whole database folder | Equal |
| Restore from exported data | 212 tables, 7,219 rows, equal |
| Backup of the hosted database, restored once | **Never done.** Needed before production |

Recovery point of the program: the tested commit, and MR50 at `c0c60522`.
