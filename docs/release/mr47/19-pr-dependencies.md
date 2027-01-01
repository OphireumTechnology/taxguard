# 19. Pull requests 126 and 127

| | 125 | 126 | 127 |
| --- | --- | --- | --- |
| Commit | `b633a7a2` | `1aaff269` | `915bb7e7` |
| State | Draft | Draft | Draft |
| Can GitHub merge it? | Yes, into `main` | **No, conflicts with 125** | Yes, into 126 |
| Content | Everything up to MR47 | Safer start of the production server | Proof from outside for signed returns, 1 migration |

## Conflicts of 126

Four files: the list of requirements, `scripts/production-boundary-smoke.mjs`, `src/server/productionApp.ts` and `src/server/tax/taxCalculationEngine.ts`. 127 adds six generated lists of migrations. We solved them on a local branch (`f46122ae`), which is not pushed, and tested the combination:

| Check | Result | Tests passed | Failed | Skipped | Seconds | Earlier attempts |
| --- | --- | --- | --- | --- | --- | --- |
| typecheck | PASSED | - | - | - | 34 | None |
| build | PASSED | - | - | - | 13 | None |
| unit | PASSED | 5173 | 0 | 0 | 342 | None |
| db1 | PASSED | 203 | 0 | 0 | 623 | None |
| db2 | PASSED | 194 | 0 | 0 | 470 | None |
| db3 | PASSED | 190 | 0 | 0 | 560 | None |
| functions | PASSED | 223 | 0 | 0 | 124 | None |
| e2e-default | PASSED | 193 | 0 | 1 | 2237 | None |
| e2e-provider | PASSED | 68 | 0 | 0 | 682 | None |
| e2e-superadmin | PASSED | 30 | 0 | 0 | 63 | None |
| e2e-audit | PASSED | 21 | 0 | 0 | 345 | None |

| Question | Answer |
| --- | --- |
| Migrations together | 140; the new one comes after those it needs |
| The guide for migrations | It must name one file more after 127. Done on the local branch; a test reminds of it |
| Weaker protection? | None found. 126 refuses to start with development settings, where 125 only writes a warning |

**Recommended order, after approval:** 125, then 126, then 127. Repeat the complete check after each step. **Nothing was merged.**

Other open pull requests: 124 and 128 are already covered by 125 for all 18 stages. The older ones were not looked at in this round.
