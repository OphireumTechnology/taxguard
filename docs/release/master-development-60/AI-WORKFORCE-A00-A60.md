# AI workforce

60 agents have code, a contract and a run on a real local database. A39 is reserved and answers with a refusal. **None is released.** No agent files, pays, posts to the ledger or decides a tax question.

## This round

| Agent | Source | Here | Rule |
| --- | --- | --- | --- |
| A17 | Antigravity `f9587be1`, `61c8c519` | `aeab1fd8`, `2d85f37f` | Names documents and days in force. Cannot be approved |
| A20 | Cloud `2c3bea30` | `3a7c2cac` | Every fact names its document. Cannot be approved |
| A21 | Cloud `d191fb78` | `3a7c2cac` | The same. A comparison with amounts of 2026 is left out: no CPA confirmed them |
| A22 | Cloud `346e2b30` | `b20a0808` | Deductions with and without a document are counted apart. Cannot be approved |
| A23 | Cloud `34cf8a4e` | `61d249f0` | Compares with another calculation only on the same basis. Cannot be approved |
| A24 | Cloud `72e1ee39` | `240d3f37` | Only the comparison can be approved, and only if every fact has a document. No method is chosen |
| A25 | Cloud `e615d806` | `f1120030` | Annual figures, quarters and payroll register each need their own document. Nothing is paid or filed |
| A26 | Cloud `1660b5b6` | `4dccc51e`, `4cf4ecf2` | The plan for estimated payments can be approved only if every fact and receipt has a document. Only 2025 has one. Nothing is paid |
| A27 | Cloud `43dc0338` | `75f917eb`, `f2012a2c` | Compares entered figures; it calculates nothing. Only a complete comparison can be approved, never a tax plan |
| A28 | Cloud `5b3a0ba0` | `bcbd75cd`, `00b79ac9` | Compares the amounts of a calculation with their documents and with a second calculation. It runs no tax engine and approves nothing |
| A29 | Cloud `c090d121` | `ea41360e`, `00b79ac9`, `c40cb7c8` | A checklist before a return is put together. Open points and approved calculations are counted by the server. It writes no return |
| A30 | Cloud `0f4278b8` | `25819410`, `7473f3d1` | Shows which amount goes to which line of Form 1040 (2024, 2025). The draft can be approved only with verified documents. It changes no return |
| A31 | Cloud `4bc58a0f`, `4b44f239` | `c3778f69`, `34cc602f`, `7473f3d1` | Compares the draft return with its work papers. It cannot clear the official diagnostics |
| A32 | Cloud `7af980e6` | `016c4b28`, `2ac80f61` | Says who looks at which problem. It compares the length of the list with the open points on record, and closes nothing |
| A33 | Cloud `df00874d` | `fbd80e89`, `2ac80f61` | Gives a provisional risk score. The more careful of two calculations counts. The limits are not approved by a CPA |
| A33 to A38 | Ours | `9e0296a2`, `7473f3d1` | Entries are compared with the records of the case. They release, sign and file nothing |

## All agents

| Agent | Name | Reviewer | Status |
| --- | --- | --- | --- |
| A00 | Supervisor / Orchestrator Agent | REVIEWER | VERIFIED_LOCAL |
| A01 | Client Onboarding Agent | REVIEWER | VERIFIED_LOCAL |
| A02 | Identity Verification Agent | REVIEWER | VERIFIED_LOCAL |
| A03 | Engagement Agent | REVIEWER | CPA_BLOCKED |
| A04 | Tax Organizer Agent | PREPARER | VERIFIED_LOCAL |
| A05 | Document Intake Agent | REVIEWER | VERIFIED_LOCAL |
| A06 | Document Classification Agent | REVIEWER | VERIFIED_LOCAL |
| A07 | OCR Extraction Agent | REVIEWER | VERIFIED_LOCAL |
| A08 | Document Validation Agent | REVIEWER | VERIFIED_LOCAL |
| A09 | Missing Document Agent | REVIEWER | VERIFIED_LOCAL |
| A10 | Duplicate/Fraud Indicator Agent | PENDING_OWNER_APPROVAL | APPROVAL_BLOCKED |
| A11 | Evidence Agent | PREPARER | VERIFIED_LOCAL |
| A12 | Bookkeeping Agent | REVIEWER | VERIFIED_LOCAL |
| A13 | Reconciliation Agent | REVIEWER | VERIFIED_LOCAL |
| A14 | Journal Entry Agent | REVIEWER | VERIFIED_LOCAL |
| A15 | Financial Statement Agent | REVIEWER | VERIFIED_LOCAL |
| A16 | Book-to-Tax Agent | CPA_EA | CPA_BLOCKED |
| A17 | Tax Research Agent | CPA_EA | CPA_BLOCKED |
| A18 | Federal Tax Agent | CPA_EA | CPA_BLOCKED |
| A19 | State Tax Agent | CPA_EA | VERIFIED_LOCAL |
| A20 | Entity Tax Agent | CPA_EA | CPA_BLOCKED |
| A21 | Individual Tax Agent | PREPARER | CPA_BLOCKED |
| A22 | Deduction Agent | PREPARER | CPA_BLOCKED |
| A23 | Credit Agent | PREPARER | CPA_BLOCKED |
| A24 | Depreciation Agent | PREPARER | CPA_BLOCKED |
| A25 | Payroll Tax Agent | REVIEWER | CPA_BLOCKED |
| A26 | Estimated Tax Agent | REVIEWER | CPA_BLOCKED |
| A27 | Tax Planning Agent | CPA_EA | VERIFIED_LOCAL |
| A28 | Tax Calculation Verification Agent | REVIEWER | VERIFIED_LOCAL |
| A29 | Return Preparation Agent | PREPARER | VERIFIED_LOCAL |
| A30 | Form Mapping Agent | PREPARER | VERIFIED_LOCAL |
| A31 | Return Diagnostics Agent | REVIEWER | VERIFIED_LOCAL |
| A32 | Exception Agent | REVIEWER | VERIFIED_LOCAL |
| A33 | Risk & Materiality Agent | CPA_EA | VERIFIED_LOCAL |
| A34 | Reviewer Agent | REVIEWER | APPROVAL_BLOCKED |
| A35 | Quality-Control Agent | CPA_EA | APPROVAL_BLOCKED |
| A36 | Signature Readiness Agent | REVIEWER | CPA_BLOCKED |
| A37 | Filing Readiness Agent | CPA_EA | APPROVAL_BLOCKED |
| A38 | Filing Agent | CPA_EA | APPROVAL_BLOCKED |
| A40 | Rejection Resolution Agent | PREPARER | VERIFIED_LOCAL |
| A41 | Tax Notice Agent | CPA_EA | VERIFIED_LOCAL |
| A42 | Amendment Agent | CPA_EA | CPA_BLOCKED |
| A43 | Client Communication Agent | REVIEWER | VERIFIED_LOCAL |
| A44 | Appointment Agent | REVIEWER | VERIFIED_LOCAL |
| A45 | Task Agent | REVIEWER | VERIFIED_LOCAL |
| A46 | Deadline Agent | REVIEWER | VERIFIED_LOCAL |
| A47 | Billing Agent | REVIEWER | VERIFIED_LOCAL |
| A48 | Payment Reconciliation Agent | REVIEWER | VERIFIED_LOCAL |
| A49 | Archive Agent | REVIEWER | CPA_BLOCKED |
| A50 | Renewal Agent | REVIEWER | VERIFIED_LOCAL |
| A51 | Audit Trail Agent | REVIEWER | VERIFIED_LOCAL |
| A52 | Compliance Agent | REVIEWER | CPA_BLOCKED |
| A53 | Privacy Agent | REVIEWER | CPA_BLOCKED |
| A54 | Security Agent | REVIEWER | VERIFIED_LOCAL |
| A55 | Access-Control Agent | REVIEWER | VERIFIED_LOCAL |
| A56 | AI Governance Agent | REVIEWER | VERIFIED_LOCAL |
| A57 | Hallucination/Verification Agent | REVIEWER | VERIFIED_LOCAL |
| A58 | System Health Agent | REVIEWER | VERIFIED_LOCAL |
| A59 | Provider Integration Agent | REVIEWER | VERIFIED_LOCAL |
| A60 | Practice Intelligence Agent | REVIEWER | VERIFIED_LOCAL |
| A39 | Reserved |  | APPROVAL_BLOCKED |

Every check of every agent: `data/agents.csv`. `SUITE` means that another part of the complete check measures it.
