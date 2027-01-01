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

These fields are kept: `source_id`, `document_record_id`, `document_version`, `source_hash`, `unsupported_line_numbers`, `posting_allowed: false`, `posted_to_ledger: false`, `account_catalog_verified`, `JOURNAL_LINE_SUPPORT_REQUIRED`, `JOURNAL_NO_NET_CHANGE`.

## Published during our check, not in the tested commit

| Source | Content | What happens next |
| --- | --- | --- |
| Antigravity `83f389af` | Its own profile corrections | Not needed twice. Its proposal has the same number as ours (`20270101090000`). Ours stays: it keeps only the last four digits of a tax number and asks for a verified document |
| Antigravity `83f389af` | Unused calls removed from `src/services/api.ts`; pages for A22, A23 and A25 | To be combined |
| Antigravity `bbb6bf82` | Exceptions of a case; legal hold and archive check | To be combined. The numbers of its proposals must change: `20270101100000` is ours already |
| Cloud A26 `1660b5b6` | Estimated tax tied to documents | To be combined |
| `6a58aa9e` | A browser test of A09 that failed by chance | To be combined |

## Who does what

| Team | Area |
| --- | --- |
| Claude | Server, database, services, security, tests across parts |
| Antigravity | Pages and browser acceptance |
| Cloud AI workforce | Agents. A26 is published, next: A27 |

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
