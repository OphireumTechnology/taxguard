# 8. Rollback and disaster recovery

**Rehearsed on disposable local databases only.** Hosted backups, point-in-time recovery and document storage are untested. Details: `docs/development/backup-restore-runbook.md`.

| Event | First step | Then | Who decides |
| --- | --- | --- | --- |
| Bad release | Deploy the previous commit. Railway can roll back to its last build | Check `/api/health`, then run the smoke test | Owner |
| Bad route | Remove it from `TAXGUARD_PRODUCTION_ROUTE_CUTOVER` and restart | The route answers 503 or 404 again | Owner |
| Bad migration, no new data | Run its rollback script, newest first | Compare the schema fingerprint | Owner |
| Bad migration, new data written | Stop writes. The script refuses when it would delete rows | Restore the backup; later data is lost | Owner |
| Lost or damaged database | Stop the API | Restore into a new project, compare counts and checksums, then switch | Owner |
| Lost documents | Restore the bucket copy | Compare each file's SHA-256 with the database | Owner |
| Stolen staff account | End the member's sessions, then suspend | MFA recovery with two administrators | Administrator |
| Leaked key | Follow `04-owner-credential-actions.md` | | Owner |
| Wrong payment data | Unset `STRIPE_WEBHOOK_SECRET`; events stop | Use the reconciliation list; the provider repeats missed events | Owner |
| AI fault | Use the kill switch | | Administrator |

## Evidence

| Check | Command | Result |
| --- | --- | --- |
| Every rollback script, forward, back and forward again | `src/tests-db/rollbackRehearsal.db.test.ts` | 120 of 120 passed |
| Scripts refuse to delete real rows | `src/tests-db/rollbackDataSafety.db.test.ts` | Passed |
| Backup, restart and restore | `npm run staging:recovery:local` | Passed: 197 tables, 7,219 synthetic rows |
| Physical backup tools | `npm run staging:backup:local` | **Not run:** needs PostgreSQL 17 tools; this computer has 18 |

## Still to do before production

1. Turn on daily backups and, if the plan has it, point-in-time recovery.
2. Copy the document bucket to separate storage on a schedule.
3. Restore once from a hosted backup, on staging.
4. The owner approves recovery times; the runbook proposes some.
