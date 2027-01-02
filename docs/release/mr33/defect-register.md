# MR33 defect register

Base: `2a63192b` (main). Repairs: branch `claude/mr33-integration`. All evidence uses synthetic data on a local machine.
"PostgreSQL application" means `src/server/postgresApp.ts`; "reviewed application" means `src/server/productionApp.ts`.

| ID | Severity | Defect | Evidence | State |
| --- | --- | --- | --- | --- |
| D1 | Critical | `server.ts` started the PostgreSQL application in production and bypassed the reviewed one (21b1f46b) | `production-boundary-smoke` fails on main, 91 checks pass here | Repaired |
| D2 | Critical | Start-up ran schema creation against the configured database; 30 table names collide with the Supabase proposal | `mr33ProductionRefusals` | Repaired |
| D3 | Critical | Password sign-in gave a full session although MFA was marked enabled | `mr33ProductionRefusals` | Refused in production. The local application still has no second factor |
| D4 | High | Self-registration without e-mail verification | `mr33ProductionRefusals` | Refused in production |
| D5 | High | Any staff member could read and change every client of the firm | `mr33AccessControl` | Repaired |
| D6 | Critical | Stage 10 could be sealed without a current independent review | `taxguardWorkflowAndAccounting` | Repaired (PR 123) |
| D7 | High | Stages could advance without stored evidence | same | Repaired (PR 123) |
| D8 | High | Fixed demo staff were assigned to real cases | same | Repaired (PR 123 and here) |
| D9 | High | A random signing secret was used silently when none was configured | `mr33ProductionRefusals` | Repaired |
| D10 | Medium | Database error text was returned to callers | `mr33AccessControl` | Repaired |
| D11 | High | The archive claimed to be immutable and filed without evidence | `taxguardWorkflowAndAccounting` | Repaired (PR 123): inventory only, Stage 16 stays closed |
| D12 | High | Two requests could fork the audit chain or run one idempotent command twice; a key could be reused with other content | `mr33AccessControl` | Repaired |
| D13 | High | Two database schemas and two identity models; no decision which one is authoritative | schema comparison | Open: owner decision |
| D14 | High | Appointments of every client were visible to all staff | `mr33AccessControl` | Repaired |
| D15 | High | A document of another client could be taken over by supplying its id | same | Repaired |
| D16 | High | A missing document decision counted as approval; uploaders verified their own files | same | Repaired |
| D17 | High | Sessions of other users could be listed and revoked; an invitation could grant administrator | same | Repaired |
| D18 | High | Case reassignment without role, firm or audit checks | same | Repaired |
| D19 | High | Invoices: self-approval, payment above the balance, refunds that did not change the invoice | same | Repaired |
| D20 | High | The browser suite could not sign in on main | suite stopped after 5 files: 25 failed, 22 skipped, 0 passed | Repaired; result in `verification-results.md` |
| D21 | Medium | The control centre reported 60 working agents and test counts that nobody measured | `securityAndHttpRoutes` | Repaired: 3 bounded handlers, unverified values say so |
| D22 | High | `npm run dev` with a hosted `DATABASE_URL` would create tables and demo accounts there | `mr33ProductionRefusals` | Repaired |
| D23 | Medium | Raw PostgreSQL files with demo password hashes were tracked in git | `git ls-files` | Untracked here; still in the history |
| D24 | High (development) | vite before 6.4.6, GHSA-p4f5-76q4-ffq7 | `npm audit`: 0 after the update | Repaired |
| D26 | Medium | Default client in some routes, invented calendar slots, questionnaire and request answers without version, audit or closing rule | `mr33AccessControl` | Repaired in the PostgreSQL application; a missing tax year is refused (registration uses the year being filed) |
| D27 | High | 2025 standard deduction wrong in three calculators; 2025 brackets used for every year; typed-in figures counted as final | `mr33TaxYearRules` | Repaired: 2025 only, others refused, typed-in figures are provisional. A CPA must confirm the tables |
| D28 | High | Malformed input left a request hanging for ever | `mr33AccessControl` | Repaired |
| D29 | High | An approved return could be recalculated and then signed or filed without a new approval; facts newer than the calculation were ignored | `mr33ApprovedReturnLock` (5 of 5 failed before) | Repaired |
| D30 | Medium | An 1120-S or 1065 used the owner's Schedule C facts as entity income | `taxguardWorkflowAndAccounting` | Repaired |
| D31 | Low | A10 refused a forbidden decision with a different code than the other agents (PR 118) | `aiWorkforcePerAgentValidation` | Repaired |
| D32 | Medium | In the PostgreSQL application one person can post a journal entry and finalize a reconciliation; the reviewed practice stack requires a second person | `mr33LedgerSecondPerson` (5 of 5 failed before) | Repaired: entries start as drafts, a reviewer other than the preparer posts them, drafts are discarded with an audit record, reconciliations are finalized by a second person |
| D33 | Medium | Rate limits were counted per process, so several servers multiplied every limit | `sharedRateLimit`, `sharedRateLimit.db` | Repaired in code (MR34); shared store waits for migration approval |
| D34 | Medium | Nothing tied a signature to the approval it was for; a transmission had no maker-checker; provider callbacks had no authentication contract | `mr34SignatureAndFiling` | Contract added (MR34); providers not commissioned, production stays `PROVIDER_BLOCKED` |
| D35 | Low | Resuming a case that was not on hold answered differently on the two merged branches | `taxguardWorkflowAndAccounting` | Unified on `CASE_NOT_ON_HOLD` (MR34 merge) |
| D36 | Medium | Firm checklists were loaded twice; a slow first answer arriving last hid a checklist just saved | E2E `05-document-requests` (4 of 4 failed once) | Repaired (MR34, `b1cd098b`) |
| D37 | Medium | `isLocalAuthAuthorized()` allowed local password sign-in in production when `TAXGUARD_ALLOW_LOCAL_AUTH=true` (no production route used it; one setting stood between a misconfiguration and sign-in without AAL2) | `localAuthProductionRefusal`, `stagingEnvironmentValidator` | Repaired (MR35, `956a95dc`) |

D25 and findings about hosted systems are not listed here because this repository is public. They are in the owner's private report.
