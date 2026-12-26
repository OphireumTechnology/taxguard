# 5. Repaired defects

| Id | Priority | Defect | Repair | Tests |
| --- | --- | --- | --- | --- |
| D129 | P2 | Opening one invoice read the invoice lines of every practice | 14 indexes, chosen from the searches the server really makes (closes R19) | `lookupIndexes.db.test.ts` |
| D130 | P2 | A research citation or a book-to-tax workpaper could be stored several times | An identical one is given back. Another text is still a new entry | `repeatedDrafts.db.test.ts` |
| D131 | P3 | Two routes of assistant A11 were missing in the list of production routes | Both are listed | `productionRouteInventory.test.ts` |
| D132 | P2 | The administrator could not use the agents A51 to A60: every check was refused | A field for the figures. The screen names what each agent needs | `workforceBrowser.test.ts`, `aiWorkforceRoutesAndUi.test.ts` |
| D133 | P3 | The form that links a fact to a workpaper (A11) accepted no ordinary text | The rule is corrected | `workforceBrowser.test.ts` |

## D129

| | |
| --- | --- |
| Cause | The table of invoice lines had no index on the invoice. 13 other searched, growing tables were alike |
| Effect | Slower with every new client. Correct data, no leak |
| Files | docs/proposed-migrations/20261226130000_taxguard_lookup_indexes.sql |
| Did the test fail on the old code? | Yes: the plan of the search read the whole table |

## D130

| | |
| --- | --- |
| Cause | No protection against a request that is sent again |
| Effect | Doubled entries in the file of a case |
| Files | docs/proposed-migrations/20261226140000_taxguard_repeated_citations.sql |
| Did the test fail on the old code? | Yes: 9 equal requests gave 9 citations and 9 workpapers |

## D131

| | |
| --- | --- |
| Cause | They came with the work of another branch |
| Effect | The list was incomplete; the routes themselves were protected |
| Files | docs/development/production-route-inventory.json |
| Did the test fail on the old code? | Yes: the test of the list failed |

## D132

| | |
| --- | --- |
| Cause | The agents refuse an empty check since they came with another branch. The screen always sent an empty one |
| Effect | Ten agents could be started from the program, but not from the screen |
| Files | src/components/admin/AiWorkforceMatrixView.tsx |
| Did the test fail on the old code? | Yes: the browser test of all agents stopped there |

## D133

| | |
| --- | --- |
| Cause | The allowed characters were written wrongly, so the browser asked for a backslash |
| Effect | Nobody could send the form |
| Files | src/components/workspace/CaseAiWorkforcePanel.tsx |
| Did the test fail on the old code? | Yes: the browser refused the text of the test |

## Found during the complete check

| What | Cause | Repair |
| --- | --- | --- |
| The new part of the case answered "not permitted" to every practice manager | The new addresses were missing in the separate list for managers. Only the browser test could see it | Added. A new test compares that list with every address of the case part |
| First run of the new tests | Wrong fields in our test data | Data corrected, no expectation changed |
| The list of requirements was refused | New files without a fingerprint | Fingerprints added |
| First complete run (`e4b9c53e`): 33 of 37 checks passed, 4 failed. | | All causes found and repaired, then everything was repeated on the new version |
| - Test against browser message boxes | A helper of ours was called `alert`, like the message box | Helper renamed. The test is unchanged |
| - Browser test of all agents | Two real defects, D132 and D133, and form fields the test could no longer tell apart | Both repaired. The test names its fields exactly and still runs every agent |
| - Browser test of letters and renewal | It took a case of the running year, which cannot be renewed yet | It takes a case of a finished year |
| - Same moment test | The decision about a renewal entry was never recorded for it | It is recorded and tested now |
| - Changed-program test (extra command) | It looked for a line that had changed its form | It looks for the present line; the check itself is unchanged |

No test was removed, skipped or made easier.
