# 1. Executive summary (MR35)

**Baseline:**
- branch `claude/mr33-integration`;
- remote HEAD `018a3250`, verified before work began;
- PR #125 (draft).

**Determination: production NO-GO** (report 14). The code is ready for an owner-authorized staging environment. Release depends on owner, CPA and counsel decisions that engineering cannot make.

## Results

| Area | Outcome | Report |
| --- | --- | --- |
| Hosted CI | All checks green at the baseline; the MR35 head runs after the push | 10 |
| Browser acceptance | **Three consecutive complete runs without unexpected failures** (157/157 default, 68/68 provider each). An earlier round's local failures were traced to Windows socket buffer exhaustion under memory pressure (`ERR_NO_BUFFER_SPACE`); there was no product defect and nothing was hidden by retries | 4, 10 |
| Unit, database and build | 4,374 unit tests, 434 database tests, typecheck, build, and 97 production boundary checks pass | 10 |
| Database (D13) | Catalogue comparison on disposable PostgreSQL: **30** shared table names (not 29), all different; 23 local-only tables; RLS on 196/196 Supabase tables and 0 local ones. Proposal: Supabase is authoritative | 5 |
| AI workforce | **61/61** agents verified locally from 1,339 passing tests. Advisory only, not commissioned | 6 |
| Integrations | None commissioned or certified with a provider. MR35 added alerts for unconfirmed e-file transmissions and stuck signature requests, and staging checks for the sandbox doubles and callback secrets | 9 |
| Portal | New route audit: 360 visits, 7/7 checks. No page errors, no access leaks, no accessibility findings, no sideways scrolling on a phone | 8 |
| Security | **D37 fixed:** production can no longer enable local password sign-in by configuration. 0 dependency vulnerabilities and 0 secret findings | 7 |
| Pull requests | 56 open, classified; none changed | 11 |
| Staging | Plan, generated environment inventory (114 settings, 66 undocumented), migration, backup, monitoring, rollback and smoke steps; release checklist with 19 gates | 12, 13 |

## MR35 commits (on top of `018a3250`)

| Commit | Change |
| --- | --- |
| `6ebd06c1` | E2E stalled-page diagnostics; separate portal audit profile |
| `2ade4e09` | Integration backlog alerts; staging validator rules for the MR34 settings |
| `6e50c300` | Schema comparison test; workforce matrix generator |
| `956a95dc` | **D37:** local sign-in never authorized in production |
| `9c39a1a7`, `13f5dc9c` | Reports and evidence |
| `11bdacf1` | Portal audit classifier and stricter assertions; portal report |
| `0b433f4f` | Traceability hashes |
| (final) | Reports 1, 2, 10 and 14 |
