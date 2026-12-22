# 7. Portal feature completion (MR36)

**Opening a page is not the same as completing a business process.** All eight portals are therefore rated partially implemented.

## Route audit

19 of 19 checks passed: 30 routes × 7 sessions × 2 widths = 420 visits. No page error, no missing route, no protected page shown to the wrong person, no detectable accessibility defect and no sideways scrolling. The bookkeeper is not one of the seven sessions; the default browser suite covers that role.

| Session | Staff area | `/staff/super-admin` | `/admin/*` | `/portal/*` |
| --- | --- | --- | --- | --- |
| Signed out | sign-in | sign-in | sign-in | sign-in |
| Client | moved to `/portal` | moved to `/portal` | refused | shown |
| Accountant, reviewer, manager, administrator | shown | refused | refused | client sign-in |
| Super administrator | moved to the console | shown | shown | client sign-in |

The super administrator now also sees `/staff/account-security` (D40).

## Controls

2,101 controls in 226 files; 0 without a handler, form or destination. The evidence file lists each control's component and handler, and the API calls of its file.

## Requirements

| ID | Requirement | Status | Evidence or what is missing |
| --- | --- | --- | --- |
| 04.01 | Client portal | PARTIALLY IMPLEMENTED | Works locally; signature, notices and files need providers |
| 04.02 | Accountant portal | PARTIALLY IMPLEMENTED | Works locally; its production routes wait for approval |
| 04.03 | Bookkeeper portal | PARTIALLY IMPLEMENTED | Default profile covers it; not a session in the route audit; no bank feed |
| 04.04 | Reviewer portal | PARTIALLY IMPLEMENTED | Works locally; production routes wait for approval |
| 04.05 | Manager portal | PARTIALLY IMPLEMENTED | Works locally; production routes wait for approval |
| 04.06 | Administrator portal | PARTIALLY IMPLEMENTED | Works locally; staff access API has no production route |
| 04.07 | Super administrator portal | PARTIALLY IMPLEMENTED | Browser-verified; no tenant management, no production API, audit entries in memory |
| 04.08 | AI workforce command center | PARTIALLY IMPLEMENTED | Shows live governance state; no agent is commissioned |
| 04.09 | Inventory of interactive controls | COMPLETE AND VERIFIED | 2,101 controls in 226 files, 0 without effect (static check) |
| 04.10 | Each action traced to service, route, function, authorization, audit and test | PARTIALLY IMPLEMENTED | Component, handler and API call are inventoried; the rest is per module, not per control |
| 04.11 | Privileged actions enforced on the server | COMPLETE AND VERIFIED | Route audit, access-control and database suites |
