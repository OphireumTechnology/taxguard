# 10. Portal completion (MR39)

**No portal is complete for production.** The work below runs locally with synthetic data. In production most of it stays closed until the owner approves the migrations.

| Portal | Works, tested in a browser | Missing, and why |
| --- | --- | --- |
| Client | Registration, sign-in, MFA, onboarding, document requests and upload, messages, appointments, invoices, approved return, notifications | Signing, filing status and virus-checked downloads (providers); registration rule (R17) |
| Accountant | Cases, documents, extracted values, ledger, conclusions, **starting a calculation (new)**, form mapping, draft return, checks before review | Figures for 2025 confirmed by a CPA (R7); filing (provider) |
| Bookkeeper | Ledger, reconciliation, reports, **accounts, bank import from a file, statement clearing, stored report versions (new)** | Automatic bank feed (not built) |
| Reviewer | Independent review, return for correction, approval, tax rules, **form rules and return templates (new)** | Policy on who may approve tax content (owner) |
| Practice manager | Team, tasks, deadlines, billing, **price list, removing an invoice line, ending an assignment, client type (new)** | |
| Administrator | Invitations, approval of new staff, suspension, ending sessions, MFA recovery, audit log, **workpaper categories (new)** | Changing a role (R9, needs approval) |
| Super administrator | Console, read-only view of each dashboard, stored audit entry per view | Closed in production (R8) |

## By topic

| Topic | State |
| --- | --- |
| Registration | Clients register themselves; staff and administrators need an invitation |
| Sign-in and MFA | Works; required for all staff |
| Ending sessions | One session, all sessions of a person, and on suspension |
| Onboarding, documents, validation | Works; the virus scanner and text recognition are stand-ins |
| Tax preparation | Works with synthetic rules only. No tax rule was invented |
| Review and approval | Always a second person |
| Billing | Works; no real payment |
| Reports | Stored, numbered, unchangeable; a changed ledger is shown as such |
| Notifications | In the application. Email waits for a provider |

## Checks

480 page visits, by role and screen width: no page error, no accessibility finding of the automatic check, no sideways scrolling.

| Item | Count |
| --- | --- |
| Controls | 1,602 |
| change something on the screen only | 1,074 |
| send a request | 439 |
| open another page | 79 |
| form fields and switched-off buttons | 10 |
| **do nothing** | **0** |

Of 284 production functions, 265 are reached by a control. 11 have a route but no screen, and 8 have neither: background jobs, and the contact form that production does not store.
