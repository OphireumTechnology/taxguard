# Engineering status — 2026-12-12

This is a dated snapshot, not a live badge.

| Baseline | Evidence | Result |
|---|---|---|
| main 8bce0f1 | [Run 47625611199](https://github.com/OphireumTechnology/taxguard/actions/runs/47625611199) | Failed: eight SERVICE_STUBBED flags |
| Draft PR #116 2b2d3ff | [Run 48929693274](https://github.com/OphireumTechnology/taxguard/actions/runs/48929693274) | Passed: 3,889 automated tests, 421 database tests, 48 branding checks |
| Production | [Issue #90](https://github.com/OphireumTechnology/taxguard/issues/90) | Acceptance not established |

Main guard flags: liveWorkflowAuthority, stageOneOnboardingService, stageTwoCollectionOperationsService, stageTwoDocumentIntelligenceService, stageTwoIntakeSecurityService, stageTwoOrchestratorService, stageTwoReconciliationService and src/supabase/auth.ts. These are guard findings, not independently reproduced runtime failures.

Candidate CI also passed typecheck, build, dependency startup, offline migration/readiness and secret scanning. Its database was disposable loopback PostgreSQL, not hosted production. Browser acceptance was explicitly NOT VERIFIED and releaseAuthorized was false. The logical recovery rehearsal passed; physical utility rehearsal was not run by that command.

[PR #116](https://github.com/OphireumTechnology/taxguard/pull/116) is a draft, unmerged, and changes 163 files. Review security, persistence, route contracts and overlapping PRs before integration. Staff email notices are disabled by default; delivery and inbound mail are not established.

Open recovery tracking: [#112](https://github.com/OphireumTechnology/taxguard/issues/112), [#65](https://github.com/OphireumTechnology/taxguard/issues/65). The successful candidate does not automatically close historical issues. GitHub Actions also warns about the Node 20 runtime used by checkout/setup-node v4.

**Release decision: not authorized.** Obtain owner review, exact-main CI, hosted staging acceptance, provider commissioning and rollback evidence.
