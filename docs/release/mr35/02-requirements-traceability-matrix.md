# 2. Requirements traceability matrix (MR35)

This maps each requirement of the MR35 directive to what was done, the evidence and its state. The product's own traceability (230 requirements, 61 agents, 18 stages) is `docs/taxguard-master-traceability.json`, verified by `node scripts/verify-local-traceability.mjs` (PASS at `0b433f4f`).

States:
- **Met:** done and verified locally.
- **Partly met:** done as far as engineering can go.
- **Blocked:** needs an authorization.
- **Not met.**

| # | Requirement | What was done | Evidence | State |
| --- | --- | --- | --- | --- |
| 0 | Verify the remote HEAD before beginning | `git fetch`; `origin/claude/mr33-integration` = `018a3250`, matching the directive | report 10 | Met |
| 0 | Enable Auto-fix for PR #125 if supported and authorized | Requested; refused by the session's permission check; not worked around | report 10 | Blocked (owner) |
| 1 | Every hosted check passes; root causes fixed; no disabled tests | All hosted checks passed at `018a3250`. The MR35 head runs after the push | report 10 | Met at baseline; head pending |
| 2 | 157/157 default and 68/68 provider | Achieved in four complete runs | report 10 | Met |
| 2 | Investigate the staff sign-in timeouts, with traces, network, console, server logs and resources | `reportStalledPage` diagnostics; root cause `net::ERR_NO_BUFFER_SPACE` under memory pressure; resource sampling | report 4 (E1, G-DIAG) | Met |
| 2 | Regression coverage for confirmed defects | The diagnostics stay in `staffLogin`. No product defect was confirmed in E1, so no product regression test applies | report 4 | Met |
| 2 | Three consecutive complete runs without unexpected failures | Round B, runs 1–3 at `13f5dc9c` | report 10 | Met |
| 3 | Compare tables, columns, types, indexes, constraints, triggers, functions and RPC signatures | `schemaReconciliation.db.test.ts` on disposable PostgreSQL | report 5, evidence JSON | Met |
| 3 | Document the overlapping tables (the directive said 29) | 30 measured; every one differs | report 5 | Met |
| 3 | Propose Supabase as authoritative | Proposed, with reasons | report 5 | Met (decision D13 open) |
| 3 | Non-destructive migrations, rollbacks and data preservation | Approach defined; the MR34 proposal has its rollback. Ports of the 23 local-only tables wait for D13 | report 5 | Partly met |
| 3 | Validate on disposable databases; RLS, tenant isolation, role permissions | Database suite 434/434; RLS on 196/196 | reports 5, 10 | Met (local) |
| 3 | No hosted migration without approval | None run | — | Met |
| 4 | Audit A00–A60 for each listed property; 61-agent matrix with test evidence | Generated from a test report: 1,339/1,339 passed; 61/61 verified locally; agent-to-agent section added | report 6 | Met (local, not commissioning) |
| 5 | Provider readiness: callbacks, authentication, retries, monitoring, fail-closed | Per integration; MR35 added backlog alerts and validator rules | report 9 | Met for code; providers not commissioned |
| 5 | Distinguish sandbox from production; never simulate a real filing or signature | Doubles are refused in production and staging and never satisfy Stage 13 | report 9 | Met |
| 6 | Every page, route and API dependency for every portal; 18 stages | Portal audit of 30 routes × 6 sessions × 2 widths; stages from the MR33 matrix | report 8 | Partly met (no browser super administrator; no button-by-button inventory) |
| 6 | Repair confirmed defects and add regression tests | T1 (test defect) fixed. O1 cosmetic, offered as a separate task | report 8 | Partly met |
| 7 | Reinventory and classify the open pull requests; close or merge nothing | 56 open; 7 categories | report 11 | Met |
| 8 | Security verification (all areas listed) | Mapped to tests. D37 fixed. npm audit: 0 vulnerabilities. Secret scans: 0 findings | report 7 | Met (local); outside review open |
| 9 | Build, environment inventory, deployment, migration, backup, monitoring, rollback, smoke tests, acceptance | Plan and generated inventory (114 names) | reports 12, 13 | Met as a plan; no deployment |
| 10 | 14 reports under `docs/release/mr35/`, each result with its command, SHA, result and evidence | This set | `docs/release/mr35/01`–`14` | Met |
| R | Push repairs to the integration branch by fast-forward; update PR #125 | After this report | report 14 | See report 14 |
