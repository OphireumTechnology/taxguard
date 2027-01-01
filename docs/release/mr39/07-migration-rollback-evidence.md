# 7. Migration and rollback evidence (MR39)

| Check | Result |
| --- | --- |
| Migrations applied in order to an empty database | 136, all applied |
| Rollback scripts | 123: 114 generated, 9 written by hand |
| Rehearsed newest first, then applied again | 123 of 123: 61 fully reversible, 62 in structure only, 0 with a stated limit |
| Scripts refuse to delete real rows | Proven at every guard (`rollbackDataSafety.db`) |
| Backup and restore with real tools | 198 tables and 9,328 rows backed up in 0.7 s and restored in 2.7 s. Rows, functions, rights and sign-in data matched, and the newest migration could be applied again. A physical copy of the running server took 9.4 s; its files were verified, it started on its own in 1.5 s, and it was identical. |

## New proposals

| Proposal | What it does | Rollback |
| --- | --- | --- |
| `20261224130000` | Stored report versions | Refuses while a stored report exists |
| `20261224140000` | Identical tax drafts at once are stored once | Restores the earlier functions |
| `20261224150000` | Identical bank imports at once are marked as duplicates | Restores the earlier function |

**None is approved or applied anywhere.**

## Limits

- Core migrations before the first proposal have no rollback script; going back needs a backup.
- Both backups were taken from a small local server. Restoring to a chosen moment from archived logs was not rehearsed; that depends on the hosting plan.
- The rehearsal used synthetic rows. Time and locks on real amounts of data are unknown.
- The PostgreSQL 17 tools came from the EnterpriseDB download page. The archive has no digital signature; its SHA-256 is in `evidence/backup-restore.json`.
