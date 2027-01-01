# 6. Repaired defects

| Id | Priority | Defect | Repair | Tests |
| --- | --- | --- | --- | --- |
| D139 | P2 | Seven agents that read documents could not reach any real document (R32) | The assigned people choose from the checked documents of the case. The database refuses documents of another case, client or practice | `a10DuplicateReview.db.test.ts`, `agentWorkforce.db.test.ts` |
| D140 | P2 | Results of agents and decisions about them had no entry in the audit log (R33) | Result or decision and its entry are stored together or not at all | `a09DocumentCollection.db.test.ts`, `a10DuplicateReview.db.test.ts` |
| D141 | P2 | A09 refused every run, and read a table that only the development database has | It reads the recorded document requests in stages 3 and 4. A decision is refused after a request changed | `a09DocumentCollection.db.test.ts`, `a09Review.test.ts` |
| D142 | P2 | PostgreSQL refused every decision about possible duplicates (A10) | The query is repaired. The independent assigned reviewer stays required | `a10DuplicateReview.db.test.ts`, `a10SqlReviewPrecision.test.ts` |
| D143 | P2 | A server that stopped in the middle left an agent job open for ever | Both are stored together. An abandoned job can be continued after five minutes | `agentWorkforce.db.test.ts` |
| D144 | P2 | Stored results of agents and decisions could be changed in the database | The database refuses changes and deletion | `agentWorkforce.db.test.ts` |
| D145 | P2 | After the check of a document, a link read the file again for 60 seconds | The server reads the file once, compares it and sends exactly these bytes | `documentVaultHttp.test.ts`, `clientDocumentConfidentiality.db.test.ts` |
| D146 | P2 | A lost or damaged file of a sealed case was not noticed | The reviewer or a manager lets the server compare every stored file of the case. Each result is kept | `caseFollowUp.db.test.ts` |
| D147 | P2 | Record numbers were sometimes taken for bank accounts and refused | Record numbers are recognised first | `antigravityRepairReview.test.ts` |
| D148 | P3 | "Mark resolved" and "Reopen" of a conversation were refused | Both use the same words | `antigravityRepairReview.test.ts` |
| D149 | P2 | A very long password kept the server busy, or ended in an unclear error | Refused above 1,024 characters before the calculation, on every path. Nothing is cut; existing passwords keep working | `auditRepairMr46.test.ts`, `antigravityRepairReview.test.ts` |
| D150 | P3 | An invalid amount ended in a server error, and a too large list was refused instead of shortened | Clear answers and fixed limits, also for the audit list and the search | `antigravityRepairReview.test.ts`, `asyncRouteFailures.test.ts` |
| D151 | P2 | Opening a case for the same new year at the same moment could end in a database error | Everybody gets the same case. An existing engagement of the year is used | `devCaseConcurrency.db.test.ts` |
| D152 | P2 | Seven of eight first bookings of a month at the same moment were refused | The month is created once, then everybody books | `devCaseConcurrency.db.test.ts` |
| D153 | P2 | When something failed in 13 groups of development routes, the caller got no answer at all | All failures reach the error handler | `asyncRouteFailures.test.ts` |
| D154 | P2 | Results about the practice (A51 to A60) were stored, but nobody could see or decide them (R35) | A list for those who may run the same agent. Who may decide did not change | `agentWorkforce.db.test.ts`, `19-practice-agents-journey.e2e.test.ts` |
| D155 | P3 | Badly written amounts and numbers were accepted, and the figures of the practice counted clients of other practices | Taken over from pull request 132 and corrected: as written it hid the own clients too | `antigravity41Repairs.test.ts` |
| D156 | P2 | An emergency stop or a withdrawn assignment during the work of an agent did not stop its result from being stored | Stop, session, role and assignment are asked again right before storing | `agentWorkforce.db.test.ts` |
| D157 | P2 | A document whose checksum is missing or damaged was accepted as evidence for a tax figure | The shared question refuses it with DOCUMENT_CHECKSUM_MISSING; needs migration approval | `documentToReturn.db.test.ts` |
| D158 | P2 | An accepted value had to be typed again for the calculation, together with an internal number that no page shows (R12) | The preparer chooses an accepted value or a reviewed document. Offered is only what the calculation would accept; needs migration approval | `documentToReturn.db.test.ts`, `07-tax-engine.e2e.test.ts` |
| D159 | P2 | The address of the database could switch off the encryption or the certificate check of the connection for the emergency stop and the approvals of agents | One rule for all three connections: always encrypted and verified, own certificate authority, limits for every answer; anything else in the address is refused | `databaseConnectionRule.test.ts` |
| D160 | P2 | The check of the staging settings asked for an address that the server then refused | The selector that the check asks for is accepted; the certificate is always verified | `databaseConnectionRule.test.ts`, `postgresPool.test.ts` |
| D161 | P3 | A book-to-tax adjustment accepted a document whose checksum is missing or damaged | The same rule in the function that records the adjustment; needs migration approval | `adjustmentIdempotency.db.test.ts` |
| D162 | P3 | A development store that was asked for a memory database used the address in the environment instead, and one of two stores took the address of another computer | The named place always wins, and both stores accept only a database on this computer outside production | `developmentStoreDestination.test.ts` |
| D163 | P3 | The A10 panel no longer had a named area for its matching documents | One list with its name; the unused version is removed | `workforceBrowser.test.ts`, `18-agent-documents-journey.e2e.test.ts` |
| D164 | P3 | A protected source file was deleted without the decision of the owner, and the local complete check did not see it | The file is back and gives the same checked bytes. The local guard and the whitespace check now compare the whole branch with main | `secureDocumentDownload.test.ts`, `verificationManifest.test.ts` |

## D139

| | |
| --- | --- |
| Cause | No page or program filled the list they read, and it asked for a case that uploads do not name |
| Effect | A05 to A08, A10, A11 and A49 worked in tests only |
| Files | docs/proposed-migrations/20261227100000_taxguard_ai_case_documents.sql; src/server/ai/workforce/caseDocuments.ts |
| Did the test fail on the old code? | Yes: no uploaded document could be used |

## D140

| | |
| --- | --- |
| Cause | The entry was never written |
| Effect | Nobody could prove later who decided |
| Files | src/server/ai/workforce/sqlWorkforceStore.ts |
| Did the test fail on the old code? | Yes: no entry was found |

## D141

| | |
| --- | --- |
| Cause | Its stage was written differently in two places, on a branch that was never combined |
| Effect | The check of missing documents was not usable |
| Files | src/server/ai/workforce/collectionSnapshot.ts; src/server/ai/workforce/productionWorkforceEnvironment.ts |
| Did the test fail on the old code? | Yes: every run was refused |

## D142

| | |
| --- | --- |
| Cause | The query that reads the times was wrong; tests had replaced the database |
| Effect | No duplicate finding could be decided |
| Files | src/server/ai/workforce/sqlWorkforceStore.ts |
| Did the test fail on the old code? | Yes: 54 tests failed after the branches were combined, 40 of them already on the other branch |

## D143

| | |
| --- | --- |
| Cause | The result and the end of the job were stored separately |
| Effect | The same request was refused from then on |
| Files | src/server/ai/workforce/sqlWorkforceStore.ts |
| Did the test fail on the old code? | Yes: the repeated request stayed refused |

## D144

| | |
| --- | --- |
| Cause | Nothing protected them |
| Effect | History could be rewritten |
| Files | docs/proposed-migrations/20261227110000_taxguard_ai_workforce_history.sql |
| Did the test fail on the old code? | Yes: the change succeeded |

## D145

| | |
| --- | --- |
| Cause | Check and delivery were two steps |
| Effect | A file changed in between would have been delivered |
| Files | src/server/taxguard/documents/documentVaultStore.ts; src/server/routes/vault.routes.ts |
| Did the test fail on the old code? | Yes: the changed file was delivered |

## D146

| | |
| --- | --- |
| Cause | A seal compares recorded checksums, not the files |
| Effect | A damaged file would be found only when somebody needs it |
| Files | docs/proposed-migrations/20261227115000_taxguard_document_byte_checks.sql; src/server/taxguard/practice/caseFollowUpStore.ts |
| Did the test fail on the old code? | Yes: there was no such check |

## D147

| | |
| --- | --- |
| Cause | The pattern for foreign accounts also fits some record numbers |
| Effect | About 2 of 1,000 random numbers |
| Files | src/server/ai/sensitiveContent.ts |
| Did the test fail on the old code? | Yes: 742 of 400,000 numbers were refused |

## D148

| | |
| --- | --- |
| Cause | The server knew other words than the page |
| Effect | Only the second, development database part |
| Files | src/server/taxguard/postgresWorkflow.repository.ts |
| Did the test fail on the old code? | Yes |

## D149

| | |
| --- | --- |
| Cause | No limit before the expensive calculation |
| Effect | One request could slow the server down |
| Files | src/server/routes/auth.routes.ts; src/server/auth.ts |
| Did the test fail on the old code? | Yes |

## D150

| | |
| --- | --- |
| Cause | Input was checked too late |
| Effect | Only the development database part |
| Files | src/server/accounting/ledgerService.ts; src/server/routes/vaultAndOperationsRoutes.ts |
| Did the test fail on the old code? | Yes |

## D151

| | |
| --- | --- |
| Cause | The first repair was tested with one connection only, so requests never met |
| Effect | Only the development database part |
| Files | src/server/taxguard/postgresWorkflow.repository.ts |
| Did the test fail on the old code? | Yes: some of ten requests failed |

## D152

| | |
| --- | --- |
| Cause | The month was read before it was safely created |
| Effect | Only the development database part. Nothing was booked twice |
| Files | src/server/accounting/ledgerService.ts |
| Did the test fail on the old code? | Yes: 7 of 8 were refused |

## D153

| | |
| --- | --- |
| Cause | Express 4 does not notice such failures by itself |
| Effect | A waiting page, and a server that could stop. An invitation token that is no text caused it without sign-in |
| Files | src/server/middleware/routeSafety.ts; src/server/app.ts |
| Did the test fail on the old code? | Yes: the request never ended |

## D154

| | |
| --- | --- |
| Cause | Only the person who ran the check saw the result |
| Effect | The required second person had nothing to decide on |
| Files | src/server/ai/workforce/practiceResults.ts; src/components/admin/PracticeAgentResults.tsx |
| Did the test fail on the old code? | Yes: there was no such page or address |

## D155

| | |
| --- | --- |
| Cause | Input was cleaned before it was checked; one list was not limited to the practice |
| Effect | "1,2,3" became 123. The figures belong to the development part |
| Files | src/components/workspace/CaseFollowUpPanel.tsx; src/server/routes/cases.routes.ts; src/server/routes/stage-two-three.routes.ts; src/server/taxguard/operations/practiceAnalytics.service.ts |
| Did the test fail on the old code? | Yes: 4 of 4 tests failed |

## D156

| | |
| --- | --- |
| Cause | The rights were asked before the work and not again before storing |
| Effect | A result could be kept that nobody was allowed to make any more. It decided nothing by itself |
| Files | src/server/ai/workforce/WorkforceDispatcher.ts |
| Did the test fail on the old code? | Yes: 110 of 110 new tests failed |

## D157

| | |
| --- | --- |
| Cause | The shared question of the tax functions did not look at the checksum |
| Effect | A figure could rest on a file that nobody can compare any more |
| Files | docs/proposed-migrations/20261227130000_taxguard_evidence_checksum.sql |
| Did the test fail on the old code? | Yes: the calculation answered 201 |

## D158

| | |
| --- | --- |
| Cause | The form knew only text fields |
| Effect | Typing errors, and work that could not be finished without help |
| Files | docs/proposed-migrations/20261227140000_taxguard_case_evidence_list.sql; src/components/workspace/StartCalculationForm.tsx |
| Did the test fail on the old code? | Yes: the list did not exist |

## D159

| | |
| --- | --- |
| Cause | The driver lets the address override the setting beside it |
| Effect | A wrong setting would have opened an unprotected connection without any message. No hosted system used it |
| Files | src/server/ai/governance/productionGovernance.ts; src/server/taxguard/postgresPool.ts |
| Did the test fail on the old code? | Yes: 19 of 41 cases |

## D160

| | |
| --- | --- |
| Cause | Two parts of the program had opposite rules |
| Effect | A correctly set up staging system would have had no database for agents and stored records |
| Files | src/server/taxguard/postgresPool.ts |
| Did the test fail on the old code? | Yes: 4 of 41 cases |

## D161

| | |
| --- | --- |
| Cause | The rule of D157 was only at the tax figures |
| Effect | Nobody could prove that the file was still the reviewed one |
| Files | docs/proposed-migrations/20261227150000_taxguard_adjustment_checksum.sql |
| Did the test fail on the old code? | Yes |

## D162

| | |
| --- | --- |
| Cause | The environment was read first, and the check of the address was only in the start program |
| Effect | Development tables and demo accounts could have been written into a wrong database. The network lock of the unit tests already stopped other computers |
| Files | src/server/db/postgres.ts; src/server/db/database.ts |
| Did the test fail on the old code? | Yes: 5 of 6 cases |

## D163

| | |
| --- | --- |
| Cause | When A10 was brought in, two versions of the list came together; the one with the name was never shown |
| Effect | A screen reader could not jump to the matches. The documents themselves were listed |
| Files | src/components/workspace/StageThreeDuplicateAdvisoryPanel.tsx |
| Did the test fail on the old code? | Yes |

## D164

| | |
| --- | --- |
| Cause | The file had no user any more after the download was repaired. The local guard compared only the last commit |
| Effect | No function was lost. GitHub stopped the pull request; the local check alone would have let it through |
| Files | src/supabase/storage.ts; scripts/release/verify.mjs |
| Did the test fail on the old code? | Yes |

## Found during the work

| What | Cause | Repair |
| --- | --- | --- |
| New browser tests for the agents failed at first | A wrong name of a tab and a key with spaces in the tests | Tests corrected; no expectation was made weaker |
| Two tests expected another code after a change of a sign-in answer | The change went too far | That part of the change was taken back |

The first complete check, of `e40fc604`, failed in 4 of 37 suites from three causes. One was a defect of the program (D163, two suites). In the second, one browser suite stopped A10 for the whole practice and a later suite wanted to run it; the stop worked. They now use different agents, and a new test proves that the stop alone refuses A10. In the third, the menu check did not know the new list of practice results; without an AI database its refusal is now accepted, but only with the exact message on the screen.

The second complete check, of `4d67e21b`, failed in one suite. The test took the word "Loading" of a list for the message of the agent and looked too early. With slowed answers the old test always fails and the corrected one passes; every expectation is unchanged.

The third complete check, of `24bd28a3`, passed in all 37 suites. GitHub's guard still stopped the pull request, because the branch deleted the protected file `src/supabase/storage.ts` without a decision of the owner (D164). The file was restored; no deletion was approved. The local guard had compared only the last commit and now compares the whole branch with main.

No test was removed or skipped. The menu check has this one new, exactly named exception. Where an expectation of the A10 tests contradicted an approved rule, it was corrected and the reason written down.
