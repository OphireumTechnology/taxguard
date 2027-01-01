# 27. Requirements

| State | Number |
| --- | --- |
| Implemented but insufficiently tested | 70 |
| Requires human policy or regulatory approval | 68 |
| Implemented and validated | 60 |
| Missing or incomplete | 24 |
| Requires external infrastructure | 8 |

Source: `docs/taxguard-master-traceability.json`, 230 requirements and 112 controls among them. A test compares it with the files.

**No state changed.** The diagnostics are a tool around the product. They complete none of these requirements by themselves.

## The tasks of MR49

| Nr | Task | State | Evidence or what is missing |
| --- | --- | --- | --- |
| 1 | Latest commits and checks at GitHub read; MR47 and MR48 closed | Verified locally | Reports 2 to 4 |
| 2 | 60 agents, 17 questions each | Partly | All asked. Two questions stay open for every agent or for some: use in production, and the tax law named |
| 3 | 10 diagnostic modules | Verified locally | Reports 9 and 10. Fixed rules only, no language model |
| 4 | Command center for administrators | Verified locally | Report 20. Local; in production closed until its migration is approved |
| 5 | Controlled repair in 9 steps | Verified locally | Report 9. A tool may repair one kind only: generated files in a development copy |
| 6 | Open gaps from the task | Partly | Report 28 names each one |
| 7 | Complete check | Verified locally | Report 26 |
| 8 | 30 reports | Verified locally | This folder |

Each line with its proof: `requirements-traceability.csv`.
