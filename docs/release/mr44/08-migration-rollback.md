# 8. Migration and rollback report

| Check | Result |
| --- | --- |
| Migrations in the tested order | 137 |
| Rollback scripts rehearsed | 124: 62 verified schema only, 62 verified reversible |
| Backup and restore | 198 tables and 9,328 rows equal |
| Export and import, restart | 198 tables and 7,219 rows equal |
| Migrations applied to a hosted database | **None** |

## The new migration of MR43

`20261225100000_taxguard_draft_change_audit.sql` changes two functions so that they write a record. It changes no table and no data. The rollback puts the earlier functions back; records already written stay. Both were tested on a disposable database. MR44 adds no migration.

All proposals still need approval, a review by a database specialist and a rehearsal on staging.
