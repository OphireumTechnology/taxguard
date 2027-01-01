# 3. Requirements

| State | Number |
| --- | --- |
| Implemented but insufficiently tested | 70 |
| Requires human policy or regulatory approval | 68 |
| Implemented and validated | 60 |
| Missing or incomplete | 24 |
| Requires external infrastructure | 8 |

Source: `docs/taxguard-master-traceability.json`. A test compares it with the files.

| Count | Result |
| --- | --- |
| Requirements | 230 |
| Agents | 61, A00 to A60. A39 is reserved |
| Stages | 18 |
| Roles with their own workflow | 7 |
| Governance and security controls | 112 |
| Migrations | 145 |
| Addresses of the server in the list | 248 |

"Implemented and validated" is the strictest class. The rows of stages 14, 16, 17 and 18 now name the new code and tests. **Their state did not change:** the approval, policy or provider that they need is still missing.

## The tasks of MR48

| Nr | Task | State | Evidence or what is missing |
| --- | --- | --- | --- |
| 1 | State read, uncommitted work kept, MR47 finished first | Verified locally | Report 2 |
| 2 | Pull requests 124 to 129 read and combined where they add something | Verified locally | Report 19 |
| 3 | 230 requirements, 112 controls, 18 stages, 7 roles, 61 agents recounted | Verified locally | Report 3 |
| 4 | Every address of the server put into a class | Verified locally | Report 6 |
| 4.1 | Replace stores that live only in memory | Partly | Letters, renewal and seal are new. The others wait for a decision; report 6 names it for each |
| 5 | Database: order, interruption, way back, indexes, rights | Verified locally | Reports 7, 11, 12 |
| 5.1 | Apply to a hosted database | Waits for the owner | No permission, no staging |
| 6 | 18 stages | Partly | Stages 14, 16, 17 and 18 have new parts. Report 4 |
| 7 | Sign-in and portals for seven roles | Partly | Reports 14 to 17. Local; real sign-in service missing |
| 8 | AI agents; A39 stays reserved | Verified locally | Report 9. None is switched on |
| 9 | Accounting, invoices, credits, reports | Verified locally | Local, synthetic data |
| 9.1 | Real payments | Waits for others | No provider |
| 10 | Search for defects in the whole system | Partly | 5 found and repaired. A search never proves that none is left |
| 11 | Double sending: same person, other person, other client, other practice, at once, lost answer | Verified locally | Report 13 |
| 12 | Security | Partly | Own check only; report 8 |
| 12.1 | Exposed keys | Waits for the owner | **Open.** Report 10 |
| 13 | Brand, prices, telephone number unchanged | Verified locally | "branding" check |
| 14 | All named test commands | Verified locally | Report 21 and `verification-manifest.json` |
| 15 | 25 reports, continuation | Verified locally | This folder |
