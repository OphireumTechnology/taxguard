# 5. Client portal audit (MR40)

**Not complete for production.** It works locally with synthetic data. In production most of it stays closed until the owner approves the migrations.

| Step | State | Missing |
| --- | --- | --- |
| Registration and email check | Works | Owner chooses the rule (R17) |
| Sign-in, MFA, account recovery | Works | Hosted identity |
| Onboarding and consent | Works | Approved legal wording |
| Document requests and upload | Works; 25 MB limit tested | |
| Download after a virus check | Refused until a scanner confirms the file | Scanner provider |
| Messages and notifications | Works in the application | Email provider |
| Appointments | Works | Calendar and video provider |
| Invoices | Works | Real payment: provider |
| Approved return | Client sees it after final approval | |
| Signature and filing status | Closed | Providers and authorizations |

## Checks

- Browser suites, including two clients who try to reach each other: passed on the **built** website, the form that visitors get.
- 480 page visits, by role and screen width: no page error, no accessibility finding of the automatic check, no sideways scrolling.
- The page that prints a chat with the public assistant wrote typed text without escaping it. Repaired (D75).
- Every client control and what it calls: `evidence/controls.csv`.
