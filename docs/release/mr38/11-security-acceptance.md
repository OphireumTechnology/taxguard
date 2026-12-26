# 11. Security acceptance report

**Prepared by engineering for the independent reviewer. It is not an acceptance; that signature is missing.**

| Area | Result | Evidence | Open |
| --- | --- | --- | --- |
| Client, staff and administrator separation | Passed locally | Authorization replay, `everyRpcIsolation.db`, `18-client-confidentiality-sweep` | Hosted test |
| Same level: one client or accountant to another | Refused | Authorization replay | |
| Higher level: staff to administrator | Refused | Authorization replay, `staffAccessRaces.db` | |
| Function rights and row-level security | Passed locally | `functionPrivileges.db`, 281 functions | Hosted database |
| Staff and administrator registration | Invitation only, then approval by a second administrator | `staffAccessHardening`, `staffAccessRaces.db` | Hosted identity |
| Client registration | **Open to anyone with a verified email address**; staff sign-in never creates a client | `clientProvisioningConcurrency.db` | Owner decides (R17) |
| MFA, ended sessions, account recovery | Passed locally | `mfaRecoveryCompletion`, `staffSessionManagementHttp`, `uncoveredProductionRpcs.db` | Hosted identity |
| Error answers | Fixed text and a reference | `mr38ProductionErrors.http` | |
| Development settings in production | Refused by pull request 126 | Combined run | Merge |
| Secrets in current files | None found | `npm run security:secrets` | |
| **Two Google keys in the Git history** | **Not resolved** | GitHub alerts | **Owner must revoke them** |
| Known package vulnerabilities | None of high level or above | `npm audit` | Turn on Dependabot |
| Outside security test | **Not done** | | Owner |

Reviewer: ____________ Decision: ____________ Date: ____________
