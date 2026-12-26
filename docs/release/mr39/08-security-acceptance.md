# 8. Security acceptance report (MR39)

**Prepared by engineering for the independent reviewer. It is not an acceptance; that signature is missing.**

| Area | Result | Evidence | Open |
| --- | --- | --- | --- |
| One client or practice reaching another | Refused | Authorization replay: 17,704 requests by people without the right, 0 failures | Hosted test |
| Rights of the browser roles on all 284 production functions | None | `functionPrivileges.db`, `evidence/function-privileges.json` | Hosted database |
| Row-level security, owners, fixed search path | On for all 198 tables and every function with owner rights | Same | Hosted database |
| The same request twice at the same moment | See `06-database-verification.md` | `evidence/simultaneous-use.json` | |
| Security events in production | **Repaired (D62).** The setting existed but nothing read it, so events went nowhere. Now stored in the database when the owner switches it on | `productionSecurityEvents` | Owner switches it on |
| Database error shown for a double request | **Repaired (D63)** | `databaseCallRepeat` | |
| Sensitive data sent to an AI agent | **Repaired (D65).** The filter missed ID numbers without dashes, card numbers and access tokens | `aiSensitiveInput`, `aiWorkforcePerAgentValidation` | Nine digits without a name are not refused, because reference numbers look the same |
| Text that poses as an instruction to an AI agent | No effect in any of the 60 agents | `aiWorkforcePerAgentValidation` | |
| Staff and administrator registration | Invitation only, then a second administrator | `staffAccessHardening`, `staffAccessRaces.db` | Hosted identity |
| Client registration | Open to anyone with a verified email address, as decided earlier | `clientProvisioningConcurrency.db` | Owner decides (R17) |
| MFA, ended sessions, account recovery | Passed locally | `mfaRecoveryCompletion`, `staffSessionManagementHttp` | Hosted identity |
| Secrets in the current files | None found | `npm run security:secrets` | |
| **Two exposed Google keys** | **Not resolved.** Release blocker | Restricted package held by the owner, outside this repository | **Owner must revoke them** |
| Known package vulnerabilities | None of high level or above | `npm audit` | Turn on Dependabot |
| Outside security test | **Not done** | | Owner |

Reviewer: ____________ Decision: ____________ Date: ____________
