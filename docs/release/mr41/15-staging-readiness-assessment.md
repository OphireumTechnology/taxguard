# 15. Staging readiness assessment (MR41)

**NO-GO.** Staging does not exist. Everything that can be prepared without it is ready.

| Gate | Name | Status | Evidence or reason |
| --- | --- | --- | --- |
| G01 | Repository baseline | PASS | Clean tree at the tested commit |
| G02 | No unresolved critical development defects | PASS | 50 of 50 registered defects fixed |
| G03 | Type checking | PASS | npx tsc --noEmit |
| G04 | Production build | PASS | npm run build and boundary check |
| G05 | Automated tests | PASS | 09-browser-reliability-report.md |
| G06 | Database dependencies | PASS | schemaReconciliation.db.test.ts |
| G07 | RPC contracts | PASS | 284 of 284 production functions exist; coverage and replay |
| G08 | RLS tests | PASS | Isolation and privilege suites on local PostgreSQL |
| G09 | Portal workflows | PASS | Every menu entry and tab opened; browser suites on the built website; local only |
| G10 | AI governance tests | PASS | Agents stay uncommissioned and refused |
| G11 | Provider adapters | PASS | Stand-in providers only |
| G12 | Migration and recovery evidence | PASS | 11-backup-and-rollback-evidence.md |
| G13 | Staging configuration documented | PASS | 15-staging-readiness-assessment.md and the MR39 runbook |
| G14 | Security controls | BLOCKED | Two exposed Google keys are not revoked (R1) |
| G15 | Staging authorization obtained | BLOCKED | Owner |

## Before staging

1. The owner revokes both exposed keys (report 4).
2. The owner approves a staging project and its cost.
3. The owner allows the first batch of migrations, on staging only.

Then follow `docs/release/mr39/14-staging-deployment-recovery-runbook.md`. Build the website with the staging addresses, or its page policy blocks sign-in. Use invented people only.
