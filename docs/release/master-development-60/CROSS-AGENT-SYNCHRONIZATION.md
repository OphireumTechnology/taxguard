# Work of the three teams

The branch starts at `57c47044` (57.0). The commits of others keep their author. No pull request was merged, nothing was pushed to `main`, nobody's branch was changed.

| Source | Taken over as | Note |
| --- | --- | --- |
| Antigravity 59.0 `38dffbe1` | `e437fb34` | Page of A14 |
| Antigravity 59.0 batch 1 `917fb86e` | Not as a commit | Its page of A17 came with 60.0. Its repair of the MFA test has the same aim as ours (`8c8b94b6`) |
| Antigravity 60.0 `f9587be1` | `aeab1fd8` | Page of A17 |
| Antigravity 60.0 batch 2 `61c8c519` | `2d85f37f` | Pages of A14, A17, A24 and its count of addresses |
| Cloud A20 `2c3bea30`, A21 `d191fb78` | `3a7c2cac` | Combined by hand |
| Cloud A22, A23, A24 | `b20a0808`, `61d249f0`, `240d3f37` | Code unchanged |
| Cloud A25 `e615d806` | `f1120030` | Code unchanged; our page shows its new answers |
| Cloud A26 `1660b5b6`, A27 `43dc0338` | `4dccc51e`, `75f917eb` | Code unchanged except for the places where both met; our page shows their new answers |
| Cloud A28 `5b3a0ba0`, A29 `c090d121` | `bcbd75cd`, `ea41360e` | Code unchanged except for the places where both met; our page shows them, and the server adds the facts on record to A29 |
| Cloud A30 `0f4278b8`, A31 `4bc58a0f`, `4b44f239` | `25819410`, `c3778f69`, `34cc602f` | Code unchanged except for the places where both met; our page shows them |
| Cloud A32 `7af980e6`, A33 `df00874d` | `016c4b28`, `fbd80e89` | Code unchanged; our page shows them and a test on the real database proves the counts (`2ac80f61`). One test of ours expected a missing score instead of an empty one |
| Integration branch `310accb8` | Its inventory script | Its A30 and A31 files are the same as ours. Its wait for A19 is not needed after `af83c6e3` |
| `6a58aa9e` and `ce059411` | One commit | The browser test of A09 that failed by chance |
| Antigravity 60.0 batch 3 `83f389af` | `418ee70a` | Only the removal of 26 unused calls |
| Antigravity 60.0 batch 4 `bbb6bf82` | `86f1cfb0` | The idea of a stored exception; written again with a second person, a list and a stop for returns |

These fields are kept: `source_id`, `document_record_id`, `document_version`, `source_hash`, `unsupported_line_numbers`, `posting_allowed: false`, `posted_to_ledger: false`, `account_catalog_verified`, `JOURNAL_LINE_SUPPORT_REQUIRED`, `JOURNAL_NO_NET_CHANGE`.

## Not taken over, and why

| Source | Content | Reason |
| --- | --- | --- |
| Antigravity `83f389af` | Its own profile corrections | Ours do the same, keep only the last four digits of a tax number and ask for a verified document. Both proposals have the number `20270101090000`; ours keeps it |
| Antigravity `83f389af` | Pages for A22, A23 and A25 | Our page already shows these answers |
| Antigravity `83f389af` | Record of answers to tax offices | The register of letters does this already, with a second person |
| Antigravity 61.0 `64a37f5a` | Resolutions, monitoring and client requests, three proposals | The same facts already have a place: letters of tax offices and open points; deadlines, tasks and due dates of letters; message threads and document requests. A second place would let them differ |
| Antigravity `bbb6bf82` | Archive check | It believes the caller who says that the archive is right. Our seal compares on the server |
| Antigravity `bbb6bf82` | Legal hold | Nothing deletes files today, so it would protect nothing yet. It waits for the rules of the owner (R11) |

Nothing of theirs was deleted. It stays on their branches.

## Who does what

| Team | Area |
| --- | --- |
| Claude | Server, database, services, security, tests across parts |
| Antigravity | Pages and browser acceptance |
| Cloud AI workforce | Agents. Next: A34 |

## Commits

| Commit | Author | Content |
| --- | --- | --- |
| `3a7c2cac` | Ophireum Multimedia Production | feat(workforce): A20 and A21 tie each fact to a document and approve nothing |
| `b20a0808` | Ophireum Multimedia Production | feat(workforce): bind A22 deduction candidates to scoped review evidence |
| `61d249f0` | Ophireum Multimedia Production | feat(workforce): bind A23 dependent credit evidence and reconcile reported references |
| `240d3f37` | Ophireum Multimedia Production | feat(workforce): bind A24 asset evidence and revalidate comparison approval |
| `e437fb34` | ar-tax-services-portal | feat(ui): align A14JournalProposalView to Claude 57.0 contract and mount via AccountingWorkforceAdvisoryView |
| `aeab1fd8` | ar-tax-services-portal | feat(ui): align and mount A17ResearchCitationsView; publish MR60 unified reconciliation package |
| `dc553969` | ar-tax-services-portal | fix(ui): show missing documents for A22 to A24 and offer A24 approval only when the server accepts it |
| `23872bb8` | ar-tax-services-portal | test(db): prove the MFA reset fence over repeated races |
| `55baf07d` | ar-tax-services-portal | feat(onboarding): stored corrections to an approved client profile |
| `2d85f37f` | ar-tax-services-portal | fix(workforce-ui): restore A14/A17 browser contracts, mount A24 evidence view, add MR60 DB/API matrix |
| `5a5c831c` | ar-tax-services-portal | feat(ledger): documents behind ledger entries |
| `bb1c688e` | ar-tax-services-portal | test: A22 and A23 cannot be approved, and Stage 01 needs both of its proposals |
| `05dc3362` | ar-tax-services-portal | fix(ai): an approved journal line must name the same document record as its evidence |
| `f1120030` | Ophireum Multimedia Production | feat(workforce): bind A25 payroll facts and reconcile signed period evidence |
| `645862fd` | ar-tax-services-portal | feat(ui): show which payroll figures have no document for A25 |
| `367652db` | ar-tax-services-portal | docs: 60.0 reports, register of 230 requirements and evidence for 645862fd |
| `4dccc51e` | Ophireum Multimedia Production | feat(workforce): reconcile A26 estimate evidence and enforce receipt-bound review |
| `c05c414d` | Ophireum Multimedia Production | test(provider): await the new A09 result and review exactly that one |
| `418ee70a` | ar-tax-services-portal | refactor(api): remove 26 calls that nothing uses |
| `4cf4ecf2` | ar-tax-services-portal | feat(ui): show the payment estimate of A26, its receipts and what has no document |
| `86f1cfb0` | ar-tax-services-portal | feat(cases): open points that stop a return, and the lists managers could not read |
| `f5ae35c6` | Ophireum Multimedia Production | docs: declare A27 planning evidence scope and MD60 baseline |
| `75f917eb` | Ophireum Multimedia Production | feat(workforce): reconcile A27 reported planning scenarios and evidence before advisory approval |
| `deaf5537` | Ophireum Multimedia Production | docs: record A27 evidence, test results and integrated A10 hosted acceptance boundary |
| `f2012a2c` | ar-tax-services-portal | feat(ui): show the A27 comparison, what is open in it and why it cannot be approved |
| `cb67fcfc` | ar-tax-services-portal | docs(traceability): refresh hashes for open points and A27 |
| `3f715bd7` | ar-tax-services-portal | docs: 60.0 reports and evidence for cb67fcfc |
| `bcbd75cd` | Ophireum Multimedia Production | feat(workforce): bind A28 reported calculation and component reconciliation to scoped evidence |
| `ea41360e` | Ophireum Multimedia Production | feat(workforce): bind A29 return assembly to reported approval and form evidence |
| `af83c6e3` | ar-tax-services-portal | test(ai): wait for the loaded result of A15, A18 and A19 before reading its rows |
| `00b79ac9` | ar-tax-services-portal | feat(ui): show what A28 and A29 found open, in plain words |
| `c40cb7c8` | ar-tax-services-portal | feat(workforce): A29 counts open points and approved calculations of the case itself |
| `2a48a550` | ar-tax-services-portal | feat(workforce): A33, A35 and A36 count the open points of the case too |
| `2536b628` | ar-tax-services-portal | fix(ui): say that open points or calculations may have changed, not only documents |
| `9c9d1dd7` | ar-tax-services-portal | docs: 60.0 reports and evidence for 2536b628 |
| `25819410` | Ophireum Multimedia Production | feat(workforce): bind A30 staged mappings to versioned evidence and review gates |
| `c3778f69` | Ophireum Multimedia Production | feat(workforce): reconcile A31 snapshot diagnostics against versioned workpapers |
| `34cc602f` | Ophireum Multimedia Production | fix(workforce): flag contradictory positive Schedule C income indicators |
| `9e0296a2` | ar-tax-services-portal | feat(workforce): A34 to A38 compare entries with the recorded diagnostics, approvals and signatures |
| `7473f3d1` | ar-tax-services-portal | feat(ui): show A30 form lines, the A31 check and the records behind A33 to A38 in plain words |
| `dbc9dd2b` | Ophireum Multimedia Production | feat(scripts): compare two branches by file and find proposal number collisions |
| `22cdec42` | ar-tax-services-portal | test: run the source inventory test in the guard part of the complete check |
| `fa89b381` | ar-tax-services-portal | docs: 60.0 reports and evidence for 22cdec42 |
| `129c1c78` | ar-tax-services-portal | fix(workforce): a repeated request no longer returns a result made before the case records changed |
| `7b75abf4` | ar-tax-services-portal | fix(database): refuse a repeated request with other content |
| `b14cdd86` | ar-tax-services-portal | docs: 60.0 reports and evidence for 7b75abf4 |
| `016c4b28` | Ophireum Multimedia Production | Implement A32 scoped exception evidence, recorded facts and stale review guards |
| `fbd80e89` | Ophireum Multimedia Production | Implement A33 conservative materiality routing and scoped risk-signal evidence |
| `2ac80f61` | ar-tax-services-portal | feat(workforce): show the results of A32 and A33 in plain words, and prove their counts on the real database |
