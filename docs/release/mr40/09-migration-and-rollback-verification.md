# 9. Migrations and rollback (MR40)

**MR40 adds no migration.** None of the existing proposals is approved or applied to a hosted database.

| Check | Result |
| --- | --- |
| Migrations applied in order to an empty database | 136, all applied |
| Rollback scripts rehearsed newest first, then applied again | 123 of 123. 62 verified schema only, 61 verified reversible |
| Scripts refuse to delete real rows | Proven at every guard (`rollbackDataSafety.db`) |
| Real backup tools (PostgreSQL 17) | 198 tables and 9,328 rows saved in 1.0 s, restored in 2.4 s, and equal. A physical copy of the running server was checked, started and equal |
| Logical export and restart | 198 tables and 7,219 rows equal; data survived a restart |

Each script is listed in `migration-rollback-verification.csv`.

## Pull request 127

Its rollback script protects its data, but writes the guard in a form that the safety test does not recognise. `patches/pr127-rollback-guard.patch` corrects this and the test that expects the older refusal code. It applies cleanly to `915bb7e7`. We did not push to that branch.

## Limits

- Core migrations before the first proposal have no rollback script. Going back needs a backup.
- Time and locks with real amounts of data are unknown.
- Restoring to a chosen moment depends on the hosting plan and was not rehearsed.
