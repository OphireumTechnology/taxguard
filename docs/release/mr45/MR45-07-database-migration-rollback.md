# 7. Database changes and going back

**Certified on disposable local databases only.** Nothing was applied to a hosted database.

| Question | Result |
| --- | --- |
| Clean start, all 137 changes in order | Passed |
| Changes with a rehearsed way back | 124: 62 verified schema only, 62 verified reversible |
| Undo all, newest first, then apply again | Same structure each time, compared after every step |
| **Connection lost before the end (new)** | 137 of 137: the database was exactly as before |
| **Half applied by hand, then applied again (new)** | 127 end at the right structure. 10 stop with an error. None ends at a wrong structure |
| Functions, access rules, indexes, limits | Part of every comparison |
| Existing rows | Going back stops when it would delete rows |
| **Two practices after undoing and applying everything (new)** | Still separate |
| Unplanned differences | Found by the fingerprint check |
| Backup and restore | 198 tables and 9,328 rows |
| Loss of the server during work | 198 tables and 7,219 rows recovered |

## Rules that follow

1. **Apply each file in one transaction.** The 10 files that stop with an error after a half application are listed in `evidence/migration-interruption.json`; they are among the first changes, which use no "if it does not exist".
2. **The first 13 changes cannot be undone by a script.** They need a restored backup.
3. Going back also brings back the defect that the change repaired.

| Kind of way back | Meaning |
| --- | --- |
| Removes no stored record | Safe at any time |
| Refuses while records exist | Stops instead of deleting |
| Keeps history on purpose | Structure differs a little afterwards; listed in the test |

Tests: `migrationInterruption`, `rollbackRehearsal`, `rollbackDataSafety`, `schemaFingerprint`, `backupRestore`. Table: `migration-rollback-verification.csv`.
