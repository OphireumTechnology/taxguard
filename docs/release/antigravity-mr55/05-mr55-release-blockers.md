# MR55 Release Blockers and Owner Decisions

1. **R1 (P0, owner-only):** 2 open GitHub secret-scanning alerts for Google API keys. Do not revoke automatically.
2. **R2 / D13 (owner architecture decision):** Authoritative database decision required before applying `docs/proposed-migrations/` (now `14` core + `132` proposed = `146` entries; `43` replay-safe; `13` `NOT VALID` constraints).
3. **AG-D025 production cutover:** Proposal `20261227090000_taxguard_reviewed_facts_lineage.sql` is implemented and verified locally (`RC=0`, Edge E2E `1/1` PASS), but remains **review-only** until D13 approval and hosted migration execution.
4. **AG-D014 (owner policy decision):** Centralized `passwordPolicy.ts` keeps `UNIFIED_MIN_POLICY_APPROVED = false` until owner approves unifying 8/12-character minimums.
5. **R7 / R30 + `qualDivTax` (CPA / regulatory):** 2026 rule-pack slot remains fail-closed with zero invented rates. `taxCalculationEngine.ts:242` QDIV single-threshold rate remains flagged `PROVISIONAL`.
6. **R32 / R33 + A09 stage conflict:** `origin/review/a09-verified-collection-20261226` (`946785b4`) is actively modifying `src/server/ai/workforce/sqlWorkforceStore.ts`; `R33` audit-log writes intentionally deferred to avoid overwriting A09 work.
7. **R3–R6, R10, R11, R17, R18, R25 legal sign-off, R29, R31:** External infrastructure, branch protection, policy, and legal approvals remain open.
8. **A39:** Remains reserved and fail-closed HTTP `503`.
9. **Drive C: scratch copy:** Preserved untouched pending explicit owner approval to delete.
