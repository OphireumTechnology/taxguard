# MR33 verification matrices

Status words: **Verified** = an executed local test proves it. **Closed** = deliberately refuses to continue. **Gap** = missing or not proven.
No stage has been verified on a hosted staging environment.

## 18 stages

"Gate" is the stored evidence the PostgreSQL application requires before leaving the stage (`postgresStageEvidence.ts`).
Every transition locks the case row, checks its revision, refuses skipped stages, writes a stage event and an audit entry;
returning a case locks later stages and withdraws approvals (Verified in `taxguardWorkflowAndAccounting`).

| Stage | Gate | Professional control | State | Main gap |
| --- | --- | --- | --- | --- |
| 1 Onboard | Approved onboarding | Staff decision | Verified | Hosted identity and consent policy |
| 2 Collect | A clean, verified document and no open required request | Uploader cannot verify own file | Verified | Malware scanner and private storage not commissioned |
| 3 Validate | Every document clean and verified | Explicit accept or reject | Verified | OCR provider; duplicate check is advice only |
| 4 Record | Facts certified and tied to a source document | Certifying staff member recorded | Verified | Adapter from reviewed extraction to facts |
| 5 Reconcile | All reconciliations finalized | Finalizer recorded, no second person | Verified | Independent finalization (D32); bank feed provider |
| 6 Review | Latest review approved by the assigned reviewer | Reviewer is not the preparer | Verified | Reviewer journey in the hosted interface |
| 7 Report | Posted entries, no drafts | Poster recorded, no second person | Verified | Independent posting (D32); report history |
| 8 Plan | Every scenario reviewed or waived | Reviewer role | Verified | Approved advisory policy |
| 9 Prepare | Final calculation, newer than every fact | Typed-in figures stay provisional | Verified for 2025 Form 1040 | Other years, dividend and QBI limits, state return |
| 10 Approve | Seal over the current figures, current independent review | Assigned reviewer, attestation, taxpayer | Verified | CPA attestation policy |
| 11 Sign | Signed package and valid seal | Taxpayer | Closed: no provider | Signature provider |
| 12 File | Acknowledged filing and valid seal | Human transmission | Closed: no provider | IRS and state transmitter authority |
| 13 Feedback | Stored acknowledgment | Staff | Closed: no provider | Receipt transport |
| 14 Resolve | Accepted return and no open notice | Staff | Closed: needs stage 12 | Notice intake |
| 15 Monitor | All items resolved | Assigned staff | Rule verified, not reachable | Deadline sources |
| 16 Archive | None accepted | None | Closed: no custody authority | Storage, retention and legal hold |
| 17 Renew | Renewal consented by the client and approved by another person | Manager | Verified in isolation | Not reachable through stage 16 |
| 18 Repeat | Commissioned renewal | Manager | Verified in isolation: new case starts at stage 1 | Reviewed carry-over rules |

## Implementation gaps

| Area | Built | Missing for staging |
| --- | --- | --- |
| Identity and MFA | Reviewed application requires a provider token and MFA; provider emulation in the browser suite | Hosted provider project, real enrolment and recovery |
| Assignment | Client and case assignment enforced in both applications | Assignment journey on the hosted database |
| Later stages in the portal | Read-only status, no invented figures | Scoped views for stages 9 to 18 |
| Legacy writes | Legacy routes answer "not released" in production | Approval of 43 replay-safe and the remaining proposals, then the cut-over |
| Database | 129 proposed files build from empty locally | Choice of schema, hosted comparison, restore drill |
| AI workforce | 61 identities, 3 bounded handlers, advice only, kill switch, independent decision | Provider approval, policy per specialist, 0 commissioned |
| Payments, e-mail, signature, filing, OCR, malware scan | Closed when not configured | Contracts, sandbox credentials, outage and replay tests |
| Operations | Health, readiness and version endpoints | Staging environment, alerts, rollback drill |
