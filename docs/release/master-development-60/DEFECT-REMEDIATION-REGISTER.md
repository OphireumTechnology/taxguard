# Repaired defects

| Nr | Priority | Defect | Cause | Repair | Test | Commit |
| --- | --- | --- | --- | --- | --- | --- |
| D193 | P2 | A client could not correct the name, address, representative or tax number after approval | Only an old page existed, whose data was lost at a restart | The client asks with a reason; a manager decides with a verified document. The old value stays on record | `profileChanges.db.test.ts` | `55baf07d` |
| D194 | P2 | A ledger entry could name documents that do not exist or belong to another client | The names were stored without a check | The database checks them. Staff link one verified version, with its checksum; entries without one are listed first | `ledgerEvidence.db.test.ts` | `5a5c831c` |
| D195 | P3 | The page offered approval of a depreciation comparison (A24) that the server refuses | The page followed the older contract | The page asks the same rule as the server, and names the missing documents of A22 to A24 | `taxEvidenceReviewPanels.test.tsx` | `dc553969` |
| D196 | P3 | The research page (A17) failed on a damaged document list and accepted documents outside the run | The list was not checked | Such a result is refused in plain words | `a17ResearchCitationsView.test.tsx` | `dc553969` |
| D197 | P3 | The server did not compare the document record of a stored journal line (A14); the page did | One of four values was left out | The server compares all four | `a14JournalEvidence.test.ts` | `05dc3362` |
| D198 | P3 | The page hid which payroll figures (A25) have no document | The new answer of the agent was not shown | It names figures, quarters, a document used twice, and differences that cancel out | `taxEvidenceReviewPanels.test.tsx` | `645862fd` |

Open critical or high defects of our own: none known. R1 (two exposed Google keys) is open and can be closed only by the owner.
