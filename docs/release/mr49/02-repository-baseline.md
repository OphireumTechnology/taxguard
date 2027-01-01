# 2. Where MR49 starts

| Question | Checked result |
| --- | --- |
| Base | MR48, `a34d6669`, checked as a whole before this branch was made |
| Branch | `claude/mr49-diagnostics`, pushed without force |
| Files changed since MR48 | 98: `evidence/changed-files.txt` |
| `main` | `2a63192b`, not changed |
| Merged, deployed or applied to a hosted database | Nothing |

## At GitHub

Read for `fa8223a7`, the tested code. Later commits that change only documents show their checks on the pull request.

| Pull request | Commit | Checks |
| --- | --- | --- |
| 125 | `c06bd13e` | 9 passed, 1 skipped |
| 126 | `1aaff269` | 8 passed, 1 failed, 1 skipped |
| 127 | `915bb7e7` | 9 passed, 1 skipped |
| 131 | `401e9cd4` | 9 passed, 1 skipped |
| 133 | `fa8223a7` | 9 passed, 1 skipped |

The failed check of 126 is known: that branch lacks a repair that MR48 contains.
