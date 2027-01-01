# 2. Rollback readiness

**Every migration proposal now has a rollback script, rehearsed on a disposable local database.** Before MR37 only 9 of 116 had one. None has been run on a hosted database.

| | Count |
| --- | --- |
| Generated from the real schema difference | 108: 107 proposals and the one core migration that runs between them |
| Written by hand earlier, unchanged | 9 |
| **Steps covered** | **117** |

## What the rehearsal proves

`src/tests-db/rollbackRehearsal.db.test.ts` is part of the normal database suite:

1. It undoes all 117 steps, newest first, and compares the schema after each one with the schema before that migration. Tables, columns, rules, indexes, functions, triggers, policies, server privileges and seeded rows must match.
2. It applies all 117 again and ends at the same schema.
3. It undoes them again with exactly the files an operator would run.
4. It shows that a script refuses to run when it would delete a real row, and then changes nothing.
5. It fails when a migration changes and its rollback was not regenerated (`npx tsx scripts/staging/build-rollbacks.ts`).

## Safety rules in the generated scripts

- Each runs in one transaction, so it completes or changes nothing.
- It stops with `ROLLBACK_REFUSED_DATA_PRESENT` if a table or column it would remove holds real data. Then restore the backup instead.
- It never gives browser roles access back and never turns row level security off.
- It never lowers the client number counter, so no number is issued twice.

Three hand-written scripts keep history or server access on purpose. The test pins what each one keeps.

## Limits

- A rollback restores the earlier function definitions, including any defect the migration had fixed.
- The rehearsal ran on a database built from this repository with almost no rows. A hosted database can differ and can hold old rows, so rehearse on a staging copy before relying on a script.
- The 13 core migrations before the first proposal have no rollback. Undoing those means restoring a backup.
