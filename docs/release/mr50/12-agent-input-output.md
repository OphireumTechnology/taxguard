# 12. What the agents read and give back

| Agents | Input | Result |
| --- | --- | --- |
| A05 to A08, A10, A11, A49 | Documents chosen from the checked ones of the case (D139) | Advice, bound to the exact versions |
| A09 | The recorded document requests of the case (D141) | A list: missing, waiting, to correct, done |
| A10 | Up to ten documents; the program compares their stored checksums | Groups of equal files. Nobody can decide on them before the owner names the reviewers; then only the assigned reviewer |
| A51 to A60 | Figures that an administrator enters | Advice; another person decides (D154) |
| The others | Named fields of the case page | Advice |

| Rule | State |
| --- | --- |
| A checksum typed by a person | Refused |
| A result after its documents or requests changed | Cannot be decided |
| Description, page and program name the same fields | A test compares all 60 agents |
| Approve, sign, file or pay | No agent can |

| Agent | Name | Decides after it | Tools it may use |
| --- | --- | --- | --- |
| A00 | Supervisor / Orchestrator Agent | reviewer | workflow.read |
| A01 | Client Onboarding Agent | reviewer | workflow.read, database.read |
| A02 | Identity Verification Agent | reviewer | document.read |
| A03 | Engagement Agent | reviewer | workflow.read |
| A04 | Tax Organizer Agent | preparer | workflow.read |
| A05 | Document Intake Agent | reviewer | document.read |
| A06 | Document Classification Agent | reviewer | document.read |
| A07 | OCR Extraction Agent | reviewer | document.read, ocr.extract |
| A08 | Document Validation Agent | reviewer | document.read |
| A09 | Missing Document Agent | reviewer | document.read, workflow.read |
| A10 | Duplicate/Fraud Indicator Agent | pending owner approval | document.read |
| A11 | Evidence Agent | preparer | document.read |
| A12 | Bookkeeping Agent | reviewer | database.read |
| A13 | Reconciliation Agent | reviewer | database.read |
| A14 | Journal Entry Agent | reviewer | database.read, workflow.propose |
| A15 | Financial Statement Agent | reviewer | database.read |
| A16 | Book-to-Tax Agent | cpa ea | database.read, tax_authority.search |
| A17 | Tax Research Agent | cpa ea | tax_authority.search |
| A18 | Federal Tax Agent | cpa ea | tax_authority.search, calculation.execute |
| A19 | State Tax Agent | cpa ea | tax_authority.search |
| A20 | Entity Tax Agent | cpa ea | tax_authority.search |
| A21 | Individual Tax Agent | preparer | calculation.execute |
| A22 | Deduction Agent | preparer | tax_authority.search |
| A23 | Credit Agent | preparer | tax_authority.search, calculation.execute |
| A24 | Depreciation Agent | preparer | calculation.execute |
| A25 | Payroll Tax Agent | reviewer | database.read |
| A26 | Estimated Tax Agent | reviewer | calculation.execute |
| A27 | Tax Planning Agent | cpa ea | calculation.execute, tax_authority.search |
| A28 | Tax Calculation Verification Agent | reviewer | calculation.execute |
| A29 | Return Preparation Agent | preparer | workflow.read |
| A30 | Form Mapping Agent | preparer | workflow.read, workflow.propose |
| A31 | Return Diagnostics Agent | reviewer | workflow.read |
| A32 | Exception Agent | reviewer | workflow.read |
| A33 | Risk & Materiality Agent | cpa ea | workflow.read |
| A34 | Reviewer Agent | reviewer | workflow.read |
| A35 | Quality-Control Agent | cpa ea | workflow.read |
| A36 | Signature Readiness Agent | reviewer | workflow.read |
| A37 | Filing Readiness Agent | cpa ea | workflow.read |
| A38 | Filing Agent | cpa ea | filing.prepare |
| A40 | Rejection Resolution Agent | preparer | workflow.read |
| A41 | Tax Notice Agent | cpa ea | workflow.read, tax_authority.search |
| A42 | Amendment Agent | cpa ea | workflow.read, calculation.execute |
| A43 | Client Communication Agent | reviewer | message.draft |
| A44 | Appointment Agent | reviewer | calendar.read |
| A45 | Task Agent | reviewer | workflow.propose |
| A46 | Deadline Agent | reviewer | calendar.read, workflow.read |
| A47 | Billing Agent | reviewer | billing.read |
| A48 | Payment Reconciliation Agent | reviewer | billing.read |
| A49 | Archive Agent | reviewer | workflow.read |
| A50 | Renewal Agent | reviewer | workflow.read |
| A51 | Audit Trail Agent | reviewer | database.read |
| A52 | Compliance Agent | reviewer | database.read, workflow.read |
| A53 | Privacy Agent | reviewer | database.read |
| A54 | Security Agent | reviewer | database.read |
| A55 | Access-Control Agent | reviewer | database.read |
| A56 | AI Governance Agent | reviewer | database.read |
| A57 | Hallucination/Verification Agent | reviewer | workflow.read |
| A58 | System Health Agent | reviewer | database.read |
| A59 | Provider Integration Agent | reviewer | database.read |
| A60 | Practice Intelligence Agent | reviewer | database.read |
