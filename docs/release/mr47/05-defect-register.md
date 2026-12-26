# 5. Defects found and repaired

| Id | Priority | Defect | Repair | Tests |
| --- | --- | --- | --- | --- |
| D122 | P3 | An internal note could be stored twice (R26) | Each note has a number made from the key of its request. Sent again, it is the same note; another text is refused | `internalNoteDuplicates.db.test.ts`, `practiceManagementHttp.test.ts`, `caseWorkflowHttp.test.ts`, `25-request-reliability.e2e.test.ts` |
| D123 | P2 | A bank reconciliation, research memo or tax conclusion could be stored twice | An identical open one is given back. A finished reconciliation cannot be opened again with the same figures | `repeatedDrafts.db.test.ts`, `taxConclusions.db.test.ts` |
| D124 | P2 | Migrations applied with the numbers of the version map would have left 19 of 20 production routes closed | New files that record the original numbers; the map says that it is not for applying | `migrationApplyPacket.db.test.ts` |
| D125 | P2 | The guides told people to apply migrations with one command that has no waiting limit and another order (R27) | One guide. The files refuse a wrong order, a second person, a missing approval and a long wait | `migrationApplyPacket.db.test.ts`, `migrationInstructions.test.ts` |
| D126 | P3 | A note that was being written for another case was lost when the first one was saved | Only the saved note is removed | `25-request-reliability.e2e.test.ts` |
| D127 | P2 | From January, client pages would still have opened with tax year 2025, and an upload could not be marked 2026 | The year comes from the date. If a client has no work in it, their latest year opens | `taxYearDefaults.test.ts` |
| D128 | P3 | Staff pages had no main part for screen readers, and five other pages had two (R28) | Exactly one main part on each page | `oneMainLandmark.test.tsx`, `15-phase12c-recovery.e2e.test.ts` |

## D122

| | |
| --- | --- |
| Cause | Notes had no key against double saving |
| Effect | Two equal notes and two entries in the audit log |
| Files | docs/proposed-migrations/20261226090000_taxguard_internal_note_duplicates.sql; src/server/taxguard/practice/practiceStore.ts; caseStore.ts |
| Did the test fail on the old code? | Yes: 15 of 15 database tests; 8 copies at once gave 8 notes |

## D123

| | |
| --- | --- |
| Cause | The same cause |
| Effect | Each open one stops the case. The second reconciliation could not even be finished, because its transactions belong to the first |
| Files | docs/proposed-migrations/20261226100000_taxguard_repeated_drafts.sql |
| Did the test fail on the old code? | Yes: 7 of 7 |

## D124

| | |
| --- | --- |
| Cause | The map gives 43 migrations new numbers; the server looks for the original ones |
| Effect | The day of the release would have failed. Nobody has done it yet |
| Files | scripts/staging/migration-apply-packet.mjs; scripts/staging/production-version-map.mjs |
| Did the test fail on the old code? | Yes: 19 of 20 routes refused with the map |

## D125

| | |
| --- | --- |
| Cause | Written when there were 4 migrations |
| Effect | The system could stand still during a change; a wrong order was possible |
| Files | docs/production/MIGRATION-INSTRUCTIONS.md; docs/PRODUCTION_DEPLOYMENT.md; docs/PROVIDER_COMMISSIONING.md |
| Did the test fail on the old code? | Not applicable: new files |

## D126

| | |
| --- | --- |
| Cause | After saving, the form was always emptied |
| Effect | Lost typing |
| Files | src/components/workspace/CaseWorkflowPanel.tsx |
| Did the test fail on the old code? | Found by reading the code; no separate test on the old code |

## D127

| | |
| --- | --- |
| Cause | The year was written into the code in 7 places |
| Effect | New clients would have seen an empty year; documents would have got the wrong year |
| Files | src/utils/taxYear.ts; src/App.tsx; src/context/AppContext.tsx; src/components/portal/DocumentUpload.tsx and others |
| Did the test fail on the old code? | Yes, for the rule that no page names a year |

## D128

| | |
| --- | --- |
| Cause | The common frame and the pages were built separately |
| Effect | A blind person needed more steps to reach the content |
| Files | src/components/layout/DashboardApplicationShell.tsx and 7 pages |
| Did the test fail on the old code? | Yes: 3 of 3 |

## One test was adapted

`taxConclusions.db.test.ts` made three word-for-word equal conclusions as test data. That is now one conclusion. Each has its own wording now; no expected result was changed.
