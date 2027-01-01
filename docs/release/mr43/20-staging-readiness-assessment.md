# 20. Staging readiness assessment (MR43)

**NO-GO.** Staging does not exist. What can be prepared without it is ready.

| Gate | Name | Status | Evidence or reason |
| --- | --- | --- | --- |
| G01 | Repository baseline | PASS | Clean tree at the tested commit |
| G02 | No unresolved critical development defects | PASS | 58 of 58 registered defects fixed |
| G03 | Type checking | PASS | npx tsc --noEmit |
| G04 | Production build | PASS | npm run build and boundary check |
| G05 | Automated tests | NOT PASSED | 05-automated-test-evidence.md |
| G06 | Database dependencies | PASS | schemaReconciliation.db.test.ts |
| G07 | RPC contracts | PASS | 284 of 284 production functions exist; coverage and replay |
| G08 | RLS tests | PASS | Isolation and privilege suites on local PostgreSQL |
| G09 | Portal workflows | PASS | Every menu entry and tab opened; browser suites on the built website; local only |
| G10 | AI governance tests | PASS | Agents stay uncommissioned and refused |
| G11 | Provider adapters | PASS | Stand-in providers only |
| G12 | Migration and recovery evidence | PASS | 12-migration-and-rollback-evidence.md, 13-backup-and-recovery-report.md |
| G13 | Staging configuration documented | PASS | 20-staging-readiness-assessment.md and the MR39 runbook |
| G14 | Security controls | BLOCKED | Two exposed Google keys are not revoked (R1) |
| G15 | Staging authorization obtained | BLOCKED | Owner |

## Package

| Part | State | Where |
| --- | --- | --- |
| Separate project, database and secrets | Described; nothing created | `docs/release/mr39/14-staging-deployment-recovery-runbook.md` |
| Database architecture | **Waits for D13**; we recommend Supabase | `docs/release/mr40/04-database-architecture-decision.md` |
| Migration plan | 137 migrations in tested order, in reviewable batches | `docs/development/staging-migration-review.json` |
| Settings | Complete list, checked before the start | `.env.example`, `scripts/staging/check-staging-config.ts`, runbook |
| Secrets | Stored only at the host; new ones for staging | Report 10 |
| Sign-in | Hosted identity and authenticator; tested with a stand-in | Report 9 |
| Providers | None | Report 16 |
| Backup and restore | Rehearsed locally | Report 13 |
| Rollback | Rehearsed locally | Report 12 |
| Monitoring and alerts | Built, switched off; needs an address and a person on call | Runbook |
| Incidents | Steps written | `docs/DISASTER_RECOVERY.md` |
| Performance | Local values only; measure again on staging | Report 19 |
| Security acceptance | **Needs an independent person** | Report 9 |
| Permission of the owner | **Missing** | Report 22 |

## Order

1. The owner revokes both exposed keys.
2. The owner approves a staging project and its cost.
3. The owner allows the first batch of migrations, on staging only.
4. Follow the runbook, with invented people only.
