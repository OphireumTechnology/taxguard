# 6. Portal completion matrix (MR41)

**The portals work locally with synthetic data. They are not complete for real use.** In production, 20 groups of routes stay closed until the owner approves the migrations.

New in MR41: a test opens every menu entry and every tab of every role. 170 were opened: no error, no missing request, no empty screen, no finding of the automatic accessibility check. It is part of `E2E_PROFILES=audit npm run test:e2e`.

| Portal | Menu entries and tabs opened | Missing for real use |
| --- | --- | --- |
| Client | 15 | Providers, consent and retention wording |
| Accountant | 44 | Signature, filing |
| Reviewer | 26 | CPA-approved rules |
| Practice manager | 18 | Duration and deadline reports; staging approval of migrations |
| Bookkeeper | 8 | Bank and accounting providers |
| Administrator | 39 | Hosted identity; AI database |
| Super administrator | 20 | Closed in production (R8) |

The super administrator's console uses a list instead of a menu; its own suite opens each dashboard. 480 page visits, by role and screen width: no page error, no accessibility finding of the automatic check, no sideways scrolling.

## Controls

1,602 controls were traced. 439 send a request, 1,074 change something on the screen only, 79 open a page, 6 are fields and 4 are switched off with a reason. **None is without effect.** Of 284 production functions, 265 are reached by a control, 11 have a route without a screen, and 8 have neither: background work.

## Features by state

| Feature | State |
| --- | --- |
| Registration, onboarding, documents, requests, messages, appointments, invoices | Work locally |
| Preparation, review, approval, delivery to the client | Work locally |
| Bookkeeping, reconciliation, reports | Work locally |
| Signature, electronic filing, status from the tax authority | **Closed**: need a provider and authorizations |
| Real payment, email, video, calendar, text recognition, virus check | **Need a provider** |
| AI agents | Advice only; none is switched on. AI screens say "unavailable" without their database |
| Reports of managers on duration and deadlines | Shown as unavailable; need approved rules |
| Client export and account closure | Shown as unavailable; need the retention policy (R11) |
| Second website `/public-v2` | **Demonstration only** (R21) |
| Seven old screens with simulated text | Cannot be opened (R24) |

Evidence: `evidence/menu-sweep.csv`, `evidence/controls.csv`, `evidence/routes.csv`.
