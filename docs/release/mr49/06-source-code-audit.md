# 6. Program code and repaired defects

| Check | Result |
| --- | --- |
| Types | No error |
| Known weak packages | None of high or critical level |
| Complete check | 37 of 37 checks passed, 0 failed. Tests: 6,703 passed, 0 failed, 1 skipped |

| Id | Priority | Defect | Repair | Tests |
| --- | --- | --- | --- | --- |
| D134 | P1 | The connection of the AI agents to the database had no limits, did not demand encryption, and the loss of one idle connection could stop the server | Verified encryption outside this computer, a limit for connecting and for every answer, a loss is only logged, a damaged connection is closed | `workforceDatabaseLimits.test.ts` |
| D135 | P2 | A stored file was never compared again with the checksum of its upload | The bytes are compared before each download. Another file is refused and written to the audit log | `documentVaultHttp.test.ts`, `clientDocumentConfidentiality.db.test.ts` |
| D136 | P2 | A second click after a lost answer made a second advice of an agent | The key stays until the server confirms or refuses | `repeatedRequestKey.test.ts` |
| D137 | P3 | The description of A23 named a figure it does not read and left out two it does; that of A10 named a wrong file; the case screen named the accepted fields for some agents only | Corrected. A test compares description, screen and program for all 60 agents | `agentVerificationMatrix.test.ts` |
| D138 | P2 | Opening the new Diagnostics page signed an administrator out who used the local development sign-in | The page refuses with an explanation. The session stays | `localSignInRefusals.test.ts` |

## D134

| | |
| --- | --- |
| Cause | This connection was made separately, without the rules of the others |
| Effect | A silent database would have held every request for ever. No agent is in use, so nobody was affected |
| Files | src/server/ai/workforce/productionWorkforceEnvironment.ts; src/server/ai/governance/SqlGovernanceStore.ts; src/server/taxguard/postgresPool.ts |
| Did the test fail on the old code? | Yes: 8 of 8 tests failed |

## D135

| | |
| --- | --- |
| Cause | The checksum was only recorded |
| Effect | A file changed or damaged in the store would have been handed out as the original |
| Files | docs/proposed-migrations/20261226170000_taxguard_document_bytes.sql; src/server/taxguard/documents/documentVaultStore.ts |
| Did the test fail on the old code? | Yes: a changed file still got a link |

## D136

| | |
| --- | --- |
| Cause | The screens made a new key for every click |
| Effect | Doubled advice in a case |
| Files | src/hooks/repeatedRequestKey.ts; src/components/workspace/CaseAiWorkforcePanel.tsx; src/components/admin/AiWorkforceMatrixView.tsx |
| Did the test fail on the old code? | Yes for the shared rule: it did not exist. The case screen was changed shortly before the test was written |

## D137

| | |
| --- | --- |
| Cause | Descriptions were kept by hand |
| Effect | A person could not know what to enter |
| Files | src/server/ai/workforce/batches/batch1FoundationCollection.ts; src/server/ai/workforce/batches/batch3TaxPreparation.ts; src/ai/agentInputFields.ts |
| Did the test fail on the old code? | Yes: the test failed for both agents |

## D138

| | |
| --- | --- |
| Cause | The page needs a session stored in the database and answered "no session" although there was a valid one |
| Effect | Only the local development sign-in. The real sign-in always stores its session |
| Files | src/server/routes/diagnostics.routes.ts; src/server/routes/superAdminConsole.routes.ts |
| Did the test fail on the old code? | Yes: the first complete check failed at the menu test, and the new test failed on the old code |

## Found during the work

| What | Cause | Repair |
| --- | --- | --- |
| The new migration was missing in the lists | They are made from the migrations | Made again; tests compare them |
| Tests of the diagnostics with a second practice | The same person cannot belong to two practices | Test data corrected |
| First complete check, `ff67a253`: 1 test failed in the browser suite of the menus | D138 | Repaired; everything was started again for the new commit |
| A document could be compared although its engagement was not checked | The new function left that check to the page | The database checks it itself |
| A test of the diagnostics looked before the page was ready | The test waited for the wrong sign | It waits for the finished diagnosis |

No test was removed, skipped or made easier.

## Review of the finished changes

All changes since MR48 were read again after the complete check. Two defects were found that are older than MR49. **They are still in this version and repaired in MR50**, where a test failed first and then passed.

| Finding | Effect | Repaired in |
| --- | --- | --- |
| The database address can switch off encryption or the certificate check for the emergency stop and the approvals of agents | Only after a wrong setting. No hosted system uses it | MR50, D159 |
| The staging check asks for an address that the server then refuses | The server would stay without a database. It fails safely | MR50, D160 |

Do not set up staging with this version. Use MR50.
