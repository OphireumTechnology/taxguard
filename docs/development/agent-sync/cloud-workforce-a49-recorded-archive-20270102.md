# Cloud workforce A49 / A10 acceptance — intent
Run 2027-01-02 (Asia/Manila). Scope: A49 recorded case-file seal and completeness advisory; A10 hosted CI teardown reliability (not staging). Base 9b613c454fa40ef6f040270a077a38fb9e9e8169; main 2a63192bdf294de1d1508c0b366cffff1d3fdf93; protocol ea454af66a1a15601a57d2b2ec52e6f9dfc1f41d.
Read actual current handoffs Claude 5c248fd07da1dd0be3f84cb33a8dd09bb7fc0052, Antigravity dd521c93b0fdbff41950a6bfa4873c9ce84918bf. Acknowledge Claude MD60 9180d38d069d11b7ba6e10ffc17f3265d0bd01da, Antigravity MD61 64a37f5ae5598fbdc90b2306ef4a8a00ff493e7b, integration #144 300cf2dfa39b7ff9a7bb012d7df9dbf46a355fdf. Examined #140–144 actual A49 handler and adapter/dispatcher/UI; no new A49 implementation found. Shared file differences include prior workforce slices; exact baseline preserves them. A09 d2d3f738e1827b9a5426fca932ad9b17dd0307de, A10 82d7b1b6abf7b323d672f80c22952188c8cad657. Avoid others' archive writers, legal holds, migrations, policy and UI design changes. A48 run 53267762857: 8/9, 951 DB assertions pass, A10 suite teardown reports TEST_DATABASE_CONNECTIONS_STILL_OPEN:1. A bounded disconnect observation may distinguish asynchronous backend exit from a genuine leak; never terminate sessions or suppress a persistent leak. Harness identical across current Claude/AG/PR140–144. 
Files/contracts reserved for this run only:
- src/server/ai/workforce/a49RecordedArchive.ts
- src/server/ai/workforce/contracts.ts
- src/server/ai/workforce/WorkforceDispatcher.ts
- src/server/ai/workforce/productionWorkforceEnvironment.ts
- src/server/ai/workforce/batches/batch5PracticeOperations.ts
- src/components/workspace/CaseAiWorkforcePanel.tsx
- src/components/workspace/A49ArchiveEvidenceView.tsx
- src/tests/a49RecordedArchive.test.ts
- src/tests-db/a49ArchiveEvidence.db.test.ts
- src/tests-db/harness.ts
- src/tests-db/waitForDatabaseDisconnect.ts
- src/tests/databaseDisconnectWait.test.ts
A49 uses existing canonical case-file contents + latest seal, current workpaper and unresolved point metadata; no archive/retention/export/filing mutation, no caller checksum as proof; human ACK only of exact recorded snapshot, not statutory retention or archive authorization. A39 stays reserved. Focused synthetic dispatcher and disconnect regression; add disposable DB regression for naturally triggered CI. No migration execution by this task, main push, merge, deployment, workflow rerun, secrets, production settings or user drive access. Intent expires at end of this run; report exact code SHA and evidence/blockers. Partial sync, staging/production NO-GO.

## Result — published review checkpoint
- Intent: 19d16e42c2b6a66aa96d8b29593b69f44d77b5ef.
- A10 synthetic CI teardown fix: 7080a790cb86fb4cee3dabb47fc4fb04e7b0cf65.
- A49 executable code: 9fade7862f68a0842e471745e99d800a87aa5f38. Code is retrieved and byte-checked for all 13 exact files. Natural validation branch `chatgpt/workforce-a49-recorded-archive-20270102` points to the exact code SHA: [development CI 53287012197](https://github.com/OphireumTechnology/taxguard/actions/runs/53287012197) (in progress; do not infer acceptance).
- Re-fetched all observed named refs and all 74 open PR heads immediately before fast-forwarding; no change found. Main unchanged. No protected route, schema/migration, settings, PR or external deployment edit.
- Scoped files:
- src/server/ai/workforce/a49RecordedArchive.ts
- src/server/ai/workforce/contracts.ts
- src/server/ai/workforce/productionWorkforceEnvironment.ts
- src/server/ai/workforce/batches/batch5PracticeOperations.ts
- src/server/ai/workforce/WorkforceDispatcher.ts
- src/components/workspace/A49ArchiveEvidenceView.tsx
- src/components/workspace/CaseAiWorkforcePanel.tsx
- src/tests-db/waitForDatabaseDisconnect.ts
- src/tests-db/harness.ts
- src/tests/databaseDisconnectWait.test.ts
- src/tests/a49RecordedArchive.test.ts
- src/tests-db/a49ArchiveEvidence.db.test.ts
- src/tests/a49ArchiveEvidenceView.test.tsx

### Implementation / contracts
A49 uses existing case-file seal/contents, open points, workpaper status and staleness, current approved return version counts. Recompute seal and live contents in PostgreSQL, compare exact digest and count (including additions), hash canonical review metadata even when counts do not change, bind full scope and selected document statuses, and deny malformed/unavailable projections. Case and staff assignment checked before read and rechecked before persistence; review requires the current independent assigned reviewer, current stage, kill switch clear and fresh matching digest. Correction remains available; acknowledgement is solely recorded case-file comparison. Signed-artifact flags remain unverified claims. No archive lock, audit export, retention period, legal hold, backup, deletion or signature/submission action is performed. The existing dispatcher/store provides immutable advisory/job/decision/audit; no new table, RPC, or schema and no atomic lock around the entire external read/persist interval. API is the existing workforce route; targeted case panel adds explicit metadata boundary and suppresses unavailable acknowledgement. A39 untouched.

A10 teardown: after all tracked client and pool end operations complete, probe pg_stat_activity repeatedly for up to five seconds. A persistent nonzero count still throws the original cleanup error; no session termination, skipped test or suppressed error. Root cause of A48 run remains unproven until fresh hosted evidence; this addresses a possible asynchronous PostgreSQL backend-exit observation race.

### Evidence (separate environments)
- Hosted prior code `38c6126d6312a92fc24756524780332e75bec7c9`: development run [53267762857](https://github.com/OphireumTechnology/taxguard/actions/runs/53267762857) 8/9 jobs success, 1 failure. Build/test passed typecheck/build, 6,632 unit pass / 1 skipped, 951 disposable PostgreSQL assertions/all 116 files passing, including A10 11/11 and A48 1/1. AI workforce synthetic browser 1/1 passed. Production RPC coverage job reported 951 tests passed but 1 suite failed teardown at A10 afterAll: TEST_DATABASE_CONNECTIONS_STILL_OPEN:1, 115/116 suites. RPC verdict failed; do not call green.
- Cloud scratch synthetic store execution: Node 24 `--experimental-transform-types --test` with a thin vitest-to-node:test shim on a read-only materialized source dependency closure. Final 21/21 pass (A49 5, legacy A49 7, A48 6, disconnect wait 3); first run 20/21 due test expecting STALE instead of existing FAILED status, fixed to verify FAILED + STALE_EVIDENCE_CONFLICT. No production data/providers. No full local Vitest, TypeScript checker, React SSR or PostgreSQL binaries available; new disposable DB and UI SSR tests exist but not locally executed. Non-TSX syntax checks passed on 10 files before final adapter SQL refinement; diff whitespace produced no diagnostics on all 13 changes. Hosted exact-head CI pending, not isolated staging.
- Owner decisions unchanged: A39 definition, A10 live-review gate, D13 and migration/staging approval, CPA tax rules, unresolved security alerts, separate owner integration/deployment. Antigravity latest coordination did not acknowledge current Claude MD60 & workforce checkpoint; full sync still PARTIAL / NO-GO. Next run inspect actual new CI outcomes first, repair scoped failure if any, otherwise A50 renewal readiness.

## Hosted CI follow-up intent
Run 53287012197: hosted TypeScript, build, lint, security, migration integrity, synthetic workforce browser and new A49/disconnect focused unit tests passed. Automated suite failed solely on two traceability assertions (TRACEABILITY_EVIDENCE_DRIFT:src/tests-db/harness.ts; 6,640 passed, 2 failed, 1 skipped). Reserve generated `docs/taxguard-master-traceability.json` and `docs/taxguard-master-traceability.md` only. Regenerate using the exact current canonical script and GitHub-pinned complete input tree in cloud scratch; never hand merge or modify classifications. Publish repaired code on this review branch and a new natural CI ref. No manual workflow rerun. Release remains NO-GO.

DB follow-up: exact hosted RPC job 165022655397 passed A10 11/11 with no cleanup error, failed A49 fixture setup SQL 42P08 (parameter type), and functionPrivileges reported ungranted internal workpaper-stale function. Reopen only A49 adapter/dispatcher/contracts/projection/UI/test and DB fixture from original scope. Replace calls to private functions with existing authorized case-file-check and workpaper-list RPCs using the actual live actor; retain exact scoped metadata digest, no privilege grants or migration. Fix fixture parameter type; run focused tests and regenerate canonical traceability after repairs.
