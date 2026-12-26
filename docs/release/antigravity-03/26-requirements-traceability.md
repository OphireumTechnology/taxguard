# 26 — Requirements Traceability Matrix

Generated offline via `node scripts/build-local-traceability.mjs` and verified via `node scripts/verify-local-traceability.mjs` (**PASS**, 230 requirements, 61 agents, 18 stages, 770 inventoried documents and migrations).

| Dimension | MR47 Baseline | Recalculated Current (`antigravity-03`) | Denominator Change Explanation |
|---|---|---|---|
| `source_implementation` | 130/230 (56.5%) | **130/230 (56.5%)** | Unchanged — repairs harden existing code, adding no new product capability. |
| `automated_validation` | 60/230 (26.1%) | **60/230 (26.1%)** | Unchanged — browser acceptance on canonical traceability rows remains `NOT VERIFIED`. |
| `permanent_database_implementation` | 14/129 (10.9%) | **14/139 (10.1%)** | Denominator grew by +10 proposed SQL migrations (including MR47 `20261226*`); core applied remains 14. |
| `api_integration` | 57/230 (24.8%) | **57/233 (24.5%)** | Denominator grew by +3 `DURABLE_GATED` routes; production-answering routes remain 57 (`DURABLE=40`, `STATELESS=3`, `DIAGNOSTIC=14`). |
| `frontend_integration` | 19/47 (40.4%) | **19/47 (40.4%)** | Unchanged. |
| `browser_acceptance` | 0/230 (0%) | **0/230 (0%)** | Unchanged — independent full-row browser acceptance remains `NOT VERIFIED`. |
| `production_commissioning` | 0/1 (0%) | **0/1 (0%)** | Unchanged — no live Supabase/Railway cutover. |
| `professional_and_regulatory_acceptance` | 0/1 (0%) | **0/1 (0%)** | Unchanged — `OWNER_APPROVED_PROPOSALS` is empty. |

Full CSV register: [requirements.csv](requirements.csv).
