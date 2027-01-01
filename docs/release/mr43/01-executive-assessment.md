# 1. Executive assessment (MR43)

**Staging: NO-GO. Production: NO-GO.** Two Google keys are still exposed, and only the owner can revoke them.

Tested code: `25e2d99b`. Every check ran on this one commit, on one local computer, with synthetic data. Nothing was merged, deployed or applied to a hosted database.

**This is not an independent audit.** The team that wrote the code checked it.

## Answers

| Question | Answer |
| --- | --- |
| Requirements assessed | 46: Verified locally: 29, Partly: 8, Blocked: owner: 6, Blocked: provider or outside person: 3. |
| Portal features | 57: Verified complete: 38, Blocked by owner approval: 10, Blocked by external dependency: 5, Partially implemented: 4. |
| New defects, all repaired | 8 |
| Open gaps | 25: 1 P0, 6 P1, 10 P2, 8 P3 |
| Tests failed in the last run | 0 |

## New in MR43

| Id | Priority | Finding | Repair |
| --- | --- | --- | --- |
| D91 | P2 | When data could not be loaded, seven places showed an empty list instead of an error: price list, engagements and checklists of document requests, research sources, tests of a rule set, and the legal statement (staff and client) | A message with a retry button |
| D92 | P2 | A slow answer for one client could appear after another client was opened, in nine screens. In billing, a new invoice belonged to the typed client, not to the opened one | Answers for an earlier choice are dropped; billing acts on the opened client only |
| D93 | P2 | Development calculation for companies (1120-S, 1065): it could run after the return was approved, kept the old approval, wrote no audit entry and returned a number that did not exist. An unknown form was calculated as a 1040 | One shared way to save: refused after approval, old approval withdrawn, audit entry written; unknown forms are refused |
| D94 | P2 | The verify command reported suites as failed when the computer was switched off, left out three checks, overwrote older logs, and could reuse coverage of an older commit | Interrupted is not failed; three checks added; a folder for each commit; blocked is its own result |
| D95 | P2 | On the PostgreSQL development server 16 kinds of change left no audit entry, among them document requests, appointments, legal requests, planning proposals and the retry of a job. A reminder for a request that does not exist was accepted. Two people stopping one AI agent at once made two stops. Missing titles, times and reasons were filled with invented text | Change and entry are saved together or not at all; what does not exist is refused; one stop per agent |
| D97 | P2 | The career form asked for a résumé, dropped the file and sent an invented file name. On the PostgreSQL development server it said "rejected" for applications it had stored, and lost the cover note | No file field; the page shows the number the server gave; missing names are refused |
| D98 | P2 | More than 20 of the 284 production functions were called only in the browser suites, not in the database checks on GitHub or in the local command. The coverage check reported this but never failed | Ten more suites run on PostgreSQL and a new test covers five functions; a function that never ran is a failure |
| D96 | P3 | Two production database functions left no audit entry for changes to unfinished work: ticking a bank transaction, and giving an account a tax category | New migration proposal, with rollback. It is not applied anywhere |

None of them gave anyone access to another person's data. D92 could show one client's data under another client's name to a staff member who may see both.

**Added later:** the next audit (MR44) found that D91, D92, D93 and D94 were not complete and repaired the rest. See `docs/release/mr44/03-d91-d98-verification.md`.

## Test results

| Suite | Passed | Failed |
| --- | --- | --- |
| Unit and HTTP | 5,046 | 0 |
| Database (PostgreSQL) | 507 | 0 |
| Twenty-two unit suites again on PostgreSQL | 223 | 0 |
| Browser | 295 | 0 |

**One check failed: the authorization report.** It judged `taxguard_create_session` for the first time and had no rule for it. It is not a security hole: the person named is the one who signs in, the id comes from the verified sign-in, and people of another practice, disabled and unknown people were refused. MR44 adds the rule and a test. The result of MR43 stays failed.

## Not proven

- Nothing was tested on a hosted system, with a real provider or with real amounts of data.
- No tax professional confirmed the 2025 rules.
- No outside security test was made.
- Not every line of code was read by a person.

## Storage

Source, builds, test databases, logs and temporary files are on drive D. Drive C is almost full; only installed programs and the desktop app's own files are there. We changed nothing on drive C.
