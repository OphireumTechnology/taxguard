# 12 — Client Portal Verification

- **Source & feature inventory:** 16 client-portal features tracked in [portal-features.csv](portal-features.csv): 11 implemented & verified locally, 3 blocked by owner approval (registration policy R17, Stages 9–18, data export/closure R11), 2 blocked by external providers (real online payment, e-signature provider).
- **Repairs affecting Client Portal:**
  - `AG-D005`: Strict validation of `taxYear` and `version` query parameters on `/api/documents` and `/api/vault/.../download`, plus upload filename traversal sanitization.
  - `AG-D007`: Abort listener cleanup in `src/utils/readTimeLimit.ts` prevents listener leaks on long-lived `AbortSignal`s during portal requests.
  - `AG-D009`: Fail-closed `401 SESSION_INVALID` on malformed session expiry timestamps.
- **Unresolved items:** R17 (open vs invitation-only registration), R11 (export/deletion retention policy), R21 (`/public-v2` demonstration site decision), R25 (unproven compliance claims).
