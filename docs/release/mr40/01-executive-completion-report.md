# 1. Executive completion report (MR40)

**Production: NO-GO. Staging: NO-GO until the owner revokes two exposed keys and approves it.** The code can be reviewed; one browser test is unexplained.

Tested code: `d5af6fc7`. Every check ran on this one commit. In MR39 the results came from several commits. Synthetic data only. Nothing was merged, deployed or applied to a hosted database.

## The first action is the owner's

**Two Google keys are still exposed. Revoke them.** The steps are in a restricted package outside this repository.

## What the audit found and repaired

| Id | Priority | Finding | Repair |
| --- | --- | --- | --- |
| D71 | P1 | The secret scanner had no pattern for Google keys, the kind that leaked | Patterns added; every new commit of a pull request is scanned |
| D72 | P1 | A crafted link to our own address sent the visitor to a foreign site | Only addresses inside the site are accepted |
| D73 | P1 | AI agents: five filters for sensitive data disagreed; two paths had none; nine digits without a name were accepted | One shared filter for all paths |
| D74 | P2 | Production had no general request limit for signed-in people | 600 requests a minute for each person and process |
| D75 | P2 | The print page of the public assistant wrote typed text without escaping it | Text is escaped |
| D76 | P2 | The website had no Content Security Policy, and unused browser features were not switched off | Policy written at build time; permissions header added |
| D77 | P2 | Calls to the main database service had no time limit | Given up after 20 s, files after 120 s; never repeated on their own |
| D78 | P2 | Some tax amounts were off by one cent, and some very large ledger amounts were refused | Calculated in whole cents |

## Test results

| Suite | Passed | Failed |
| --- | --- | --- |
| Unit and HTTP | 4,746 | 0 |
| Database (PostgreSQL) | 500 | 0 |
| Twelve unit suites again on PostgreSQL | 159 | 0 |
| Browser | 284 | **1** |

1 unit test needs a browser path and is skipped in the unit run; run with one, it passed. One browser test needs the development site and ran there.

**One browser test failed in the last complete run**, and the cause was not found: the audit log screen gave no answer for 20 seconds. Alone it passed 15 of 15 times. Report 13 has the details.

## Measured

On one desktop computer the server answered about 909 read requests per second. At 150 users at once, 95 of 100 answers came within 181 ms, without an error. It recovered in 484 ms after all database connections were cut. Report 11 explains the limits.

## What is not proven

- Nothing was tested on a hosted system. Staging does not exist.
- No provider was contacted.
- No outside security test was made. Engineering reviewed its own work.
- No tax professional confirmed the 2025 figures. Report 15 lists what to check.

20 gaps are open. Each waits for the owner, a professional or a provider: `16-owner-approval-package.md`.
