# Phase 00. Recovery point

| Point | Commit | Use |
| --- | --- | --- |
| Before this work (MR50, tested) | `6020d7dd`, with its reports `c0c60522` | Published in pull request 134 |
| This work, tested | `4f1d60602b15f1ba1005a68526c6ea74f392a384` | 31 commits after MR50 |

## Go back

1. Make a new branch at one of these commits: `git switch -c <new name> <commit>`. This changes no other branch.
2. Run `npm ci`, then the complete check.
3. The database: each new migration has a way back in `docs/proposed-migrations/rollback/`, or the restore of a backup where report 20 says so. No migration of this work was applied to a hosted database, so nothing has to be undone there.

Do not use `git reset --hard`, `git clean` or a forced push for this. Unfinished work of other people would be lost.
