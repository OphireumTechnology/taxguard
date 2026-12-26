# 19. Pull requests 126 and 127

| | 125 | 126 | 127 |
| --- | --- | --- | --- |
| Commit | `98a91b10` | `1aaff269` | `915bb7e7` |
| State | Draft | Draft | Draft |
| Can GitHub merge it? | Yes, into `main` | **No, conflicts with 125** | Yes, into 126 |
| Content | Everything up to MR46 | Safer start of the production server | Proof from outside for signed returns, 1 migration |

We solved the conflicts on a local branch (`3b906fd6`), which is not pushed, and tested the combination.

| | 125 alone | 125, 126 and 127 |
| --- | --- | --- |
| Result | 37 of 37 checks passed, 0 failed. Tests: 6,247 passed, 0 failed, 1 skipped | 11 of 11 checks passed, 0 failed. Tests: 6,251 passed, 0 failed, 1 skipped |
| Migrations | 137 | 138 |

| Question | Answer |
| --- | --- |
| Order of the migrations | The new one comes after those it needs; the lists were rebuilt |
| Weaker protection? | None found. 126 refuses to start with development settings, where 125 only writes a warning |
| Interfaces | One new address; no existing one changed |

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| typecheck | PASSED | - | - | - | 34 | None |
| build | PASSED | - | - | - | 12 | None |
| unit | PASSED | 5163 | 0 | 0 | 337 | None |
| db1 | PASSED | 188 | 0 | 0 | 596 | None |
| db2 | PASSED | 184 | 0 | 0 | 461 | None |
| db3 | PASSED | 183 | 0 | 0 | 541 | None |
| functions | PASSED | 223 | 0 | 0 | 121 | None |
| e2e-default | PASSED | 191 | 0 | 1 | 2233 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 677 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 66 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 348 | None |

**Recommended order, after the owner's approval:** 125, then 126 (solve the conflicts as on the local branch), then 127. Repeat the complete check after each step. Nothing was merged.
