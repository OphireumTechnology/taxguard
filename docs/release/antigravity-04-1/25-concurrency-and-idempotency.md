# 25 — Concurrency and Idempotency

`AG-D013` re-reads persisted row on conflict in `getOrCreateCase`. `AG-D018` validates `expectedVersion`. PostgreSQL idempotency and concurrency suites all passed inside `test:db` (617/617).
