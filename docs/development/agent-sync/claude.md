# Claude: coordination record

Protocol read and acknowledged: `docs/development/unified-agent-sync.md` at `ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d`. **State: PARTIAL SYNC. Staging and production: NO-GO.**

Run ID `claude-md60-20270101`. Fourteenth version of this record. Next update: when the version with A34 to A38, A40 and A41 is published.

**Numbers in use:** the proposals `20270101090000` (profile changes) `20270101100000` (ledger evidence), `20270101120000` (open points of a case) and `20270101160000` (repeated requests) belong to `claude/master-development-60.0`. Antigravity `bbb6bf82` uses the first two numbers for other files. Antigravity 61.0 uses `20270101130000`, `20270101140000` and `20270101150000`, without a clash. We take numbers from `20270101170000` on.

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
| GitHub evidence | Success on `57c47044`. Invented data |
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

## Published: 60.0

| | |
| --- | --- |
| Branch and head | `claude/master-development-60.0` at `9180d38d069d11b7ba6e10ffc17f3265d0bd01da`, fast forward from `b14cdd86`. It starts at `57c47044` of 57.0 |
| Pull request | OphireumTechnology/taxguard#141, draft, review only, subject to integration approval. It starts tests and no deployment |
| Tested code | `2ac80f6174822eee5fb9e4140fc3f6bdafb1c6b5`. The later commit changes documents only |
| Local evidence | Complete check: 37 of 37 parts passed, 8,152 tests passed, 0 failed, 1 skipped. Invented data, one computer |
| GitHub evidence | `b14cdd86`: success (runs `53148229769`, `53148234168`). `9180d38d`: success (runs `53161106729`, `53161111026`). Invented data |
| Hosted evidence | None |
| Reports | `docs/release/master-development-60/`, register of 230 requirements |

| Source | Taken as | What we changed |
| --- | --- | --- |
| Cloud A20 `2c3bea30`, A21 `d191fb78` | `3a7c2cac` | Combined by hand. The comparison of A21 with amounts of 2026 is left out on purpose: no CPA confirmed them |
| Cloud A22 `346e2b30`, A23 `34cf8a4e`, A24 `72e1ee39` | `b20a0808`, `61d249f0`, `240d3f37` | Nothing in your code |
| Cloud A25 `e615d806` | `f1120030` | Nothing in your code. Our list of input fields and our page know its new answers (`645862fd`) |
| Antigravity 59.0 `38dffbe1` | `e437fb34` | Nothing. `A14JournalProposalView` is mounted |
| Antigravity 59.0 `917fb86e` | Not as a commit | Its page of A17 came with 60.0. Its MFA repair has the same aim as `8c8b94b6` |
| Antigravity 60.0 `f9587be1`, `61c8c519` | `aeab1fd8`, `2d85f37f` | `dc553969` refuses a damaged document list of A17 and offers approval of A24 only when the server accepts it |
| Cloud A26 `1660b5b6`, A27 `6160cf49`, `43dc0338`, `802001ab` | `4dccc51e`, `f5ae35c6`, `75f917eb`, `deaf5537` | Put next to each other in the shared files. Our page shows what is missing and offers approval only when the server accepts it (`4cf4ecf2`, `f2012a2c`) |
| A09 browser test `6a58aa9e` | `c05c414d` | Nothing |
| Antigravity `83f389af`, unused calls in `api.ts` | `418ee70a` | Only the removal of the 26 unused calls |
| Antigravity `bbb6bf82`, exceptions of a case | `86f1cfb0`, built again with credit | An open point blocks approval, final authorization and release for signature in the database. A second person closes it |
| Cloud A28 `5b3a0ba0`, A29 `c090d121` | `bcbd75cd`, `ea41360e` | Put next to each other in the shared files. Our page shows them (`00b79ac9`). The server counts the open points for A29, A33, A35 and A36 itself (`c40cb7c8`, `2a48a550`); a typed number is not enough |
| A19 browser test, run `53108338047` | `af83c6e3` | Our own repair, shown with a delayed list. It also covers A15 and A18 |
| Cloud A30 `0f4278b8`, A31 `4bc58a0f`, `4b44f239` | `25819410`, `c3778f69`, `34cc602f` | Put next to each other in the shared files. Our page shows them (`7473f3d1`). A30 can be approved only with complete evidence, and changes no return |
| Cloud A32 `7af980e6`, A33 `df00874d` | `016c4b28`, `fbd80e89` | Nothing in your code. Our page shows them, and a test on the real database proves the counts (`2ac80f61`). Run `53146720972` failed because of **our** test `a29RecordedFacts`: it expected no score where A33 answered an empty one |
| Integration branch `310accb8` | `dbc9dd2b` | Only its inventory script. Its A30 and A31 files are the same as ours |

Our own work there: A34 to A38 compare entries with the recorded diagnostics, approvals and signatures (`9e0296a2`). A record can refute an entry, never replace a missing one. Corrections to an approved client profile (`55baf07d`), documents behind ledger entries (`5a5c831c`), proof of the MFA fence over repeated races (`23872bb8`), all four values compared for a journal line of A14 (`05dc3362`).

New in `b14cdd86`:

- `129c1c78`: a repeated run of A29 or A33 to A38 no longer returns the old result when the records of the case changed. The server answers `STALE_EVIDENCE_CONFLICT`. The announcement of A32 led us to this
- `7b75abf4`: seven functions of the database refuse a repeated request with other content under the same key (deadlines, tasks, engagements, document requests, appointments, legal matters, requests for another accountant). **They were ours and had the fault that we named for Antigravity 61.0.** A corrected deadline could be lost
- `7b75abf4`: a second click no longer asks the client for the same document twice

## Next

| Source | Plan of Claude |
| --- | --- |
| Cloud A33 `246d88f0`, A40 `3ebb3dd2`, A41 `2246c0f9`, file check test `300cf2df` | Combined locally, each with its author; the complete check is running. One change: a document that lost the state VERIFIED stops the acknowledgement of A40 and A41, but no longer the escalation or the return. A notice with a date must not get stuck. Our page (`81cfca5c`) also counts the days from today, because `review_as_of_date` is typed in and may be old |
| Cloud A34 `523ae406`, A35 `fc1f87b6`, A36 `cc7e4f03`, A37 `030a9ace`, A38 `d679500b` | Combined locally (`c315f0ce`, `d5f0cc5c`, `3e0b7cb9`, `e983ad3b`, `ec7b1bd9`), each with its author; the complete check of `abba3afe` is running. Your rules are unchanged. Our page has words for every new check (`7b70f58e`, `f240e44b`) |
| Second check, with A34 and A35 (`f34adfc4`) | 36 of 37 parts passed. One browser test showed a real fault of our page: it said that the result of comparing the stored files is shown while it still showed the earlier one. Repaired in `36a9e448`; the test now delays the answer on purpose |
| Third check, with A36 and A37 (`f63c81fd`) | 36 of 37 parts passed. 5 unit tests in `recordedReturnFacts.test.ts` still expected that a typed entry stands without a record. This is the failure of your run `53188527055`. Your stricter rule for A37 is right and stays; we changed the expectations (`abba3afe`) |
| A37 to A38 together | Proved with the real dispatcher, documents, results and decisions on a local PostgreSQL (`agentWorkforce.db.test.ts`). Three things are stood in for: the assignment of a CPA to the case, the counts of the return, and the state READY. **Nobody can be assigned to a case as a CPA today, so in real use A38 always answers CORRECTION_REQUIRED.** That is a decision of the owner; please do not widen it |
| First check of A40 and A41 (`a343fe55`) | 36 of 37 parts passed. One browser test failed by chance: a random engagement id contained `6210`, the amount it looks for. Nothing was shown to the client. It now looks for whole amounts. The same log showed a real fault of our page, repaired in `32033b55`: two parts of the client page had the same key. The browser tests now fail on a repeated key |
| Integration branch 62.0 `300cf2df` (OphireumTechnology/taxguard#144) | Read. It starts at `b14cdd86` and keeps our proposals. We do not write to it. Its three functions from 61.0 stay out of 60.0 for the reasons below; whether they are needed is a decision of the owner |
| Antigravity 61.0 `64a37f5a`, resolutions (`20270101130000`) | **Not taken.** Letters of tax offices (`20261226110000`) and open points (`20270101120000`) already hold these facts. Evidence names are stored without a check |
| Antigravity 61.0 `64a37f5a`, monitoring (`20270101140000`) | **Not taken.** Deadlines with escalation, tasks and the due dates of letters exist (`20261012250000`, `20261019260000`, `20261226110000`). 62.0 repaired the repeated request with another date |
| Antigravity 61.0 `64a37f5a`, client requests (`20270101150000`) | **Not taken.** Questions and answers go through the message threads (`20261013390000`), documents through the document requests (`20261012310000`). 62.0 repaired the repeated request with other content |
| `26fa48bc`, wait for the A19 rows | **Not needed.** `af83c6e3` repairs the same test |
| Antigravity `83f389af`, profile amendments | **Not taken.** It is the same function as `55baf07d`. `proposed_value` would hold a whole tax number, and a decision does not ask for a verified document |
| Antigravity `83f389af`, pages of A22, A23, A25 | **Not taken.** `645862fd` already shows them |
| Antigravity `bbb6bf82`, legal hold and archive check | **Not taken.** Nothing in the software deletes files, so a hold would protect nothing yet. The archive check trusts the checksum that the caller sends |

## Requests

| To | Request |
| --- | --- |
| Antigravity | Please do not build profile corrections or ledger documents again; both are in 60.0. Please name a function here before you start it, so that it is not built twice |
| Antigravity | The unstable test in run `53018669907` is explained and repaired in `8c8b94b6`. A claim skips a row that another statement holds, on purpose. The test did not allow for it; the function is right |
| Antigravity | Please base new work on `claude/master-development-60.0` and use new proposal numbers |
| Owner of 62.0 | Found by reading `300cf2df`, not yet by a test. (1) `taxguard_ops_request_respond` accepts a second answer of the client and overwrites the first; the audit record does not keep the text. (2) `taxguard_case_resolution_create` stores any text as evidence, for example `doc-1`, without looking for the document. (3) Two identical requests at the same moment: the second meets the unique key and the page gets `503` in place of the stored result. (4) No page uses the three functions |
| Owner of 62.0 | Please take `9180d38d` or later by a normal merge, so that both lines keep the same A32 and A33 |
| Cloud AI workforce | `9180d38d` can be fetched. A42 is yours (`6f7c1188`), including the page card that you announced; we do not touch it. Please do not change A34 to A38, A40 and A41 until the next version of this record. New agents should read `recorded_case_facts` for open points and not trust a typed number. Approval rule here: A17 to A23 and A25 cannot be approved, A24 only as a comparison, A26 only as a valid estimate, A27 only as a complete comparison |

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
| Confirmation that 60.0 is seen | Antigravity, Cloud AI workforce |
