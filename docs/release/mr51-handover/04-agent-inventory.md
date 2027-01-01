# 4. The AI agents

**0 of 60 are released.** Passing tests do not release an agent: an approved evaluation and a real AI provider are missing for all of them. A39 is reserved and refuses everybody.

Each of the 60 was run on a real PostgreSQL database with people and documents a practice can have.

| Question | Result for each agent |
| --- | --- |
| Another practice | Refused |
| Another client, case, year or stage | Refused (agents with a case) |
| Started five times at once | One result |
| Emergency stop before the work, and during it | No result is kept |
| Assignment withdrawn during the work | No result is kept |
| Result or decision changed afterwards | Refused by the database |
| Audit entry cannot be written | No result is kept |
| Judging the own result | Refused |

| Agent | Name | Stages | Reads | Judged by | Can somebody judge it today? | Released |
| --- | --- | --- | --- | --- | --- | --- |
| A00 | Supervisor / Orchestrator Agent | all | case data | reviewer | yes | no |
| A01 | Client Onboarding Agent | 1, 2 | case data | reviewer | yes | no |
| A02 | Identity Verification Agent | 1, 2 | case data | reviewer | yes | no |
| A03 | Engagement Agent | 1, 2 | case data | reviewer | yes | no |
| A04 | Tax Organizer Agent | 2, 3 | case data | preparer | yes | no |
| A05 | Document Intake Agent | 3 | documents | reviewer | yes | no |
| A06 | Document Classification Agent | 3, 4 | documents | reviewer | yes | no |
| A07 | OCR Extraction Agent | 3, 4 | documents | reviewer | yes | no |
| A08 | Document Validation Agent | 3, 4 | documents | reviewer | yes | no |
| A09 | Missing Document Agent | 3, 4 | case data | reviewer | yes | no |
| A10 | Duplicate/Fraud Indicator Agent | 3 | documents | pending owner approval | **not before the owner names the reviewers** | no |
| A11 | Evidence Agent | 3, 4, 5 | documents | preparer | yes | no |
| A12 | Bookkeeping Agent | 4, 5, 6 | case data | reviewer | yes | no |
| A13 | Reconciliation Agent | 5, 6 | case data | reviewer | yes | no |
| A14 | Journal Entry Agent | 5, 6 | case data | reviewer | yes | no |
| A15 | Financial Statement Agent | 6, 7 | case data | reviewer | yes | no |
| A16 | Book-to-Tax Agent | 6, 7, 8 | case data | cpa ea | yes | no |
| A17 | Tax Research Agent | 7, 8, 9, 10 | case data | cpa ea | yes | no |
| A18 | Federal Tax Agent | 8, 9, 10 | case data | cpa ea | yes | no |
| A19 | State Tax Agent | 8, 9, 10 | case data | cpa ea | yes | no |
| A20 | Entity Tax Agent | 8, 9, 10 | case data | cpa ea | yes | no |
| A21 | Individual Tax Agent | 8, 9, 10 | case data | preparer | yes | no |
| A22 | Deduction Agent | 8, 9, 10 | case data | preparer | yes | no |
| A23 | Credit Agent | 8, 9, 10 | case data | preparer | yes | no |
| A24 | Depreciation Agent | 8, 9, 10 | case data | preparer | yes | no |
| A25 | Payroll Tax Agent | 8, 9, 10 | case data | reviewer | yes | no |
| A26 | Estimated Tax Agent | 9, 10, 11 | case data | reviewer | yes | no |
| A27 | Tax Planning Agent | 9, 10, 11 | case data | cpa ea | yes | no |
| A28 | Tax Calculation Verification Agent | 10, 11, 12 | case data | reviewer | yes | no |
| A29 | Return Preparation Agent | 10, 11 | case data | preparer | yes | no |
| A30 | Form Mapping Agent | 10, 11 | case data | preparer | yes | no |
| A31 | Return Diagnostics Agent | 11, 12 | case data | reviewer | yes | no |
| A32 | Exception Agent | 11, 12, 13 | case data | reviewer | yes | no |
| A33 | Risk & Materiality Agent | 12, 13, 14 | case data | cpa ea | yes | no |
| A34 | Reviewer Agent | 12, 13, 14 | case data | reviewer | **nobody (R34)** | no |
| A35 | Quality-Control Agent | 14, 15 | case data | cpa ea | **nobody (R34)** | no |
| A36 | Signature Readiness Agent | 15, 16 | case data | reviewer | yes | no |
| A37 | Filing Readiness Agent | 16, 17 | case data | cpa ea | **nobody (R34)** | no |
| A38 | Filing Agent | 17 | case data | cpa ea | **nobody (R34)** | no |
| A40 | Rejection Resolution Agent | 17, 18 | case data | preparer | yes | no |
| A41 | Tax Notice Agent | 18 | case data | cpa ea | yes | no |
| A42 | Amendment Agent | 18 | case data | cpa ea | yes | no |
| A43 | Client Communication Agent | 1, 2, 3, 4, 15, 18 | case data | reviewer | yes | no |
| A44 | Appointment Agent | 1, 2, 15, 18 | case data | reviewer | yes | no |
| A45 | Task Agent | all | case data | reviewer | yes | no |
| A46 | Deadline Agent | 1, 2, 3, 10, 15, 16, 17 | case data | reviewer | yes | no |
| A47 | Billing Agent | 2, 15, 18 | case data | reviewer | yes | no |
| A48 | Payment Reconciliation Agent | 15, 18 | case data | reviewer | yes | no |
| A49 | Archive Agent | 16, 18 | documents | reviewer | yes | no |
| A50 | Renewal Agent | 17, 18 | case data | reviewer | yes | no |
| A51 | Audit Trail Agent | practice | practice data | reviewer | yes | no |
| A52 | Compliance Agent | practice | practice data | reviewer | yes | no |
| A53 | Privacy Agent | practice | practice data | reviewer | yes | no |
| A54 | Security Agent | practice | practice data | reviewer | yes | no |
| A55 | Access-Control Agent | practice | practice data | reviewer | yes | no |
| A56 | AI Governance Agent | practice | practice data | reviewer | yes | no |
| A57 | Hallucination/Verification Agent | practice | practice data | reviewer | yes | no |
| A58 | System Health Agent | practice | practice data | reviewer | yes | no |
| A59 | Provider Integration Agent | practice | practice data | reviewer | yes | no |
| A60 | Practice Intelligence Agent | practice | practice data | reviewer | yes | no |
