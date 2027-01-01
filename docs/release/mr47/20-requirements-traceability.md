# 20. Requirements

## Product

| State | Number |
| --- | --- |
| Implemented but insufficiently tested | 70 |
| Requires human policy or regulatory approval | 68 |
| Implemented and validated | 60 |
| Missing or incomplete | 24 |
| Requires external infrastructure | 8 |

Source: `docs/taxguard-master-traceability.json`, 230 requirements with their code and tests. "Implemented and validated" is the strictest class: code, tests and a browser check. The number did not change: MR47 made existing parts safer.

## Portal features

57 features. Implemented and verified: 38, Blocked, owner approval: 10, Blocked, external dependency: 5, Implemented, partially verified: 4. See `portal-features.csv`.

## The tasks of MR47

| Nr | Task | State | Evidence or what is missing |
| --- | --- | --- | --- |
| 01 | Baseline: commit, pull request, checks, report 21, fixed-clock repair | Verified locally | Reports 2 and 3 |
| 02 | All 28 gaps compared with the code; new ones looked for | Verified locally | Report 4; 7 defects and 2 gaps found |
| 02.1 | A chain from requirement to test and gap | Verified locally | Report 20; `requirements-traceability.csv` |
| 03.1 | Four portals, stages 1 to 8 | Verified locally | Reports 6 to 10, synthetic data |
| 03.2 | Stages 9 to 18 in production | Waits for the owner | D13, tax rules, providers |
| 03.3 | Sign-in, isolation, timeouts, limits, double sending | Verified locally | Reports 11 and 18 |
| 03.4 | The turn of the year | Verified locally | All unit tests with the clock at 4 January 2027 |
| 04.1 | Scan of files, website and all commits since `main` | Verified locally | Report 11 |
| 04.2 | Exposed keys revoked | Waits for the owner | **Open.** Only the owner can do it |
| 04.3 | Security test by an outside person | Waits for others | No order given |
| 05.1 | All migrations: order, interrupted, twice at once, back | Verified locally | Reports 13 and 14 |
| 05.2 | Backup and restore | Verified locally | Local; report 14 |
| 05.3 | The same on a hosted database | Waits for the owner | No staging |
| 06.1 | All 37 checks on one commit | Verified locally | Report 17 |
| 06.2 | Tests that depend on time, repeated | Verified locally | Report 18 |
| 07 | 126 and 127 reviewed and combined | Verified locally | Report 19 |
| 08 | GO or NO-GO | Verified locally | Reports 21 to 23: NO-GO |
| 09.1 | A CPA confirms the tax rules | Waits for others | R7, R30 |
| 09.2 | Real providers | Waits for others | None connected |
| 10 | 24 reports | Verified locally | This folder |

"Verified" means a repeatable check on the tested code with synthetic data. Tasks, gaps and defects in one file: `requirements-traceability.csv`.
