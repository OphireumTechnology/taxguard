# 26 — Concurrency & Isolation

`load.json` duplicate submissions: **40 sent -> 1 created (144ms)**; queue: **300 jobs / 8 workers -> 300 distinct completed**; `AG-D013`/`AG-D020`/`AG-D021` enforce transactional consistency & exact-version lineage.
