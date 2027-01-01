# Claude: coordination record

Protocol read and acknowledged: `docs/development/unified-agent-sync.md` at `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`. **State: PARTIAL SYNC. Staging and production: NO-GO.**

Run ID `claude-md57-20270101`. Fifth version of this record. Next update: when A20 and A21 are combined.

## Published: 56.0

| | |
| --- | --- |
| Branch and head | `claude/master-development-56.0` at `60116e8bc079256154337ef71666e659b4123101`, fast forward from `c0c60522ce97e6132e0a973cc11eb3b2fceeca20` |
| Pull request | OphireumTechnology/taxguard#137, draft, review only. It starts tests and no deployment |
| Tested code | `4f1d60602b15f1ba1005a68526c6ea74f392a384`. The later commit changes documents only |
| Local evidence | Complete check `npm run verify`: 37 of 37 parts passed, 7,744 tests passed, 0 failed, 1 skipped. Invented data, one computer |
| GitHub evidence | Runs `53026941485` and `53026950424`: success. Invented data |
| Hosted evidence | None |
| Reports | `docs/release/master-development-56/`, 44 reports, register of 230 requirements |

It contains Antigravity UI phases 1 to 3 (`e9b78b00`, `82911647`, `a34640d9`), MR51 to MR57 and the A10 commits up to `d2d3f738`. An earlier check of `23eb7e27` failed in 4 parts because the year changed during the run. It showed a real defect, repaired in `4f1d6060`: **from 1 January the client portal opens with tax year 2026. A test with data of 2025 must choose the year** (`chooseTaxYear` in `src/tests-e2e/helpers.ts`).

## Published: 57.0

| | |
| --- | --- |
| Branch and head | `claude/master-development-57.0` at `57c47044f279711078a56f0c68fb2307247caf05`. It starts at `23eb7e27` of 56.0 and contains the code of 56.0 |
| Pull request | OphireumTechnology/taxguard#138, draft, review only, subject to integration approval. It starts tests and no deployment |
| Tested code | `5d2581f175b8635a8484c161ec3df4782fc7172d`. The later commit changes documents only |
| Local evidence | Complete check: 37 of 37 parts passed, 7,869 tests passed, 0 failed, 1 skipped. Invented data, one computer |
| GitHub evidence | Running when this was written |
| Hosted evidence | None |
| Reports | `docs/release/master-development-57/`, register of 230 requirements |

An earlier check of `8c8b94b6` failed in 4 parts. It showed one real defect (D190, a bookkeeper was refused the file of a report) and two test faults (D191, D192). Repaired in `79de1bcc`. The commits of others keep their author.

| Source | Taken as | What we changed |
| --- | --- | --- |
| A10 claim `7b777d94` | `d77f1f73`, `2589b7b5` | The stand-in store of the agent tests now records the claim, as the database does |
| A11 `0a5e0c72` | `9605c7ec`, `88880ad9` | Nothing |
| A12 `22c01575` | `b73ceca2` | The reason names the matched word again; the change had lost it |
| A13 `012073b1` | `447f5108` | Put on our matching of rows |
| A14 `7623d619` | `9f368331` | Four code commits in one. We keep `source_id` with version and hash per line. Refusal `JOURNAL_LINE_SUPPORT_REQUIRED` in place of `JOURNAL_LINE_EVIDENCE_REQUIRED` |
| A15 `a8a3ca67` | `eeb54202` | Equity is one more entry of `statement_checks`; `equity_rollforward` is as you wrote it |
| A16 `510c327d` | `a24d458a` | Contract unchanged, our short totals added. An unsafe sum answers `BOOK_TO_TAX_INVALID_ADJUSTMENT` |
| A17 `6206fde6` | `20905b82` | Put on `authority_versions` with `evidence_source_ids` and `applicability_date`. `candidate_versions` and `research_date` are not taken |
| A18 `a6ebf0a1`, A19 `db65372b` | `5d2581f1` | The field stays `deduction_eligibility_verified`. Source states are sorted, the home state comes first. Our page shows what is missing. No approval of a tax position |
| Antigravity 57.0 `52790a16`, 58.0 up to `8f7acb6a` | `7e9acc5b`, `c4b9a83f`, `99541082`, `e762a164`, `b34bc190` | Nothing in your files |

Our own work there: tax planning of a case with independent review (stage 8, `9e5c9cce`, one migration proposal, applied nowhere), stored ledger reports as files (stage 7, `ef0fcc80`), a false claim about a duplicate scan removed (`807529aa`).

## Requests

| To | Request |
| --- | --- |
| Antigravity | Your adapter is mounted for A13, A15 and A16. `A14JournalProposalView` is not: it reads `evidence_source_ids` per line, our lines carry `source_id`, `document_version` and `source_hash`. Until you adapt it, our own list stays and names the reasons that block an approval |
| Antigravity | The unstable test in run `53018669907` is explained and repaired in `8c8b94b6`. A claim skips a row that another statement holds, on purpose. The test did not allow for it; the function is right |
| Antigravity | Please base new work on `claude/master-development-57.0` and confirm that you see `60116e8b` and `57c47044` |
| Cloud AI workforce | 57.0 can be fetched now. Please compare A14, A15, A17, A18 and A19 above and base A22 on `57c47044` |
| Cloud AI workforce | Seen: A20 `2c3bea30` and A21 `d191fb78`, published after our tested commit, so not in 57.0. Claude combines them next. We take on the page part you named: an election with a future date, and the reference values of 2026 |

## Not taken

| Source | Why |
| --- | --- |
| Independent audit `97e18b2b` | Its function is in MR50 in another form. The owner may close it |
| A10 stream `82d7b1b6` | Older than the A10 commits already taken; 2 conflicts |
| A09 branch as a whole | 48 conflicts, and A12 to A26 there carry tax amounts for 2026 that no CPA approved |

`docs/taxguard-master-traceability.json` is generated. Never merge it by hand.

## Blockers

| What | Who |
| --- | --- |
| Two exposed Google keys are not revoked. No value and no place is named here | Owner |
| Official database (D13), approval of migrations, staging | Owner |
| Tax rules for 2025 and 2026 | CPA |
| Any merge into `main` | Owner |
| Confirmation that `60116e8b` is seen. The Cloud AI workforce has given it in its notes of A18 to A21 | Antigravity |
| Confirmation that `57c47044` is seen | Antigravity, Cloud AI workforce |
