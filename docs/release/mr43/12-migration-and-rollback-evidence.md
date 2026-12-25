# 12. Migration and rollback evidence (MR43)

Rehearsed on one computer with synthetic data. **Not rehearsed on a hosted database.**

| Check | Result |
| --- | --- |
| Migrations applied in order to an empty database | 137, all applied |
| Rollback scripts, newest first, then applied again | 124 of 124. 62 verified schema only, 62 verified reversible |
| Scripts refuse to delete real rows | Passed at every guard |
| Order, checksums, review bundle | Passed |
| Release candidate | Passed |

Each script: `migration-rollback-verification.csv`.

## Limits

- The core migrations before the first proposal have no rollback script. Going back needs a backup.
- Rolling back a repair brings the old defect back.
- Time and locks with real amounts of data are unknown.
