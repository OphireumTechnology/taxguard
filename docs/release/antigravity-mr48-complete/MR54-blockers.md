# MR54 Open Blockers and Owner Decisions

1. **R1 (P0, owner-only):** 2 open GitHub secret-scanning alerts for Google API keys. Do not revoke automatically.
2. **R2 / D13 (owner architecture decision):** Authoritative production database decision (14 core + 131 proposed migrations; 43 replay-safe; 13 `NOT VALID` constraints).
3. **AG-D025 backend parity (architecture/migration decision):** `POST /api/vault/clients/:clientId/extractions/:fieldId/record` exists only on `postgresApp.ts` (`vaultAndOperationsRoutes.ts`), not yet on durable `server.ts` (`vault.routes.ts` / proposal-027 RPCs). UI now fails closed truthfully (`FACT_PROMOTION_UNAVAILABLE`). Implement durable RPC only after D13 / schema alignment approval.
4. **AG-D014 (owner policy decision):** Centralized `passwordPolicy.ts` keeps `UNIFIED_MIN_POLICY_APPROVED = false` until owner approves unifying 8/12-character minimums.
5. **R7 / R30 + `qualDivTax` (CPA / regulatory):** 2026 rule-pack slot fails closed with zero invented rates. `taxCalculationEngine.ts:242` QDIV flat 15% single threshold (`48350`) remains flagged `PROVISIONAL` pending CPA-approved rate table.
6. **R3–R6, R10, R11, R17, R18, R25 (legal review), R29, R31:** External infrastructure, branch protection, policy, and legal sign-offs remain open.
7. **R32 / R33 + A09 stage conflict:** Coordinate with `origin/review/a09-verified-collection-20261226` (`a63b7b8e`, `Stage 2` vs local MR48 `Stages 3–4`) and `sqlWorkforceStore.ts` audit-log writes (`0` writes). Do not overwrite A09 branch.
8. **A39:** Remains reserved and fail-closed HTTP `503`.
9. **Drive C: scratch copy (`C:\Users\USER\.gemini\antigravity\scratch\taxguard`):** Preserved untouched pending explicit owner authorization to delete.
