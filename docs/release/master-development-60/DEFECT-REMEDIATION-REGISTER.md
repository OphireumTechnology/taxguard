# Repaired defects

| Nr | Priority | Defect | Cause | Repair | Test | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| D193 | P2 | A client could not correct the name, address, representative or tax number after approval | Only an old page existed, whose data was lost at a restart | The client asks with a reason; a manager decides with a verified document. The old value stays on record | `profileChanges.db.test.ts` | `55baf07d` |
| D194 | P2 | A ledger entry could name documents that do not exist or belong to another client | The names were stored without a check | The database checks them. Staff link one verified version, with its checksum; entries without one are listed first | `ledgerEvidence.db.test.ts` | `5a5c831c` |
| D195 | P3 | The page offered approval of a depreciation comparison (A24) that the server refuses | The page followed the older contract | The page asks the same rule as the server, and names the missing documents of A22 to A24 | `taxEvidenceReviewPanels.test.tsx` | `dc553969` |
| D196 | P3 | The research page (A17) failed on a damaged document list and accepted documents outside the run | The list was not checked | Such a result is refused in plain words | `a17ResearchCitationsView.test.tsx` | `dc553969` |
| D197 | P3 | The server did not compare the document record of a stored journal line (A14); the page did | One of four values was left out | The server compares all four | `a14JournalEvidence.test.ts` | `05dc3362` |
| D198 | P3 | The page hid which payroll figures (A25) have no document | The new answer of the agent was not shown | It names figures, quarters, a document used twice, and differences that cancel out | `taxEvidenceReviewPanels.test.tsx` | `645862fd` |
| D199 | P2 | An open question about a case had no record of its own and did not stop the return | The record existed only in the old memory of the development program | A stored open point. Another person closes it. Until then no return of the case is approved, authorized or released for signature | `caseExceptions.db.test.ts` | `86f1cfb0` |
| D200 | P2 | A practice manager saw errors in place of the work papers, plans and review list of a case | Three addresses were missing in the list for managers; the database already allowed them | The three lists can be read. A test now compares the list with every such address | `practiceManagerAuthority.test.ts` | `86f1cfb0` |
| D201 | P3 | The page hid why an estimate (A26) or a planning comparison (A27) cannot be approved | The new answers of the agents were not shown | It names what is missing, and offers approval only when the server accepts it | `taxEvidenceReviewPanels.test.tsx` | `f2012a2c` |
| D202 | P3 | 26 calls to addresses that production refuses were still written, although nothing used them | Left over from old pages | Removed by Antigravity | `frontendProductionRouteContract.test.ts` | `418ee70a` |

Open critical or high defects of our own: none known. R1 (two exposed Google keys) is open and can be closed only by the owner.
