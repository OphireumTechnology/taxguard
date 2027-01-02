# 3. The 18 stages

"Complete" means: built, and tested locally from the page to the database. It does not mean that a stage may be used in production. **No stage is released.**

| Stage | What works | Software | Still missing in the software | Waits for |
| --- | --- | --- | --- | --- |
| 1 Onboard | Questionnaire, staff review and permanent status | Complete | Nothing known | Approved migrations, hosted sign-in (R2, R6) |
| 2 Collect | Upload, quarantine, checksum, requests, reminders | Complete | Nothing known | Real virus check and storage (R6) |
| 3 Validate | Review of files, proposed values, accepted values, agents A05 to A11 | Complete | A provider reads the text; today only a stand-in | Text recognition provider (R6) |
| 4 Record | Journal, bank import, documents linked to entries | Complete | No separate case record; the ledger is the record | Switch to the stored ledger (R2) |
| 5 Reconcile | Reconciliation with differences and history | Complete | No separate record per case | As stage 4 |
| 6 Review | Work papers and approval by another person | Complete | General work papers beside book-to-tax are missing | D13 (R2) |
| 7 Report | Reports with versions; release by the reviewer | Complete | Making and storing report files in production | D13 (R2) |
| 8 Plan | Reviewer confirms that planning was written down | Partial | No page for tax planning | Policy for advice (R11), approved rules (R7) |
| 9 Prepare taxes | Rules with approval, calculation, conclusions, form lines, draft return | Partial | Real rules and forms. The machinery is tested with invented rules only | CPA (R7 for 2025, R30 for 2026) |
| 10 Approve | Verification, quality control, final authorization | Partial | Nothing known; closed because stage 9 is closed | Policies for approval, R3 |
| 11 Sign | Package for signature is prepared | Partial | Signing itself | Signature provider (R6) |
| 12 File | Refuses | Closed on purpose | Transmission | IRS authorization and transmitter (R4) |
| 13 Government feedback | Letters are recorded by staff | Partial | Electronic answers | As stage 12 |
| 14 Resolve | Letters with dates and state | Partial | Sending an answer | R4 |
| 15 Monitor | Dates of letters and deadlines | Partial | Response times | Policy (R11) |
| 16 Archive | Seal of the case file, stored files compared again | Partial | Archiving and deletion | Storage policy, legal hold (R11) |
| 17 Renew | Next year as a draft; carried items decided by a second person | Partial | Consent of the client in this step | Consent policy (R11), R4 |
| 18 Repeat | Next year is opened once | Partial | Nothing is taken over automatically, on purpose | R4 |

## Agents for each stage

| Stage | Number | Agents |
| --- | --- | --- |
| 1 | 8 | A00, A01, A02, A03, A43, A44, A45, A46 |
| 2 | 10 | A00, A01, A02, A03, A04, A43, A44, A45, A46, A47 |
| 3 | 12 | A00, A04, A05, A06, A07, A08, A09, A10, A11, A43, A45, A46 |
| 4 | 9 | A00, A06, A07, A08, A09, A11, A12, A43, A45 |
| 5 | 6 | A00, A11, A12, A13, A14, A45 |
| 6 | 7 | A00, A12, A13, A14, A15, A16, A45 |
| 7 | 5 | A00, A15, A16, A17, A45 |
| 8 | 12 | A00, A16, A17, A18, A19, A20, A21, A22, A23, A24, A25, A45 |
| 9 | 13 | A00, A17, A18, A19, A20, A21, A22, A23, A24, A25, A26, A27, A45 |
| 10 | 17 | A00, A17, A18, A19, A20, A21, A22, A23, A24, A25, A26, A27, A28, A29, A30, A45, A46 |
| 11 | 9 | A00, A26, A27, A28, A29, A30, A31, A32, A45 |
| 12 | 7 | A00, A28, A31, A32, A33, A34, A45 |
| 13 | 5 | A00, A32, A33, A34, A45 |
| 14 | 5 | A00, A33, A34, A35, A45 |
| 15 | 9 | A00, A35, A36, A43, A44, A45, A46, A47, A48 |
| 16 | 6 | A00, A36, A37, A45, A46, A49 |
| 17 | 7 | A00, A37, A38, A40, A45, A46, A50 |
| 18 | 11 | A00, A40, A41, A42, A43, A44, A45, A47, A48, A49, A50 |

An agent never finishes a stage. A person does.
