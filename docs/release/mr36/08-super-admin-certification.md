# 8. Super administrator verification (MR36)

This is a local test result, not a certification for production. The super administrator API is not released there.

- Command: `E2E_PROFILES=superadmin npm run test:e2e` — **30 of 30 passed** on `08fbc12d`.
- The account comes only from the existing provisioning path (`bootstrapSuperAdministrator`), with random values for each run. No production account was created.

| Area | What was shown |
| --- | --- |
| Sign-in and MFA | A wrong code is refused and the form stays; the right code opens the command center. A password alone gives no session |
| Routing | `/staff/login`, `/staff` and `/admin/login` end on the right page without a loop |
| Dashboards | Each view is recorded and the role never changes. The client dashboard stays closed |
| Own account security | Opens from the console and survives a reload. A local session cannot manage sessions there. Ending the account's other sessions is tested on real PostgreSQL |
| Escalation | An administrator cannot invite, become or suspend a super administrator. The database refuses such an invitation too |
| Tenant isolation | The same request succeeds for an own client and fails for a foreign one |
| Recovery | Closed without an identity provider |
| Sign-out | The server session ends |

## Requirements

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 05.01 | Synthetic account through the authorized provisioning path | COMPLETE AND VERIFIED | `bootstrapSuperAdministrator`; per-run random values |
| 05.02 | Sign-in | COMPLETE AND VERIFIED | Defect D38 fixed |
| 05.03 | MFA | COMPLETE AND VERIFIED | Wrong code refused, form kept |
| 05.04 | Dashboard | COMPLETE AND VERIFIED | Every dashboard opens; role unchanged |
| 05.05 | User management | COMPLETE AND VERIFIED | Page and durable directory |
| 05.06 | Tenant management | NOT IMPLEMENTED | One tenant per deployment; the console says so |
| 05.07 | Security center | COMPLETE AND VERIFIED | Page rendered, accessibility checked |
| 05.08 | Audit center | COMPLETE AND VERIFIED | Same |
| 05.09 | AI control center | COMPLETE AND VERIFIED | Same |
| 05.10 | Platform settings | COMPLETE AND VERIFIED | Same |
| 05.11 | Account recovery | BLOCKED BY PROVIDER | Closed without a commissioned identity provider, and says so |
| 05.12 | Session revocation | COMPLETE AND VERIFIED | Own page (D40 fixed); revocation on real PostgreSQL; provider suites 08, 09, 12 |
| 05.13 | Role changes | NOT IMPLEMENTED | No function changes a member's role; a new invitation is needed |
| 05.14 | Administrative invitations | COMPLETE AND VERIFIED | Proven session, second approver; nobody can be invited as super administrator |
| 05.15 | Cross-tenant restrictions | COMPLETE AND VERIFIED | With a positive control |
| 05.16 | Privilege escalation protection | COMPLETE AND VERIFIED | Browser and database |
| 05.17 | O1: canonical redirect without a loop | COMPLETE AND VERIFIED | Every role, both widths |
| 05.18 | Durable audit of dashboard inspection | BLOCKED BY ARCHITECTURAL APPROVAL | Memory only; needs a schema proposal |
