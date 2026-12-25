# 3. D91 to D98 verification

Each repair was read again in the code, not only in its test. **Four were incomplete: D91, D92, D93 and D94.** The missing parts are repaired as D99 to D109.

## D91: A failed load looked like an empty list

| | |
| --- | --- |
| Root cause | The error was caught and dropped |
| Files | BillingWorkspacePanel, StaffDocumentRequestsPanel, CaseResearchPanel, TaxRulesPanel, LegalMattersPanel, ClientLegalAndAdvisorPanels |
| Impact | A person could decide on missing information. No access problem |
| Repair | A message with a retry button |
| Tests | `22-late-answers.e2e.test.ts` |
| Local evidence | Browser suite: requests are broken on purpose |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | **Incomplete in MR43.** The same fault was in seven more places; repaired as D103 |
| Remaining risk | Low. A new screen can repeat the mistake; no automatic rule finds it |
| State | **Repaired, verified locally** |

## D92: A late answer for one client appeared under another

| | |
| --- | --- |
| Root cause | Answers were not tied to the client that was asked for |
| Files | Nine screens, `src/utils/useLatest.ts` |
| Impact | One client could be read as another by a person who may see both. A bill could go to the typed client instead of the open one |
| Repair | Late answers are dropped; billing acts on the open client |
| Tests | `22-late-answers.e2e.test.ts` |
| Local evidence | Browser suite: answers are held back on purpose |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | **Incomplete in MR43.** Answers after *saving* and unfinished drafts were not covered; repaired as D99 to D102 and D109 |
| Remaining risk | Low. The server decides access on its own, whatever the screen shows |
| State | **Repaired, verified locally** |

## D93: Company calculation ran after approval and left no record

| | |
| --- | --- |
| Root cause | Company forms had their own, shorter way to save |
| Files | `taxCalculationEngine.ts` |
| Impact | An approved figure could change. Development server only |
| Repair | One shared way to save; unknown forms refused |
| Tests | `mr43EntityCalculation.test.ts`, `devTaxCalculation.db.test.ts` |
| Local evidence | Unit and database suites |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | **Three more faults in the same calculation** were found: D104, D105, D106 |
| Remaining risk | The rules need a CPA (R7). Production has no company calculation |
| State | **Repaired, verified locally** |

## D94: The verify command called interrupted checks failed

| | |
| --- | --- |
| Root cause | Any end other than success counted as failure |
| Files | `verify.mjs`, `verification-manifest.mjs` |
| Impact | Wrong release evidence |
| Repair | Interrupted is its own state and is repeated |
| Tests | `verificationManifest.test.ts` |
| Local evidence | Unit suite, and real interruptions (report 14) |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | **Two weak points** were found by really ending the command: D108 |
| Remaining risk | A check that someone ends by force from outside counts as failed. That errs on the safe side |
| State | **Repaired, verified locally** |

## D95: Sixteen kinds of change without an audit entry on the development server

| | |
| --- | --- |
| Root cause | Change and entry were two separate steps, or the entry was missing |
| Files | `postgresApp.ts` and its routes |
| Impact | Who changed what could not be proven. Development server only |
| Repair | One transaction for both |
| Tests | `mr42AuditTogether.http.test.ts` |
| Local evidence | Unit and HTTP suite, and again on PostgreSQL |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | Confirmed. The same question was measured for all production functions (report 6) |
| Remaining risk | The development server is not the production path |
| State | **Repaired, verified locally** |

## D96: Two production functions left no audit entry

| | |
| --- | --- |
| Root cause | Changes to unfinished work were not recorded |
| Files | Migration `20261225100000` |
| Impact | Bank ticks and tax categories could change unnoticed |
| Repair | Entry with the value before and after |
| Tests | `draftChangeAudit.db.test.ts` |
| Local evidence | Database suite, rollback rehearsal |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | Confirmed. The race report now fails when any function writes without a record or a stated reason |
| Remaining risk | **The migration is a proposal and is not applied anywhere** |
| State | **Repaired in the code; waits for approval of the migration** |

## D97: The career form lost the application file and invented a name

| | |
| --- | --- |
| Root cause | A field without a function behind it |
| Files | CareersPage, JobDetailPage, `careers.routes.ts` |
| Impact | Applicants believed that a file was sent |
| Repair | No file field; the real number is shown |
| Tests | `mr43CareerApplication.http.test.ts`, `23-career-application.e2e.test.ts` |
| Local evidence | Unit and browser suites |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | Confirmed |
| Remaining risk | None known |
| State | **Repaired, verified locally** |

## D98: The coverage check never failed

| | |
| --- | --- |
| Root cause | It only printed the missing functions |
| Files | `rpc-coverage.mjs`, `verify.mjs` |
| Impact | Untested functions could reach a release |
| Repair | A function that never ran is a failure |
| Tests | `practiceReads.db.test.ts`, `verificationManifest.test.ts`, `raceReport.test.ts` |
| Local evidence | Coverage check and race report |
| Hosted evidence | The browser, database and unit jobs of GitHub run these tests on the final commit (report 15) |
| Second audit (MR44) | Confirmed: the check failed in the MR43 run when one test file could not start. Evidence from the browser suites is included again (D108) |
| Remaining risk | The check proves that a function ran, not that every case is tested |
| State | **Repaired, verified locally** |
