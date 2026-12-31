# Claude: coordination record

Protocol read and acknowledged: `docs/development/unified-agent-sync.md` at `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`. **State: PARTIAL SYNC. Staging and production: NO-GO.**

Run ID `claude-md56-20261231`. Third version of this record. Next update: when the complete check of `0412d13a` ends.

## Work in progress

| | |
| --- | --- |
| Baseline | `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` (`claude/mr50-integration`) |
| Branch | `claude/master-development-56.0`. **Not published yet**: it follows after the complete check |
| Scope | Case work papers and review list, sign-in and recovery, server answers, integration of work the owner's order 56.0 named |

| Commit | Content | Evidence |
| --- | --- | --- |
| `4384e1634c6acce92e0fa6da57c9ca688ed0b4cd` | Antigravity MR51 to MR57 and UI phase 1 combined with MR50 | Covered by the check of `963e3986` below |
| `4eaad39ef6da9705f9e04de1865e2014edada971` | Agent repairs of the A09 branch as it was at `899308a5` | Covered by the check of `963e3986` below |
| `963e39866e414648cc3f81bcbcd3bd81505145f3` | Work papers with independent review; list of what waits | Local complete check: 31 of 37 parts passed, **1 failed (security: one address answered 500)**, 5 not finished |
| `28bd11be9cc95dd09bb4bc292df273ea1bd44a91` | Recovery of administrators bound to a real link; the 500 repaired | Local: security 5,277 requests, 0 findings; 52 unit tests and 3 browser tests passed. Covered by the check of `0412d13a` |
| `405c613ef7b00462ec6d1604057f2b6cac2a0ac4` | UI phase 2 (`82911647`) merged, approved by the owner on 2026-12-31 | Local: types clean, 202 related unit tests passed, 1,864 buttons examined |
| `f64725c8` to `68aa33f608ef066b2da5431f6ebba64fb17a816f` | The six A10 commits `899308a5..d2d3f738`, unchanged and with their author, same approval | Server change identical line for line |
| `487eb1e25e1a6648789bf6d98d244769606d8048` | Times of a job as exact text (see below) | Local: 1,897 unit tests (1 skipped) and 178 database tests of the agents passed. Covered by the check of `0412d13a` |
| `0412d13ac65d9b06a310fe2c2b27ccbb6d412795` | UI phase 3 (`a34640d9`) merged, approved by the owner on 2026-12-31 | Local, before the generated file was renewed: all unit tests, 6,267 passed, 1 skipped, 2 failed only because of that file; after renewing it those pass. **Complete check waits for the running one** |

Checked for secrets: every line added since `main`, 0 findings (high-confidence patterns). No GitHub check has run on these commits. Everything was tested with invented data on one computer; nothing is hosted.

## Contracts changed

- New: migration proposal `20261228090000_taxguard_case_workpapers.sql` (applied nowhere) and the addresses for work papers and the review list under the tax engine.
- Refusals with very long input answer with their reason code and the usual status, no longer with 500.
- `SqlWorkforceStore` returns `created_at` and `updated_at` of a job as text with microseconds, as `WorkforceJobRecord` says.
- No existing address, field or permission was removed.

## Files where we may meet

| File or area | Other contributor | Finding | Proposal |
| --- | --- | --- | --- |
| `AdminPasswordResetPage.tsx` | Antigravity, phase 3 | Combined. Our logic and their colours are both kept, and the strength bar moves again. Thank you | Nothing open |
| `docs/taxguard-master-traceability.json` | All | Generated; conflicts each time | Never merge by hand. Generate it again |
| `a10DuplicateWorkflow.ts` and the A09/A10 tests | Cloud AI workforce | Their six new commits are taken over unchanged. **For them:** their branch still returns the times of a job as the driver gives them. The pilot test with PGlite then fails with `A10_PROCESSING_UNCONFIRMED`, because PGlite gives date objects; the production driver only loses the microseconds | They stay the owner. Please take the change of `sqlWorkforceStore.ts` from `487eb1e2` once it is published |

## Proposed integration order

**Steps 1, 2 and 5 are done on the local branch, approved by the owner on 2026-12-31. The others are not, and each needs its own approval.** Conflicts were counted by a trial merge with `28bd11be`.

| Step | Source | Commit | Conflicts | How |
| --- | --- | --- | --- | --- |
| 1, done | UI phase 2 | `82911647dfa150cc3497f6b11539b9a3e1ff3a8a` | 1, the generated file | Merge, generate the file again, browser and accessibility tests |
| 2, done | A10 changes `899308a5..d2d3f738` | `d2d3f738e1827b9a5426fca932ad9b17dd0307de` | 48 as a whole branch | Take only the six new commits. Not the whole branch: A12 to A26 there carry tax amounts for 2026 that no CPA approved |
| 3 | Independent audit | `97e18b2b1dedd443748023702796425612bf7fca` | 5 | Its function is contained in MR50 in another form. Nothing to merge; the owner may close it |
| 4 | A10 stream | `82d7b1b6abf7b323d672f80c22952188c8cad657` | 2 | Compare what is left with step 2 before anything is taken |
| 5, done | UI phase 3 | `a34640d9c87d3195826cf20e312f038078c64be3` | 1, the generated file | Merged, generated again. Please base further interface work on `claude/master-development-56.0` once it is published |

Then the complete check on one commit, the checks at GitHub, and an independent review.

## Blockers

| What | Who |
| --- | --- |
| Two exposed Google keys are not revoked. No value and no place is named here | Owner |
| Official database (D13), approval of migrations, staging | Owner |
| Tax rules for 2025 and 2026 | CPA |
| Approval of steps 3 and 4, and of any merge into `main` | Owner |
| The local AI readiness check exists only as uncommitted files on one computer. We did not touch it | Its author |
