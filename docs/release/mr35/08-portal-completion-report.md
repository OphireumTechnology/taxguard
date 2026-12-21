# 8. Portal completion report (MR35)

## How this was produced

| | |
| --- | --- |
| Command | `E2E_PROFILES=audit E2E_KEEP_LOG=1 PORTAL_AUDIT_OUT=<file> npm run test:e2e` |
| Test | `src/tests-e2e/audit/portal-route-audit.e2e.test.ts` (new in MR35) |
| Commit | test at the final MR35 commit; audit run 4 |
| Result | **7 of 7 checks passed**: 360 visits (30 canonical routes × 6 sessions × 2 widths) |
| Evidence | `docs/release/mr35/evidence/portal-route-audit.json` (outcome, final path, the first 160 characters of page text, page errors, accessibility findings and overflow for every visit); `scratchpad/logs/mr35-portal-audit4.log` |

Sessions:
- anonymous;
- the synthetic client, with a real API sign-in;
- the synthetic accountant, reviewer, manager and administrator, each through the real staff sign-in with TOTP.

Widths are 1440 and 375 px. Every route is opened directly by URL; this covers the about 20 canonical routes the default profile never opens directly.

| Check | Result |
| --- | --- |
| No page error (uncaught exception or console error) on any visit | 0 visits with errors |
| Every canonical route resolves (no "Resource Not Located") | 0 not found |
| Nobody signed out sees a protected page, and no redirect lands on one | pass |
| A client never sees a staff or admin page; redirects must land outside both areas | pass |
| No automatically detectable accessibility defect (`auditAccessibility`) | 0 findings |
| No sideways scrolling at 375 px | maximum overflow 0 px |

Outcomes across the 360 visits: 127 shown, 128 sign-in, 78 refused in place, 27 redirected.

## Route × session matrix

"Shown" means the page rendered for that session. "Refused" means it answered in place with "403 · Access Denied", "Access Restricted" or "Super administrator access is required". "→" means the session was sent to its own area.

| Route | anonymous | client | accountant | reviewer | manager | admin |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | shown | shown | shown | shown | shown | shown |
| `/about` | shown | shown | shown | shown | shown | shown |
| `/services` | shown | shown | shown | shown | shown | shown |
| `/industries` | shown | shown | shown | shown | shown | shown |
| `/tax-strategies` | shown | shown | shown | shown | shown | shown |
| `/book-consultation` | shown | shown | shown | shown | shown | shown |
| `/portal` | sign-in | shown | sign-in | sign-in | sign-in | sign-in |
| `/portal/login` | sign-in | → /portal | sign-in | sign-in | sign-in | sign-in |
| `/portal/register` | sign-in | → /portal | sign-in | sign-in | sign-in | sign-in |
| `/portal/dashboard` | sign-in | shown | sign-in | sign-in | sign-in | sign-in |
| `/portal/documents` | sign-in | shown | sign-in | sign-in | sign-in | sign-in |
| `/portal/collection` | sign-in | shown | sign-in | sign-in | sign-in | sign-in |
| `/portal/requests` | sign-in | shown | sign-in | sign-in | sign-in | sign-in |
| `/portal/appointments` | sign-in | shown | sign-in | sign-in | sign-in | sign-in |
| `/portal/profile` | sign-in | shown | sign-in | sign-in | sign-in | sign-in |
| `/staff` | sign-in | → /portal | shown | shown | shown | shown |
| `/staff/login` | sign-in | → /portal | → /staff | → /staff | → /staff | → /staff / shown |
| `/staff/workspace` | sign-in | → /portal | shown | shown | shown | shown |
| `/staff/super-admin` | sign-in | → /portal | refused | refused | refused | refused |
| `/admin/master/ai` | sign-in | → /portal | shown | shown | shown | shown |
| `/admin/login` | sign-in | refused | refused | refused | refused | refused |
| `/admin/dashboard` | sign-in | refused | refused | refused | refused | refused |
| `/admin/users` | sign-in | refused | refused | refused | refused | refused |
| `/admin/security` | sign-in | refused | refused | refused | refused | refused |
| `/admin/audit` | sign-in | refused | refused | refused | refused | refused |
| `/admin/ai-control` | sign-in | refused | refused | refused | refused | refused |
| `/admin/settings` | sign-in | refused | refused | refused | refused | refused |
| `/staff/forms` | sign-in | → /portal | shown | shown | shown | shown |
| `/staff/account-security` | sign-in | → /portal | shown | shown | shown | shown |
| `/portals` | sign-in | → /portal | sign-in | sign-in | sign-in | sign-in |

Reading the matrix:

- **Client and staff areas are separate.** Staff see the client sign-in on `/portal/*`, and a client is sent to `/portal` from every staff area. Invitation-only staff access is tested in MR34 row 2.
- **The admin portal (`/admin/*`) and the super administrator console (`/staff/super-admin`) require a super administrator** (`canInspectDashboards`). Every synthetic role, including the administrator, is refused. **No E2E session has the super administrator role**, so the rendered admin command center is not exercised in a browser. Unit tests cover it: `superAdminPortal.test.tsx`, `adminRecoveryServerSecurity.test.ts` and `adminRecoveryHttp.test.ts`. Adding a synthetic super administrator to E2E is open engineering work.
- `/admin/master/ai` is the staff AI command center (E2E `19-ai-command-center`), shown to staff and refused to clients.

## Defects and observations

| ID | Finding | Classification | Action |
| --- | --- | --- | --- |
| T1 | The first audit run reported 28 client "renders" of staff and admin pages | **Test defect, not a product defect.** The classifier counted a redirect to `/portal` as a render. It also missed the CSS-uppercased "403 · ACCESS DENIED" and the other refusal wordings | Fixed: a redirect is its own outcome and must land outside the staff and admin areas. The refusal patterns are case-insensitive. The assertions were tightened, not loosened: `/staff` itself is now included, and anonymous redirects onto protected pages fail |
| O1 | A signed-in administrator who opens `/staff/login` sees their workspace, but the address stays `/staff/login`; the other staff roles move to `/staff`. Same at both widths | Low, cosmetic. The content is correct and authorized | Offered as a separate task; not fixed in MR35 |

## 18 workflow stages

The stage-by-stage state is in `docs/release/mr33/verification-matrices.md` ("18 stages"): the gate, the professional control, the state and the main gap for each stage. Nothing in MR35 changes it. Stages 11–13 are still blocked on provider commissioning (report 9). Stage 16 is blocked on the retention policy, and stages 17–18 are verified in isolation only.

## Buttons and forms

The default and provider E2E profiles (157 and 68 tests, three consecutive clean runs, report 10) drive the working forms and buttons through real sign-ins. Examples: registration, sign-in with TOTP, uploads, document requests, checklists, messaging, appointments, billing and credits, ledger and reconciliation, case workflow, form mapping, draft return, review and AI command center. A one-by-one inventory of every button was not produced. An MR35 scan of the UI for placeholders found only honest status labels ("Not implemented", "Prototype only").
