# 23 — Performance, Timeouts & Concurrency

- **Concurrent case creation (`AG-D013`):** Fixed `LiveWorkflowRepository.getOrCreateCase` returning stale default `{ activeStage: 1 }` on `INSERT ... ON CONFLICT DO NOTHING`.
- **Event listener leak (`AG-D007`):** Fixed `withReadTimeLimit` retaining abort listeners on reused caller `AbortSignal`s after normal completion.
- **CPU/memory DoS (`AG-D004`, `AG-D012`):** Capped password length at `1024` chars across **all 3** server password-hashing modules (`authSecurity.ts`, `src/server/auth.ts`, `src/server/middleware/auth.ts`) and password endpoints (`authRoutes.ts`, `auth.routes.ts`).
- **Unbounded pagination (`AG-D005`):** `GET /api/jobs` now enforces `limit` 1–100 and `offset` 0–10,000.
- **PR #126 serialization observation:** PR #126 CI failed once on `durableEngagementRepository.db.test.ts:72` (`could not serialize access due to concurrent update`); on PR #125 base (`8cf06950`), `durableEngagementRepository.db.test.ts` passed **8/8**.
- **R23 (20s intermittent audit log stall):** Remains open; root cause unproven. `slowRequests` middleware records requests exceeding 5 seconds without logging PII/query strings.
- **R19:** 144 unindexed foreign keys await load measurement on staging.
