# 4. Branches

496 branches were compared with `4f1d6060`: 408 at GitHub, 88 on this computer. Nothing was deleted, rewritten or merged into `main`. Each one: `03-GITHUB-BRANCH-INVENTORY.csv`.

| Class | At GitHub | Local |
| --- | --- | --- |
| Active development | 14 | 4 |
| Awaiting approval | 67 | 1 |
| Duplicate | 1 | 27 |
| Historical | 28 | 0 |
| Integrated | 283 | 30 |
| Local-only | 0 | 26 |
| Requires investigation | 1 | 0 |
| Superseded | 14 | 0 |

## Combined here

| Source | Result |
| --- | --- |
| MR47 to MR50, pull requests 125, 126, 127, 131, 133, 134 | Contained |
| Antigravity MR51 to MR57 and pull request 132 | Contained since `4384e163`, with four repairs |
| Page design, part 1 (`e9b78b00`) | Contained since `4384e163` |
| Page design, part 2 (`82911647`) | Merged in `405c613e`, approved by the owner on 31 December 2026 |
| Page design, part 3 (`a34640d9`) | Merged in `0412d13a`, approved by the owner on 31 December 2026. Its later one-line repair `42fe8917` is the same as D182 here |
| `review/a09-verified-collection-20261226` | Taken over in `4eaad39e` up to `899308a5`; its six later A10 commits (to `d2d3f738`) unchanged, approved by the owner on 31 December 2026. Not taken: A12 to A26, because they carry tax amounts for 2026 that no CPA approved (R30) |
| Pull requests 128, 129, 130 | Same function contained; the single commits differ |

## Compared in this round

Eight more branches held changes that nobody had asked for in a pull request. Six are contained in the same or a later form. The two about password recovery of administrators led to five repairs (D175 to D179).

Another 67 branches have an open pull request, most of them from October to early December. A count of changes above 0 means "not contained in the same form"; it does not prove that a function is missing. The owner can close those that are no longer wanted.

## Work of others that was not touched

Several folders on this computer hold changes that were never stored in git. `WORKSPACE-INVENTORY.md` counts them. They belong to someone who may still be working on them. Please have them stored in a branch.

Published during this check and therefore not contained: A10 claim authority, A11 to A17 and the design batches for 57.0 and 58.0. They are combined in the 57.0 branch, which has its own check.
