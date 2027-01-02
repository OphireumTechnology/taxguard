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
