# 7. Portal completion matrix (MR43)

Verified complete: 38, Blocked by owner approval: 10, Blocked by external dependency: 5, Partially implemented: 4.

**"Verified complete" means: the way from the screen to the database and back was tested on this computer.** In production every route in the column "Production" stays closed until the owner approves its migrations (R3).

| Portal | Feature | State | Tests | Production | Note |
| --- | --- | --- | --- | --- | --- |
| Client | Sign in, sign out, expired session | Verified complete | `01-auth`, `provider/11-client-mfa`, `15-phase12c-recovery` | identity not hosted | - |
| Client | Authenticator | Verified complete | `provider/11-client-mfa` | identity not hosted | - |
| Client | Registration without invitation | Blocked by owner approval | `clientRegistrationRecovery` | identity not hosted | Two owner statements differ (R17) |
| Client | Onboarding and tax questionnaire | Verified complete | `13-durable-collection`, `provider/10-phase13a-staff-onboarding` | stage-one | - |
| Client | Upload, replace and download documents | Verified complete | `02-practice`, `15-phase12c-recovery` | vault | Files stay locked until a virus check; no scanner is connected (R6) |
| Client | Document requests | Verified complete | `05-document-requests` | vault | - |
| Client | Status of the case, stages 1 to 8 | Verified complete | `15-phase13a-contracts`, `portalCaseStages` | client-portal | - |
| Client | Stages 9 to 18 | Blocked by owner approval | `14-phase12b-frontend` | refused | Shown as not available, without figures |
| Client | Messages | Verified complete | `10-client-messaging` | communications | - |
| Client | Appointments | Verified complete | `11-appointments`, `15-phase13a-contracts` | scheduling | No video service and no calendar is connected |
| Client | Invoices, credits, balance | Verified complete | `17-billing-rework`, `02-practice` | billing | - |
| Client | Real online payment | Blocked by external dependency | `paymentProviderEvents` | payment-events | Test card only |
| Client | Legal requests and change of advisor | Verified complete | `12-consultation-legal`, `22-late-answers` | legal-matters, reassignment | - |
| Client | Notices and preferences | Verified complete | `14-phase12b-frontend`, `15-phase13a-contracts` | client-portal | In the portal only; no email or SMS |
| Client | Sign a return | Blocked by external dependency | `mr34SignatureAndFiling` | client-signatures | No signature provider |
| Client | Export of own data, account closure | Blocked by owner approval | None | none | Needs the retention policy (R11) |
| Accountant | Work list and dashboard | Verified complete | `06-role-dashboards`, `accountantDashboardMasterplan` | practice | - |
| Accountant | Case: open, evidence, notes, hold | Verified complete | `03-ledger-b2t-cases`, `20-staff-corrections`, `caseWorkflowHttp` | cases | - |
| Accountant | Read values from documents, accept or correct them | Verified complete | `02-practice` | vault | Text recognition itself is not connected |
| Accountant | Use a reviewed value as a tax fact | Blocked by owner approval | `mr38ProfessionalInput` | no function | R12, waits for D13 |
| Accountant | Calculation with evidence | Verified complete | `07-tax-engine`, `moneyPrecision` | tax-engine | Rules wait for a CPA (R7) |
| Accountant | Research, conclusions, form mapping, draft return | Verified complete | `07-tax-engine` | tax-engine | Drafts only |
| Accountant | Risk check and diagnostics | Verified complete | `07-tax-engine` | tax-engine | - |
| Accountant | Company returns 1120-S and 1065 | Partially implemented | `mr43EntityCalculation` | no function | Development server only; simple share by percentage |
| Accountant | Billing: draft, lines, submit | Verified complete | `02-practice`, `17-billing-rework`, `20-staff-corrections`, `22-late-answers` | billing | - |
| Accountant | Electronic filing | Blocked by external dependency | `mr34SignatureAndFiling` | none | No IRS authorization, no transmitter |
| Bookkeeper (accountant portal) | Accounts, bank import, ledger | Verified complete | `20-staff-corrections`, `03-ledger-b2t-cases`, `ledgerImportDuplicates` | practice, book-to-tax | - |
| Bookkeeper (accountant portal) | Reconciliation, reports with versions | Verified complete | `03-ledger-b2t-cases`, `ledgerReportHistory`, `draftChangeAudit` | practice | - |
| Bookkeeper (accountant portal) | Bank and accounting connection | Blocked by external dependency | None | none | No provider account |
| Bookkeeper (accountant portal) | Forms library | Blocked by owner approval | None | open | Two access rules disagree (R22) |
| Reviewer | Review list, approve, return, refuse own work | Verified complete | `03-ledger-b2t-cases`, `07-tax-engine` | cases, tax-engine | - |
| Reviewer | Book-to-tax approval | Verified complete | `03-ledger-b2t-cases` | book-to-tax | - |
| Reviewer | Rule sources and rule sets | Verified complete | `07-tax-engine`, `22-late-answers` | tax-engine | - |
| Reviewer | Quality control and final authorization | Verified complete | `07-tax-engine`, `taxReturnFinalAuthorization` | tax-engine | Stage 10 stays closed in production |
| Reviewer | Access ends with the assignment | Verified complete | `07-tax-engine`, `ledgerYearScope` | all | - |
| Administrator | Engagements, assignments, workload, deadlines | Verified complete | `02-practice`, `06-role-dashboards`, `20-staff-corrections` | practice | Used by managers and administrators |
| Administrator | Staff invitations, activation, suspension | Verified complete | `provider/12-staff-invitation` | staff-access | Open question who may invite administrators (R5) |
| Administrator | Recovery of a lost authenticator by two people | Verified complete | `provider/09-mfa-recovery`, `08-durable-staff-security` | staff-access | - |
| Administrator | Change the role of a member | Blocked by owner approval | None | no function | R9; a new invitation is the way today |
| Administrator | Audit log and security events | Verified complete | `11-appointments`, `16-staff-accessibility` | audit-center | - |
| Administrator | Prices, credits, refunds recorded by two people | Verified complete | `20-staff-corrections`, `17-billing-rework`, `02-practice` | billing | - |
| Administrator | Jobs: list, cancel, retry | Verified complete | `11-appointments`, `mr42AuditTogether` | jobs | - |
| Administrator | Reports on duration and deadlines | Partially implemented | `06-role-dashboards` | practice | Shown as unavailable; needs approved rules |
| Super Administrator | Console with a stored entry for each view | Blocked by owner approval | `superadmin` | super-admin | Works locally; closed in production (R8) |
| Super Administrator | Own security page and authenticator | Verified complete | `superadmin` | identity not hosted | - |
| Public Website | Pages on desktop and phone, page policy | Verified complete | `audit/portal-route-audit`, `contentSecurityPolicy` | open | - |
| Public Website | Consultation request without an account | Verified complete | `12-consultation-legal` | public-consultations | Shows phone and email while closed |
| Public Website | Contact form | Partially implemented | `15-phase13a-contracts`, `14-phase12b-frontend` | closed | Says honestly that it sends nothing; no email provider |
| Public Website | Career application | Verified complete | `mr43CareerApplication`, `23-career-application` | closed | Repaired in MR43 (D97). No file can be sent |
| Public Website | Assistant | Partially implemented | `assistantPrintEscaping` | open | Fixed answers; no AI model |
| Public Website | Second website /public-v2 | Blocked by owner approval | None | open | Demonstration (R21) |
| Public Website | Compliance wording | Blocked by owner approval | None | open | No proof for some claims (R25) |
| AI Workforce | List of 61 agents with their limits | Verified complete | `19-ai-command-center`, `aiWorkforcePerAgentValidation` | AI database missing | Shows that none is in use |
| AI Workforce | Emergency stop | Verified complete | `provider/13-ai-governance`, `mr42AuditTogether` | AI database missing | - |
| AI Workforce | Refusal of agents that are not released | Verified complete | `provider/13-ai-governance` | refused | - |
| AI Workforce | Agents that answer with a real model | Blocked by external dependency | `aiSensitiveInput` | refused | Tested with a stand-in only |
| AI Workforce | Releasing an agent for use | Blocked by owner approval | None | refused | No agent has an approved evaluation |

## Every menu entry and tab

| Role | Opened | Missing for real use |
| --- | --- | --- |
| Client | 15 | Providers, consent and retention wording |
| Accountant | 44 | Signature, filing |
| Reviewer | 26 | CPA-approved rules |
| Practice manager | 18 | Duration and deadline reports; staging approval of migrations |
| Bookkeeper | 8 | Bank and accounting providers |
| Administrator | 39 | Hosted identity; AI database |
| Super administrator | 20 | Closed in production (R8) |

170 were opened: no error, no missing request, no empty screen, no finding of the automatic accessibility check. 480 page visits, by role and screen width: no page error, no accessibility finding of the automatic check, no sideways scrolling.

1,595 controls were traced. 437 send a request, 1,069 change something on the screen only, 79 open a page, 6 are fields and 4 are switched off with a reason. **None is without effect.** Of 284 production functions, 265 are reached by a control, 11 have a route without a screen, and 8 have neither: background work.
