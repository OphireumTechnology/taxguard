# 17. Production readiness checklist (MR40)

PASS: 12, NOT PASSED: 1, BLOCKED: 10, NOT EXECUTED: 5. **Production needs every gate at PASS.**

| Gate | Name | Status | Evidence or reason |
| --- | --- | --- | --- |
| G01 | Repository baseline | PASS | Clean tree at the tested commit |
| G02 | No unresolved critical development defects | PASS | 38 of 38 registered defects fixed |
| G03 | Type checking | PASS | npx tsc --noEmit |
| G04 | Production build | PASS | npm run build and boundary check |
| G05 | Automated tests | NOT PASSED | One browser test failed in the last complete run; cause not found (13-comprehensive-test-evidence.md) |
| G06 | Database dependencies | PASS | schemaReconciliation.db.test.ts |
| G07 | RPC contracts | PASS | 284 of 284 production functions exist; coverage and replay |
| G08 | RLS tests | PASS | Isolation and privilege suites on local PostgreSQL |
| G09 | Portal workflows | PASS | Browser suites on the built website; local and synthetic only |
| G10 | AI governance tests | PASS | Agents stay uncommissioned and refused |
| G11 | Provider adapters | PASS | Stand-in providers only |
| G12 | Migration and recovery evidence | PASS | 09-migration-and-rollback-verification.md |
| G13 | Staging configuration documented | PASS | 10-staging-commissioning-report.md and the MR39 runbook |
| G14 | Security controls | BLOCKED | Two exposed Google keys are not revoked (R1) |
| G15 | Staging authorization obtained | BLOCKED | Owner |
| P01 | All staging gates | BLOCKED | G14 and G15 |
| P02 | Hosted staging acceptance | NOT EXECUTED | No staging |
| P03 | Exposed credential incident resolved | BLOCKED | Owner |
| P04 | D13 approved | BLOCKED | Owner |
| P05 | Architecture changes verified | NOT EXECUTED | After D13 |
| P06 | Provider integrations verified | BLOCKED | No provider account |
| P07 | Migration rehearsal | NOT EXECUTED | Rehearsed locally; not on a hosted copy |
| P08 | Rollback rehearsal | NOT EXECUTED | Rehearsed locally; not on a hosted copy |
| P09 | Independent review | NOT EXECUTED | No reviewer appointed |
| P10 | No critical security findings | BLOCKED | R1 is open and no outside test was done |
| P11 | Professional approval controls | BLOCKED | Controls work; the tax rules need a CPA (report 15) |
| P12 | Operational monitoring | BLOCKED | Webhook is off; no channel or on-call person |
| P13 | Authorized release approval | BLOCKED | Owner |

A gate marked PASS was proven locally with synthetic data. The same list as a file: `release-gates.csv`.
