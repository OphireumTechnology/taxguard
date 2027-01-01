# 2. Requirements traceability (MR40)

The list below covers the MR40 brief. Earlier requirements stay in `docs/release/mr39/requirements-traceability.csv`. Controls, routes and database functions are mapped in `evidence/controls.csv`, `evidence/routes.csv` and `evidence/functions.csv`.

Verified locally: 24, Blocked: owner: 6, Partly: 3, Blocked: provider or outside person: 5, Does not apply: 1.

| Id | Requirement | Status | Evidence, or what is missing |
| --- | --- | --- | --- |
| 1.1 | Head, hosted checks, conflicts, branch protection of the pull requests | Verified locally | Report 14; MR39 head had 18 green checks and one skipped (preview database) |
| 1.2 | Audit of the fifteen MR39 reports; every result tied to its commit | Verified locally | This report, below; report 13 |
| 2.1 | Audit of the exposed keys without printing values | Verified locally | Report 3; restricted package |
| 2.2 | Files, history, configuration, logs and build output searched | Verified locally | Report 3. Hosted logs were not opened |
| 2.3 | Procedure for revocation, rotation, containment and recovery | Verified locally | Report 3; details with the owner |
| 2.4 | Automatic scanning and safe behaviour without credentials | Verified locally | D71; dependency and boundary checks |
| 2.5 | Keys revoked and use reviewed | Blocked: owner | Only the owner can do it |
| 3.1 | Connections, conflicting storage, structure, rights | Verified locally | Report 4 |
| 3.2 | Separation of practices, clients and tax years | Verified locally | Report 4; local database |
| 3.3 | D13 decision | Blocked: owner | Report 16, line 2 |
| 3.4 | Migration order; every rollback rehearsed | Verified locally | Report 9 |
| 3.5 | Rollback of pull request 127 repaired | Verified locally | Patch file; not pushed to that branch |
| 3.6 | Logical and physical backup and restore | Verified locally | Report 9; local |
| 4.1 | Every portal and stage audited; controls traced to functions | Verified locally | Reports 5 and 6; evidence/controls.csv |
| 4.2 | Portals complete for real use | Partly | Needs providers, approvals and closed gaps; reports 5 and 6 |
| 5.1 | Repeatable calculation, exact amounts, reports that cannot change, approval by a second person | Verified locally | Report 6 |
| 5.2 | Duplicate, simultaneous and repeated work | Verified locally | evidence/simultaneous-use.json |
| 5.3 | Cases and rules for the CPA | Verified locally | Report 15 |
| 5.4 | Tax rules confirmed | Blocked: owner | CPA |
| 6.1 | Inventory of agents and tools; least rights | Verified locally | ai-agent-inventory.csv |
| 6.2 | Hidden instructions, sensitive data, other clients, output, approval, failure, records | Verified locally | Report 7; stand-in model |
| 6.3 | Nine digits without a name evaluated | Verified locally | Report 7; one known limit |
| 6.4 | Answers of a real model | Blocked: provider or outside person | No provider |
| 7.1 | Limits, repeats, pause, repeat-safety, signatures and errors of every provider | Verified locally | Report 8; stand-ins |
| 7.2 | Real communication with a provider | Blocked: provider or outside person | No account; none claimed |
| 8.1 | Pull requests 126 and 127 reviewed and tested together with 125 | Verified locally | Report 14; local branch only |
| 8.2 | Merge | Blocked: owner | Owner |
| 9.1 | Staging prepared and rehearsed locally with invented data | Verified locally | Report 10 |
| 9.2 | Staging on a host | Blocked: owner | Owner; cost |
| 10.1 | Users at once, throughput, delay, uploads, duplicates, queue, interruption, processor, memory | Verified locally | Report 11; one desktop computer |
| 10.2 | Load on a real server | Blocked: provider or outside person | No staging |
| 11.1 | Internal security review by OWASP area | Verified locally | Report 12 |
| 11.2 | Independent assessment | Blocked: provider or outside person | No reviewer appointed |
| 12.1 | Every suite on one commit, with commands, times and exit codes | Partly | Ran on one commit; one browser test failed. Report 13 |
| 12.2 | Edge functions | Does not apply | The repository has none |
| 12.3 | Suites against real providers | Blocked: provider or outside person | No provider |
| 12.4 | Hosted checks on the final commit | Partly | On pull request 125; not known when this file was written |
| 13.1 | Eighteen reports | Verified locally | docs/release/mr40 |
| 14.1 | Production release | Blocked: owner | Report 18: NO-GO |

## Audit of the fifteen MR39 reports

| Finding | Correction |
| --- | --- |
| Test results came from several commits | MR40 ran everything on `d5af6fc7` |
| Report 8 said the secret scan was clean. The scanner had no pattern for Google keys, the kind that leaked | Patterns added (D71). The current files are clean with the new scan too |
| Report 9 said all agents refuse ID numbers. Two of five filters had gaps, and nine digits without a name were accepted | One filter for all (D73) |
| Report 9 said no agent has a filing tool. Agent A38 has a tool named `filing.prepare` | It only checks which forms are included and returns advice. It sends nothing. Agents still cannot file |
| Report 5 said no load test was made | Made; report 11 |
| Reports 8 and 13 did not mention a page policy or a general request limit | Both were missing, and are added (D74, D76) |

The other statements we checked again held.
