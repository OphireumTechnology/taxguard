# 9. Portal completeness report

| Check | Result |
| --- | --- |
| Menu entries and tabs opened, all roles | 170, 0 with a problem |
| Page visits by role and screen width | 480, 0 with an error, an accessibility finding or sideways scrolling |
| Addresses without a page, buttons without a function | None found |
| Invented records in the working portals | None found. The public home page shows samples that are labelled as samples |
| Loading errors that looked like "none" | Repaired (D103, D109) |

| Portal | Works locally | Missing |
| --- | --- | --- |
| Client | Start form, documents, requests, messages, appointments, invoices, notices | Real payment, signature, stages 9 to 18 |
| Accountant and bookkeeper | Cases, documents, ledger, calculation, research, drafts, billing | Signature, filing, bank connection, company returns |
| Reviewer | Review of documents, ledger, calculations, conclusions, drafts | Rules approved by a CPA |
| Manager | Clients, team, requests, tasks, workload | Reports on duration and deadlines |
| Administrator | Staff, prices, categories, audit log | Works locally; staff access is closed in production (R5) |
| Super administrator | Control centre | Closed in production (R8) |

| Stages | State |
| --- | --- |
| 1 to 8 | Work locally, with human approval, order, versions and history |
| 9 to 18, development server | Emulated, with stand-in providers |
| 9 to 18, production | **Closed on purpose.** The portal says so and shows no invented figures |

The state of each feature and stage: `docs/release/mr43/07-portal-completion-matrix.md` and `08-stages-01-18-verification-report.md`.

**Old code:** 81 components, among them old views for stages 4 to 18, are not opened by any page (R24). They were not repaired and not removed. Removing them needs the owner's approval.
