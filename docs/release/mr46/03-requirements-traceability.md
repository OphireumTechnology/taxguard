# 3. Requirements

## Product

| State | Number |
| --- | --- |
| Implemented but insufficiently tested | 70 |
| Requires human policy or regulatory approval | 68 |
| Implemented and validated | 60 |
| Missing or incomplete | 24 |
| Requires external infrastructure | 8 |

Source: `docs/taxguard-master-traceability.json`, 230 requirements. "Implemented and validated" is the strictest class: code, tests and a browser check.

## Portal features

57 features. Implemented and verified: 38, Blocked, owner approval: 10, Blocked, external dependency: 5, Implemented, partially verified: 4. See `portal-features.csv`.

## The tasks of MR46

| Nr | Task | State | Evidence or what is missing |
| --- | --- | --- | --- |
| 0 | MR45 check continued, not started again | Verified locally | Report 2 |
| 0.1 | Everything on drive D | Verified locally | Evidence in D:/TaxGuard/Verification. Windows and the apps write to C by themselves |
| 1.1 | MR45 result, 24 reports | Verified locally | Report 2; docs/release/mr45 |
| 1.2 | 25 gaps compared, D111 to D115 proven | Verified locally | Reports 2 and 4 |
| 2.1 | All 83 places that send requests | Verified locally | Report 6 |
| 2.2 | No financial change twice after a lost answer | Verified locally | Report 6; browser test 25 |
| 2.3 | The 12 effects without protection | Verified locally | Report 6 |
| 3.1 | Audit log tested from browser to database, 500,000 entries | Verified locally | Report 7 |
| 3.2 | Cause of the stall | Partly | Not reproduced. Stays open (R23) |
| 4.1 | All ways into AI, one filter, made-up secrets | Verified locally | Report 8. Encoded numbers are not found |
| 4.2 | Agents cannot approve, file, pay or change other data | Verified locally | Report 9 |
| 4.3 | A real model | Waits for the owner | No account, terms or budget |
| 5.1 | List, way to replace, checks for the exposed keys | Verified locally | Report 10; details only in the restricted package |
| 5.2 | Keys revoked | Waits for the owner | **Open.** Only the owner can do it |
| 6.1 | Migrations: interrupted, twice at once, beside readers | Verified locally | Report 12 |
| 6.2 | Permissions, clients, backup, double sending, 240 mixed changes | Verified locally | Reports 11 and 13 |
| 6.3 | The same on a hosted database | Waits for the owner | No staging |
| 7.1 | Portals: every menu and tab opened | Verified locally | `menu-sweep` in the complete check |
| 7.1b | Portals: buttons pressed | Partly | 990 buttons, reports 14 to 17. Not the bookkeeper: those buttons are off until records exist. The browser tests use them |
| 7.2 | Stages 1 to 8 | Verified locally | Local, synthetic data |
| 7.3 | Stages 9 to 18 in production | Waits for the owner | D13, tax rules, providers |
| 7.4 | Tax arithmetic | Verified locally | Report 11 |
| 7.5 | Tax rules confirmed | Waits for others | CPA (R7) |
| 7.6 | Real providers | Waits for others | None connected |
| 8 | 125, 126 and 127 combined and compared | Verified locally | Report 19 |
| 9 | All final checks on one version | Verified locally | `evidence/verification-manifest.json` |
| 10 | 25 reports | Verified locally | This folder |

"Verified" means a repeatable check on the tested code with synthetic data. As a file: `requirements-traceability.csv`.
