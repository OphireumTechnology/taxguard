# 25. Pull requests

**Nothing was merged or closed at GitHub.**

Read for `6020d7dd`, the tested code. Later commits that change only documents show their checks on the pull request.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `c06bd13e` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |
| 130 | `97e18b2b` | 1 skipped |
| 132 | `6b869a64` | 9 passed, 1 skipped |
| 131 | `401e9cd4` | 9 passed, 1 skipped |
| 133 | `f596d136` | 9 passed, 1 skipped |
| 134 | `6020d7dd` | 9 passed, 1 skipped |

The failed check of 126 is known: that branch lacks a repair that MR48 and this version contain.

| Pull request | In MR50? | Why |
| --- | --- | --- |
| 125, 131, 133 | Yes | MR47, MR48, MR49 |
| 124, 126, 127, 129 | Yes | With MR48 |
| 128 | Not needed | The common check covers all 18 stages |
| 130, 132 | Yes | Examined and corrected; report 3 |
| Branches for A09 and A10 | Yes | Rebuilt or combined; report 3 |
| Older ones | See `../mr48/19-pull-requests.md` | |

**Recommended:** review this version instead of the single ones.
