// Offline documentation inventory. Reads only explicit workspace documentation/source roots; no env or network.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const root = process.cwd();
const rows = [];
const add = (id, requirement, status, implementation, tests, remaining) => rows.push({ id, requirement, status, implementation, tests, remaining });
const valid = 'IMPLEMENTED AND VALIDATED';
const missing = 'MISSING OR INCOMPLETE';
const infra = 'REQUIRES EXTERNAL INFRASTRUCTURE';
const policy = 'REQUIRES HUMAN POLICY OR REGULATORY APPROVAL';
const synthetic = 'SAFE TO DEVELOP WITH SYNTHETIC DATA';
const insufficient = 'IMPLEMENTED BUT INSUFFICIENTLY TESTED';
const canonical = fs.readFileSync(path.join(root, 'docs/taxguard-ai-canonical-architecture.md'), 'utf8');
const identities = [...canonical.matchAll(/^\| (A\d\d) \| ([^|]+) \| ([^|]+) \| DRAFT \| ([^|]+) \|$/gm)];
if (identities.length !== 61) throw new Error('Canonical identity coverage changed; review traceability');
for (const [, id, name] of identities) {
  add(`AGENT-${id}`, `${id} ${name.trim()}`, ['A00', 'A10', 'A34'].includes(id) ? missing : policy,
    ['src/ai/registry.ts', 'src/ai/architectureMapping.ts', ...(
      id === 'A00' ? ['src/server/ai/orchestration/A00Orchestrator.ts'] : id === 'A10' ? ['src/server/ai/documents/DocumentDuplicateAdvisory.ts'] : id === 'A34' ? ['src/server/ai/review/HumanProposalReviewService.ts'] : [])],
    ['src/tests/aiArchitectureMapping.test.ts', 'src/tests/aiGovernanceControlPlane.test.ts', ...(
      id === 'A00' ? ['src/tests/aiA00Orchestration.test.ts'] : id === 'A10' ? ['src/tests/aiDocumentDuplicateAdvisory.test.ts'] : id === 'A34' ? ['src/tests/aiHumanProposalReview.test.ts'] : [])],
    ['A00', 'A10', 'A34'].includes(id) ? 'Only bounded compatibility is built; specialist completeness and commissioned production execution are absent. All deployments remain DRAFT.' : 'Inert identity/negative denial coverage only. Per-ID responsibility, stages, data/tool/evidence mapping require authoritative policy; no specialist handler or grants.');
}
const numbers = ['One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen'];
const names = ['Onboard','Collect','Validate','Record','Reconcile','Review','Report','Plan','Prepare Taxes','Approve','Sign','File','Government Feedback','Resolve','Monitor','Archive','Renew','Repeat'];
const dependencies = [
  'Durable commissioning and approved consent sufficiency; dossier/provenance projections do not establish identity verification.',
  'Verified private intake/vault and clean malware transport; quarantine must remain closed.',
  'Authorized vault retrieval, verified OCR transport, independent fact review; duplicates are metadata advisory only.',
  'Reviewed-fact adapter, lineage, authorized record operation; AI-16 writes remain denied.',
  'Durable ledger/reconciliation adapter and independent human reconciliation controls.',
  'Durable professional decisions, source/calculation/form lineage and separate human review.',
  'Verified period/journal/return reporting and history adapter.',
  'Reviewed facts, applicable authoritative rules and commissioned advisory policy.',
  'Reviewed fact/rule binding and individually authorized preparation specialists.',
  'Exact material action/target/evidence/idempotency and independent PREPARER -> REVIEWER -> CPA/EA attestation policy.',
  'Canonical manual receipt and independent attestation proposal built locally; verified provider transport, cryptographic proof and taxpayer authorization remain absent. No wet-sign substitute inferred.',
  'Canonical preparation-only metadata proposal built locally; authorized filing/transmitter credentials, provider verification, explicit human transmission authority and government receipts remain absent.',
  'Verified receipt transport and durable tenant/case/year association.',
  'Authoritative notice evidence, independent professional response and provider actions.',
  'Verified status/deadline/SLA providers and recorded monitoring history.',
  'Archive verification, approved retention/legal hold and storage commissioning.',
  'Scoped engagement/consent renewal and authorized human operation.',
  'Annual rollover contract; no prior-year facts or expired consent promoted to current authority.',
];
for (let i = 0; i < 18; i++) {
  const source = `src/server/taxguard/stage${numbers[i]}ServerGate.ts`;
  const tests = i < 3 ? ['src/tests/serverStageGateOrchestrator.test.ts', 'src/tests/caseAuthorityHttp.test.ts'] : i < 9 ? ['src/tests/productionStages04Through09.test.ts'] : ['src/tests/completeTaxGuardLifecycleStages10Through18.test.ts'];
  add(`STAGE-${String(i + 1).padStart(2, '0')}-GATE`, `LEGACY_18_V1 ${i+1} ${names[i]} deterministic gate`, valid, [source, 'src/server/taxguard/authority.repository.ts'], [...tests, 'src/tests/stageGateUnknownEvidence.test.ts'], 'Local gate tests do not prove external operations or deployed controls. Unknown count/review-policy regression hardening passed; Stage 01 absent-flag compatibility is not a new attestation policy.');
  add(`STAGE-${String(i + 1).padStart(2, '0')}-PRODUCT`, `${names[i]} complete product experience/integration`, i === 9 ? policy : [10,11,12,15].includes(i) ? infra : missing, [source, 'src/components/workflow/LiveClientWorkflowRouter.tsx', ...([10,11].includes(i) ? ['docs/proposed-migrations/20261223120000_taxguard_canonical_external_evidence.sql', 'src/components/workspace/ExternalReturnEvidencePanel.tsx', 'src/server/routes/taxEngine.routes.ts'] : [])], ['src/tests/clientStageActionTruthfulness.test.tsx', ...tests, ...([10,11].includes(i) ? ['src/tests-db/taxReturnSignaturePackage.db.test.ts'] : [])], dependencies[i]);
}
const roleRows = [
  ['CLIENT', 'src/components/portal/AuthenticatedClientDashboard.tsx', 'src/tests/clientDashboardMasterplan.test.tsx', 'Scoped provider-backed state advice, account-wide/year contracts, signatures and complete stage surfaces remain incomplete.'],
  ['ACCOUNTANT', 'src/components/workspace/AccountantWorkspace.tsx', 'src/tests/accountantDashboardMasterplan.test.tsx', 'Durable source lineage/preview/version comparison and filing-readiness telemetry; commissioned AI preparation.'],
  ['REVIEWER', 'src/components/workspace/ReviewerWorkspace.tsx', 'src/tests/reviewerDashboardAuthority.test.ts', 'Durable discovery and artifact hydration/cutover; professional decisions/attestations.'],
  ['BOOKKEEPER', 'src/components/workspace/BookkeeperDashboard.tsx', 'src/tests/bookkeeperDashboardAuthority.test.ts', 'Durable accounting/category/reconciliation/period close/reporting provider and human controls.'],
  ['PRACTICE-MANAGER', 'src/components/workspace/PracticeManagerDashboard.tsx', 'src/tests/practiceManagerAuthority.test.ts', 'Capacity/SLA/event contracts and durable history. Scoped case-team reassignment exists only as review-only proposal 20261018105000 (caseRestaff.db, POST /api/cases/:caseId/team, Case team form); not live until approved and applied.'],
  ['CLIENT-SERVICE', 'src/components/workspace/ClientServiceDashboard.tsx', 'src/tests/clientServiceAuthority.test.ts', 'Scoped booking/send/read-receipt/escalation contracts and audited durable actions.'],
  ['ADMIN', 'src/components/admin/PracticeAdminWorkspace.tsx', 'src/tests/adminOperationalTruthfulness.test.tsx', 'Durable staff/billing/retention views and approved administrative grants. Block 92: the job queue and practice search tabs read the durable stores (development only; proposals unapplied).'],
];
for (const [id, file, test, remaining] of roleRows) {
  add(`ROLE-${id}-READ`, `${id} bounded shell/read states/session isolation`, valid, [file], [test], 'Bounded recorded read functionality only; production commissioning and browser acceptance separate.');
  add(`ROLE-${id}-FULL`, `${id} complete role workflow`, missing, [file], [test], remaining);
}
for (const id of ['BILLING-FINANCE', 'SECURITY-COMPLIANCE', 'EXECUTIVE-OWNER']) add(`ROLE-${id}`, `${id} illustrative role dashboard`, policy,
  ['src/config/canonicalRouting.ts', 'src/components/layout/dashboardAccess.ts'], ['src/tests/dashboardShellAccess.test.ts'],
  'No canonical server role/capability/data visibility contract is established. Prepare designs only; do not invent role grants or financial privileges.');
const controls = [
  ['STAGING-SCENARIOS','All-role and eighteen-stage browser acceptance inventory','qa/staging-acceptance-plan.mjs','src/tests/stagingAcceptanceCoverage.test.ts',valid,'29 planned scenarios verified against canonical identities; actual browser execution remains NOT VERIFIED.'],
  ['TRACEABILITY-HASHES','Read-only requirement source/test hash verification','scripts/verify-local-traceability.mjs','src/tests/traceabilityEvidenceIntegrity.test.ts',valid,'Detects missing coverage, protected paths, stale code/test/doc hashes and invented browser PASS; not independent release signoff.'],
  ['E2E-DURABLE-STAFF-SECURITY','Browser/real-server E2E of durable staff identity: provider MFA sign-in, durable sessions, recent sign-in, full MFA recovery via the real adapter','src/tests-e2e/08-durable-staff-security.e2e.test.ts','src/tests-e2e/08-durable-staff-security.e2e.test.ts',insufficient,'Provider is a loopback emulation; browser account-security panels gated without browser provider configuration.'],
  ['STAFF-ACCESS-HARDENING','Staff invitation, activation and membership hardening with safe search_path, actor gating, issuer-bound invitations and serialized administrator changes','docs/proposed-migrations/20261012350000_taxguard_staff_access_hardening.sql','src/tests/staffAccessHardening.test.ts',insufficient,'Proposal 035 unapplied; administrator-invitation policy (HC7) open.'],
  ['MFA-RECOVERY-COMPLETION','Staff MFA recovery completion with fenced reset jobs, verified provider reset, provider-verified re-enrolment and independent reactivation; recent-sign-in enforcement','docs/proposed-migrations/20261012340000_taxguard_mfa_recovery_completion.sql','src/tests/mfaRecoveryCompletion.test.ts',insufficient,'Proposal 034 unapplied; provider adapter disabled by default and unverified against a real provider.'],
  ['MFA-RECOVERY-UI','Administrator recovery panel (request, independent approval, reset status, retry, cancel, reactivation, audit history) and staff re-enrolment on the staff portal; provider-mode browser E2E','docs/proposed-migrations/20261012370000_taxguard_mfa_recovery_history.sql','src/tests/mfaRecoveryHistory.test.ts',insufficient,'Proposal 037 unapplied; browser flows verified only against the loopback provider emulation, not a real non-production provider project.'],
  ['TAX-RULE-VERIFICATION-CASES','Source-cited verification cases gating rule-set submission and approval with immutable pinned engine runs','docs/proposed-migrations/20261012360000_taxguard_tax_rule_verification_cases.sql','src/tests/taxRuleVerificationCases.test.ts',insufficient,'Proposal 036 unapplied; no real rule content or cases; stages 9-18 blocked.'],
  ['MIGRATION-READINESS-AUDIT','Canonical migration execution manifest: per-file catalog diff, idempotency, hazards and client-role exposure with Supabase default privileges','scripts/migrations/migration-audit.mjs','src/tests/migrationReadinessAudit.test.ts',insufficient,'Offline PGlite audit only; no hosted database inspected; every proposal still needs human approval.'],
  ['BILLING-CLIENT-PROJECTION-DB','Database-enforced client billing projection (allow-list; staff unchanged; fails closed)','docs/proposed-migrations/20261014470000_taxguard_billing_client_projection.sql','src/tests/billingClientProjection.test.ts',insufficient,'Proposal 047 unapplied; local verification only.'],
  ['DURABLE-SECURITY-EVENTS','Durable, redacted, bounded security-event recording with administrator-only reads','docs/proposed-migrations/20261014480000_taxguard_security_events.sql','src/tests/securityEvents.test.ts',insufficient,'Proposal 048 unapplied; memory only until a durable store and fingerprint secret are configured.'],
  ['DATA-API-LOCKDOWN','Data API lock-down: tenant-claim policies removed, client-role grants revoked, default privileges tightened','docs/proposed-migrations/20261014490000_taxguard_data_api_lockdown.sql','src/tests/migrationReadinessAudit.test.ts',insufficient,'Proposal 049 unapplied; owner approval of the Data API security model required.'],
  ['DOCUMENT-SCAN-REQUESTS','Asynchronous malware-scan requests with HMAC-authenticated, single-use, expiring verdicts; quarantine on outage','src/server/taxguard/documents/malwareScanning.ts','src/tests/malwareScanning.test.ts',insufficient,'Proposal 050 unapplied; local fake scanner only; no provider connected.'],
  ['LEGACY-ROUTE-RETIREMENT','Superseded in-memory routes retired with 410 and their replacement; retained routes documented','src/server/routes/retiredLegacyRoutes.ts','src/tests/legacyRouteRetirement.test.ts',insufficient,'Development server only; retained routes listed in phase10-reviews.md.'],
  ['STAGING-ENVIRONMENT-VALIDATOR','Offline 15-area staging validator refusing the protected project and staging/production overlap; codes only','src/server/config/stagingEnvironmentValidator.ts','src/tests/stagingEnvironmentValidator.test.ts',insufficient,'Offline only; no staging project exists; not a release authorization.'],
  ['MFA-VALIDATION-READINESS','Real-provider MFA validation guard with project-ref confirmation, production overlap refusal and readiness mode','src/server/providerValidationTarget.ts','src/tests/providerValidationTarget.test.ts',insufficient,'BLOCKED: no separate non-production project.'],
  ['BACKUP-RESTORE-REHEARSAL','Logical backup, verified restore and migration rollback rehearsal on disposable local PostgreSQL','scripts/backup/logical-backup.mjs','src/tests-db/backupRestore.db.test.ts',insufficient,'Loopback and disposable targets only; no hosted backup or restore performed.'],
  ['HEALTH-OBSERVABILITY','Separate liveness, readiness and administrator diagnostics without sensitive disclosure','src/server/observability/health.ts','src/tests/healthEndpoints.test.ts',insufficient,'No log shipping or alert routing configured.'],
  ['AI-COMMISSIONING-MATRIX','AI commissioning readiness matrix for the 61 canonical agents','src/ai/commissioningMatrix.ts','src/tests/aiCommissioningMatrix.test.ts',insufficient,'No provider configured; nothing approved, staging-validated or commissioned; AI-16 blocked.'],
  ['FRONTEND-TRUTHFUL-STAGES','Client stage views driven by canonical stage capabilities mirroring server policy 026; stages 09-18 blocked with reasons','src/taxguard/stageCapabilities.ts','src/tests/stageCapabilities.test.ts',insufficient,'Local verification only; no tax preparation, signature or filing exists.'],
  ['FRONTEND-DURABLE-CLIENT-PORTAL','Client portal uses durable Stage 02 collection, vault and notifications; server workflow authority not overridden; view restored after refresh','src/components/portal/AuthenticatedClientDashboard.tsx','src/tests/phase12bFrontend.test.tsx',insufficient,'Local and loopback browser verification only.'],
  ['FRONTEND-REACHABILITY-GUARD','Reachable frontend contains no retired APIs, fabricated status claims, simulated latency, native dialogs or mojibake','scripts/frontend/reachability-audit.mjs',['src/tests/frontendReachabilityGuard.test.ts','src/tests/frontendProductionRouteContract.test.ts'],insufficient,'Static analysis of reachable source; legacy retained consumers documented. Block 101: every reachable /api call is matched to the production router that serves it (always or after cutover); the 53 call sites production never serves are reviewed in docs/development/frontend-production-route-contract.json and a new one fails the build. Request methods are not compared.'],
  ['FRONTEND-STAFF-WORKSPACES','Accountant and reviewer reach durable case workflow and document review; book-to-tax reachable in the ledger workspace','src/components/workspace/AccountantDashboard.tsx','src/tests-e2e/14-phase12b-frontend.e2e.test.ts',insufficient,'Loopback browser verification only.'],
  ['FRONTEND-AI-COMMISSIONING-VIEW','AI control center commissioning readiness tab: build evidence, nothing operational, AI-16 blocked, no enable controls','src/components/admin/AiCommissioningView.tsx','src/tests/phase12bFrontend.test.tsx',insufficient,'Build evidence, not live agent state (contract C7).'],
  ['FRONTEND-HONEST-PUBLIC-FORMS','Pricing takes no payment and collects no card data; contact form hands off to the visitor e-mail application without claiming delivery','src/components/public/PlanRequestDialog.tsx','src/tests/phase12bFrontend.test.tsx',insufficient,'No payment or mail transport commissioned.'],
  ['PHASE12C-SESSION-ISOLATION','Client panels discard cached state across token and authority changes; stale expiration cannot revoke a replacement session','src/hooks/useClientPanelSession.ts','src/tests/phase12cFrontend.test.ts',insufficient,'Local frontend/unit and synthetic browser evidence only; real provider and deployed independent acceptance remain unverified.'],
  ['PHASE12C-NOTIFICATIONS','Durable portal notices with unread filtering, confirmed receipts, failure feedback and document-request navigation','src/components/portal/dashboard/ClientNotificationsPanel.tsx','src/tests-e2e/15-phase12c-recovery.e2e.test.ts',insufficient,'Loopback browser verification only; no outbound delivery or notification preference contract.'],
  ['PHASE12C-NAVIGATION','Allowlisted workspace hashes with browser history, refresh restoration and preserved skip-link focus','src/hooks/useHashView.ts','src/tests-e2e/15-phase12c-recovery.e2e.test.ts',insufficient,'Administrator, manager, bookkeeper and client views exercised locally; case selection remains server-authorized and is not persisted by this hook.'],
  ['PHASE12C-REPLACEMENT','Latest actionable document replacement keeps original scope and creates a quarantined version under server authority','src/components/documents/ClientDocumentVaultPanel.tsx','src/tests-e2e/15-phase12c-recovery.e2e.test.ts',insufficient,'Synthetic local storage/scanner only; actual storage and detection commissioning remain absent.'],
  ['PHASE12C-ACCESSIBILITY','Automated named controls, notification text contrast, responsive layout, skip navigation and mobile focus checks','src/tests-e2e/15-phase12c-recovery.e2e.test.ts','src/tests-e2e/15-phase12c-recovery.e2e.test.ts',insufficient,'Bounded automated checks only; no manual assistive-technology audit or whole-product WCAG conformance claim.'],
  ['PHASE12C-C9-CONFIDENTIALITY','Client-safe document list/detail projection must omit internal review notes and staff actor metadata','docs/development/phase12c-recovery-handoff.md','src/tests/clientDocumentConfidentialityHttp.test.ts',insufficient,'Implemented in code (PR #18: server/database client projection, proposal 20261015030851); the client panel shows only the authorized clientReason, never internal review notes or reviewer identity. Proposal unapplied externally; not staging-commissioned.'],
  ['CONTRACT-C3-CLIENT-CASE-STAGES','Client reads for tax stages 04-08 from the durable case: status, requirements, booleans-only checks, evidence counts, team presence','docs/proposed-migrations/20261016000000_taxguard_portal_case_stages.sql','src/tests/portalCaseStages.test.ts',insufficient,'Proposal unapplied; local verification only; stages 09-18 stay blocked.'],
  ['CONTRACT-C1-CONSULTATION-HISTORY','Client consultation history: own converted requests with current appointment status, keyset paged','docs/proposed-migrations/20261016010000_taxguard_portal_consultations.sql','src/tests/portalConsultations.test.ts',insufficient,'Proposal unapplied; local verification only.'],
  ['CONTRACT-C4-STAFF-ONBOARDING','Durable staff onboarding status for the verified identity: membership, MFA assurance, recovery and assignments; replaces the in-memory dossier','docs/proposed-migrations/20261016020000_taxguard_staff_onboarding_status.sql','src/tests/staffOnboardingStatus.test.ts',insufficient,'Proposal unapplied; professional dossier (credentials, PTIN/EFIN) awaits an owner data and retention decision.'],
  ['CONTRACT-C5-CONSULTATION-ROOMS','Durable consultation rooms derived from appointments: participant scope, access window, link only while open, append-only join/leave events, no video provider','docs/proposed-migrations/20261016030000_taxguard_appointment_rooms.sql','src/tests/appointmentRooms.test.ts',insufficient,'Proposal unapplied; no video provider commissioned; recording requires provider, consent and retention decisions.'],
  ['CONTRACT-C6-NOTIFICATION-PREFERENCES','Durable per-user in-app notification preferences: reminders optional, required notices locked on, e-mail and SMS not commissioned and not storable','docs/proposed-migrations/20261016040000_taxguard_notification_preferences.sql','src/tests/notificationPreferences.test.ts',insufficient,'Proposal unapplied; e-mail/SMS need a transport, channel-consent wording and retention policy (owner decision).'],
  ['CONTRACT-C7-LIVE-COMMISSIONING','Read-only per-agent commissioning facts from live governance tables (registry, model, prompt, grants, approval policies, stops, runs); never commissioned; AI-16 material actions blocked','src/server/ai/governance/ControlCenterReadService.ts','src/tests/aiCommissioningRecords.test.ts',insufficient,'No commissioning-record schema or approval workflow exists (owner decision); local verification only.'],
  ['CONTRACT-C8-CONTACT-INTAKE','Server-backed contact intake prepared but disabled: refused until an approved intake policy (retention, consent version, abuse limits) is recorded; no delivery claims','docs/proposed-migrations/20261016050000_taxguard_contact_intake.sql','src/tests/contactIntake.test.ts',insufficient,'Disabled by default; consent wording, retention and rate policy are owner decisions; the contact page keeps the e-mail hand-off.'],
  ['CONTRACT-C2-CLIENT-MFA-STATUS','Client MFA status read from the identity provider for its own session (assurance level, factor counts); no parallel credential store; enrolment blocked','src/supabase/clientMfa.ts','src/tests/clientMfaStatus.test.tsx',insufficient,'Partial: enrolment needs client sign-in AAL2 verification and an approved client MFA policy; provider actions need a non-production project.'],
  ['PHASE13A-BROWSER-JOURNEYS','Browser journeys for C1, C3, C5, C6, C7 screens, blocked C2 enrolment, disabled C8 intake and no unapproved tax output (C4 on the provider profile)','src/components/portal/AuthenticatedClientDashboard.tsx','src/tests-e2e/15-phase13a-contracts.e2e.test.ts',insufficient,'Loopback browser verification only; C7 live data fails closed outside a configured governance database.'],
  ['CONSULTATION-REQUESTS','Public consultation requests: validated, consented, rate-limited, idempotent submissions; manager review and conversion through the appointment service','docs/proposed-migrations/20261014430000_taxguard_consultation_requests.sql','src/tests/consultationRequests.test.ts',insufficient,'Proposal 043 unapplied; local verification only. Block 101: the public router now has a production cutover entry (public-consultations, off until its proposals are approved) and keeps its 8 KB limit behind the production parser; retention period undecided; no e-mail.'],
  ['CLIENT-PORTAL-READS','Client-portal engagement reads and narrower client legal view (counsel shown only after the referral is recorded)','docs/proposed-migrations/20261014440000_taxguard_client_portal_reads.sql','src/tests/clientPortalReadsAndReassignment.test.ts',insufficient,'Proposal 044 unapplied; local verification only.'],
  ['REASSIGNMENT-REQUESTS','Durable client reassignment requests with leadership review; approval does not reassign','docs/proposed-migrations/20261014450000_taxguard_reassignment_requests.sql','src/tests/clientPortalReadsAndReassignment.test.ts',insufficient,'Proposal 045 unapplied; request limits and reviewer independence undecided.'],
  ['AUDIT-SECURITY-VIEW','Security-event view of the audit center by category (sessions, staff access, sign-in, AI governance)','docs/proposed-migrations/20261014460000_taxguard_audit_security_view.sql','src/tests/auditCenter.test.ts',insufficient,'Proposal 046 unapplied; legacy in-memory security events are not authoritative and not shown.'],
  ['CLIENT-BILLING-PROJECTION','Database-enforced client billing projections with HTTP allow-list defense in depth','docs/proposed-migrations/20261012280000_taxguard_billing.sql','src/tests/billingHttp.test.ts',insufficient,'Direct RPC confidentiality and scoped denials tested locally; proposal unapplied and external acceptance unverified.'],
  ['PHASE10-MANIFEST','Canonical migration execution chain, dependency review and file integrity','scripts/staging/migration-manifest.mjs','src/tests/stagingMigrationManifest.test.ts',insufficient,'Disposable PostgreSQL harness verifies manifest before composition; invalid historical timestamps need reviewed CLI conversion; no external application.'],
  ['PHASE10-SECURITY-INGEST','Bounded service-only durable security-event ingestion with sanitized metadata and immutable records','src/server/securityEventRecorder.ts','src/tests/securityEventRecorder.test.ts',insufficient,'Persisted events survive producer restart; pending queue is volatile; retention, custody and monitored outbox remain commissioning dependencies.'],
  ['PHASE10-SCANNER','Authenticated byte-bound scanner adapter with nonce replay rejection, timeout and quarantine','src/server/taxguard/documents/authenticatedScanner.ts','src/tests/authenticatedScanner.test.ts',insufficient,'Fake transport only; no real scanner configured or document transmission enabled.'],
  ['PHASE10-LEGACY','Retirement boundary for locally proven replaced legacy contracts','src/server/legacyRouteBoundary.ts','src/tests/legacyRouteBoundary.test.ts',insufficient,'HTTP 410 in durable/retired mode; legitimate unfinished workflows retained; no production routing change.'],
  ['PHASE10-AI-READINESS','A00-A60 commissioning and tax-stage safety readiness matrix','scripts/staging/ai-readiness.ts','src/tests/phase10AiReadiness.test.ts',insufficient,'All 61 agents DRAFT, zero budgets/models, no commissioned providers, AI-16 and tax stages 9-18 blocked.'],
  ['APPOINTMENTS','Durable appointments: client requests, staff booking, database-locked conflict prevention, versions, idempotent changes, state machine, immutable history','docs/proposed-migrations/20261014400000_taxguard_appointments.sql','src/tests/appointments.test.ts',insufficient,'Proposal 040 unapplied; verified on PGlite, local PostgreSQL concurrency tests and the loopback E2E server only; no external calendar sync; public booking remains legacy.'],
  ['AUDIT-CENTER','Read-only administrator audit center with allow-list redaction, bounded ranges and keyset pagination','docs/proposed-migrations/20261014410000_taxguard_audit_center.sql','src/tests/auditCenter.test.ts',insufficient,'Proposal 041 unapplied; audit-log append-only trigger is the separate docs/sql proposal; local verification only.'],
  ['LEGAL-COORDINATION','Durable tracking of coordination with independent counsel: disclaimer at intake, staff-only defined status order, evidence references','docs/proposed-migrations/20261014420000_taxguard_legal_coordination.sql','src/tests/legalMatters.test.ts',insufficient,'Proposal 042 unapplied; no signatures, filings or transmissions; referral approval rule and retention not defined by the product.'],
  ['CLIENT-MESSAGING','Durable client / staff conversations: client-scoped threads, internal notes never visible to clients, immutable idempotent messages, audited posts','docs/proposed-migrations/20261013390000_taxguard_client_messaging.sql','src/tests/clientMessaging.test.ts',insufficient,'Proposal 039 unapplied; verified on PGlite, local PostgreSQL and the loopback E2E server only; no e-mail or SMS delivery; attachments through the vault only.'],
  ['TAX-RULE-COVERAGE','Verification-case coverage: every declared output and every filing-status variant (and the default path) must be exercised before submission or approval','docs/proposed-migrations/20261012380000_taxguard_tax_rule_coverage.sql','src/tests/taxRuleCoverage.test.ts',insufficient,'Proposal 038 unapplied; structural coverage only, it does not validate rule content; no real rule content or cases; stages 9-18 blocked.'],
  ['TAX-ENGINE-FOUNDATION','Tax engine foundation: verified sources, versioned independently approved rule sets, deterministic exact-decimal evaluation with pinned provenance and reviewer-only run review (no tax rules shipped)','docs/proposed-migrations/20261012330000_taxguard_tax_engine_foundation.sql','src/tests/taxEngineHttp.test.ts',insufficient,'Proposal 033 unapplied; no real rule content; stage 9-18 remain blocked by policy.'],
  ['ROLE-DASHBOARDS-DURABLE','Durable role dashboards with recorded figures and definitions only (work queues, manager summary, bookkeeper panels, client status)','docs/proposed-migrations/20261012320000_taxguard_role_dashboards.sql','src/tests/roleDashboardsHttp.test.ts',insufficient,'Proposal 032 unapplied; legacy KPIs remain beside the durable panels; no capacity/SLA policy exists.'],
  ['DOCUMENT-REQUESTS','Engagement-year document requests and firm checklists with review-driven fulfilment, in-app client notices and stage 2/3 gates','docs/proposed-migrations/20261012310000_taxguard_document_requests.sql','src/tests/documentRequestsHttp.test.ts',insufficient,'Proposal 031 unapplied; no e-mail/SMS delivery provider; outbox only.'],
  ['E2E-BROWSER','Opt-in browser end-to-end suite on the real server with local PostgreSQL and synthetic users (Edge)','scripts/e2e/e2e-server.ts','src/tests-e2e/02-practice-documents-billing.e2e.test.ts',insufficient,'Local identity path only; Supabase sign-in, provider MFA and real scanner/storage not exercised; Edge only.'],
  ['DB-CONCURRENCY','Real PostgreSQL multi-connection composition, concurrency, idempotency and rollback tests','src/tests-db/harness.ts','src/tests-db/concurrency.db.test.ts',insufficient,'Opt-in local server; proposals remain unapplied to any hosted database.'],
  ['BOOKKEEPER-LEDGER','Bookkeeper durable ledger workspace with forced independent review and explicit capability list','src/server/bookkeeperAccess.ts','src/tests/bookkeeperDurableHttp.test.ts',insufficient,'Proposals 024/030 unapplied; legacy bookkeeper modules still read the in-memory projection. Local synthetic browser journeys (suite 03, durable ledger): the bookkeeper prepares and reconciles in the UI; the senior reviewer approves, returns for correction and is refused self-approval in the reviewer Ledger review UI, with the audit history shown there. Independent browser acceptance NOT VERIFIED. Ordinary non-bookkeeper entries post without review under proposal 024 (owner policy question).'],
  ['BOOK-TO-TAX','Durable book-to-tax mappings, reviewed adjustments and reconciled workpapers (no tax computation)','docs/proposed-migrations/20261012290000_taxguard_book_to_tax.sql','src/tests/bookToTaxHttp.test.ts',insufficient,'Proposal 029 unapplied; firm categories required (H07). Local synthetic browser journey (suite 03): the senior reviewer approves the mapping and workpaper in the reviewer UI, the preparer is refused (B2T_REVIEWER_REQUIRED), and a stale-family response is discarded. Preparer mapping and adjustment steps are API setup in that journey. Independent browser acceptance NOT VERIFIED.'],
  ['BILLING','Durable billing with independent approval, gapless numbering, idempotent payments, refunds, approved credits and AR aging','docs/proposed-migrations/20261012280000_taxguard_billing.sql','src/tests/billingHttp.test.ts',insufficient,'Proposal 028 unapplied; sandbox payment provider only (E04); no sales tax rules. Local synthetic browser journeys: suite 02 (an accountant drafts and submits, a different manager approves and the invoice is numbered; the client pays with the sandbox test card exactly once; a manager records an outside refund exactly once and the client never sees its reason). Independent browser acceptance NOT VERIFIED.'],
  ['DOCUMENT-VAULT','Durable private document vault with scan boundary, versioning, independent review, audited downloads and verified OCR proposals','docs/proposed-migrations/20261012270000_taxguard_document_vault.sql','src/tests/documentVaultHttp.test.ts',insufficient,'Proposal 027 unapplied; scanner and OCR not commissioned (E02); retention execution absent. Local synthetic browser journeys: suite 02 (portal upload stays quarantined until a fake-scanner verdict; independent staff acceptance and client download; a public replacement reason while staff notes stay hidden; OCR proposals accepted, corrected or rejected in Document Review and never shown to the client). Independent browser acceptance NOT VERIFIED.'],
  ['DOCUMENT-C9-CONFIDENTIALITY','Server and database client projections redact internal review metadata while retaining explicitly authorized rejection/replacement reasons','docs/development/c9-client-document-confidentiality.md','src/tests-db/clientDocumentConfidentiality.db.test.ts',insufficient,'Additive proposal remains unapplied externally; direct HTTP, SQL and browser synthetic regressions do not authorize hosted rollout.'],
  ['CASE-WORKFLOW','Durable case creation and sequential canonical 18-stage transitions with database-computed or reviewer-attested evidence','docs/proposed-migrations/20261012260000_taxguard_case_workflow.sql','src/tests/caseWorkflowHttp.test.ts',insufficient,'Proposal 026 unapplied; stages 09-18 blocked; attestable-stage policy requires owner decision; reconcile with intake proposal 007.'],
  ['PRACTICE-CLIENTS','Client directory and engagement lifecycle with team, tasks, notes and deadlines','docs/proposed-migrations/20261012250000_taxguard_practice_management.sql','src/tests/practiceManagementHttp.test.ts',insufficient,'Proposal 025 unapplied; development-only API; staff client creation and representatives blocked. Local synthetic browser journeys: suite 02 (the manager creates, activates and staffs an engagement in the UI) and the provider suite (tax years and deadlines). Independent browser acceptance NOT VERIFIED.'],
  ['LEDGER-DURABLE','Durable tenant/client-isolated ledger with database-enforced balance, immutability, period locks and idempotency','docs/proposed-migrations/20261012240000_taxguard_durable_ledger.sql',['src/tests/durableLedgerSql.test.ts','src/tests-db/concurrency.db.test.ts','src/tests-db/ledgerWriteRetries.db.test.ts'],insufficient,'Proposal 024 unapplied; commissioning and migration approval required. Multi-connection behaviour is verified on local PostgreSQL (Block 100 register correction): simultaneous postings get gap-free numbers, a replayed idempotency key creates one entry, one of two simultaneous reviewers decides, no posting lands after a concurrent hard close, and concurrent identical retries return one entry. No hosted database exercised.'],
  ['LEDGER-WORKFLOWS','Bookkeeping review, correction, reversal, period, reconciliation and reporting workflows on the durable store','src/server/routes/ledgerDispatch.routes.ts','src/tests/durableLedgerHttp.test.ts',insufficient,'Synthetic HTTP cycle against PGlite; document matching and accounting sync have no durable implementation (Block 81 inventory: DURABLE_FEATURE_NOT_AVAILABLE with the durable ledger). Local synthetic browser journeys: suite 03 (a balanced entry waits for an independent reviewer; reviewer approval, return and correction with self-approval refused; bank categorization and reconciliation to zero variance; book-to-tax approval) and suite 06 (the bookkeeper panels read the durable ledger). Independent browser acceptance NOT VERIFIED.'],
  ['LEDGER-INTEGRITY','Scoped ledger mutations, cent-exact balancing, reversing entries and period close controls','src/server/taxguard/bookkeeping/bookkeeping.engine.ts','src/tests/ledgerIntegrityAndPeriodClose.test.ts',insufficient,'In-memory engine (not durable); the durable database ledger is the separate LEDGER-DURABLE row (proposal 024, unapplied) and its browser journeys are under LEDGER-WORKFLOWS; legacy accountant journal routes remain a separate ledger; browser execution of this in-memory engine NOT VERIFIED.'],
  ['PROPOSAL-COMPOSITION','All proposals composed on the core schema with database security invariants and cross-module isolation','src/tests/proposalCompositionSecurity.test.ts','src/tests/proposalCompositionSecurity.test.ts',valid,'Proposals unapplied; local only. Composition on a real local PostgreSQL server (src/tests-db/composition.db.test.ts: dependency order, idempotent re-apply, RLS, pinned search_path, no anon/authenticated execution) and multi-connection concurrency on that composition (src/tests-db/concurrency.db.test.ts, catalogConcurrency.db.test.ts) are verified (Block 100 register correction). No hosted database exercised.'],
  ['STAFF-ACCOUNT-SECURITY','Staff-wide account security page with own sessions and security history','src/components/auth/StaffAccountSecurityPage.tsx','src/tests/staffAccountSecurityPage.test.tsx',insufficient,'Development-only API. Linked from the workspace header of every staff role (not client roles); Block 100 browser journey in suite 01 follows that link for the manager, accountant, reviewer, bookkeeper and administrator. Local synthetic browser journeys: suite 01 (the page renders and durable session management stays closed for local sessions) and suite 08 (durable sessions are listed and revoked through the real server; the browser page renders, but its tools report that they are not enabled without browser provider configuration). Independent browser acceptance NOT VERIFIED.'],
  ['STAFF-SESSIONS','Durable own-session list/revocation and administrator step-up session revocation','src/server/staffSessionManagement.ts',['src/tests/staffSessionManagementHttp.test.ts','src/tests-db/concurrency.db.test.ts'],insufficient,'Proposal 023 unapplied; development-only router; no device metadata. Racing own and administrator revocations on local PostgreSQL connections converge to every session revoked, and exhausted lock retries fail closed (Block 100 register correction); the staff-wide security page is the STAFF-ACCOUNT-SECURITY row. No hosted database exercised.'],
  ['STAFF-CEILING','No illustrative role fallback to Accountant','src/config/canonicalRouting.ts','src/tests/staffRoutingAuthorityCeiling.test.ts',valid,'Billing/Compliance and unmapped roles denied; established canonical role mappings retained.'],
  ['LEGACY-PROFESSIONAL','Fail-closed legacy professional/maker-checker helpers','src/server/auth.ts','src/tests/legacyProfessionalAuthorityBoundary.test.ts',valid,'No practitioner authority from role or claimed credentials; legacy maker-checker is production-disabled and requires server context in synthetic tests.'],
  ['STAGING-CONFIG','Offline staging configuration validation','src/server/config/stagingConfiguration.ts','src/tests/stagingConfiguration.test.ts',valid,'No environment loading, provider connection or release grant; operator provisioning and independent acceptance remain required.'],
  ['ACCEPTANCE-RUNNER','Fixed synthetic acceptance command and evidence runner','scripts/run-synthetic-acceptance.mjs','src/tests/syntheticAcceptancePlan.test.ts',valid,'Command plan and injected outcome tests only. Fixture build remains sandbox-blocked, all real-browser workflows NOT VERIFIED.'],
  ['ENV-CONFIG','Immutable browser environment presentation configuration','src/config/environmentConfig.ts','src/tests/environmentConfigurationIntegrity.test.ts',valid,'No server authority or compliance certification; live filing remains denied.'],
  ['SCHEMA-PROBES','Bounded readiness probes and test override isolation','src/server/taxguard/providerReadiness.service.ts','src/tests/readinessProbeBoundaries.test.ts',valid,'Five-second probe deadline, cancellation and metadata-only queries; no deployed schema/health certification.'],
  ['SHELL-SESSION','Remount shell navigation/dialog state across authority changes','src/components/layout/DashboardApplicationShell.tsx','src/tests/dashboardShellAuthorityRemount.test.tsx',valid,'Key regressions and existing SSR coverage; actual browser focus/session behavior remains NOT VERIFIED.'],
  ['MIGRATION-PREP','Disposable ordered schema and proposal rollback verification','supabase/migrations/20260928000000_taxguard_core_schema.sql','src/tests/migrationPreparationIntegrity.test.ts',valid,'Full sequence tested in PGlite; platform roles/extensions, deployed grants and official proposal migration remain unverified.'],
  ['AUDIT-PROPOSAL','Core audit append-only database guard proposal','docs/sql/taxguard-audit-append-only.proposal.sql','src/tests/auditAppendOnlyProposal.test.ts',insufficient,'Disposable SQL validation only; existing migration chain lacks this guard. Supabase CLI unavailable; official migration review/creation and deployment remain blocked. Owners can disable triggers; independent audit custody still required.'],
  ['GATE-BOOLEAN','Workflow bridge requires explicit boolean success','src/server/taxguard/stageGateBridge.ts','src/tests/stageGateBridgeBoolean.test.ts',valid,'Malformed truthy evidence denied before forwarding; existing downstream authority remains mandatory.'],
  ['IDENTITY','Verified current session and active membership','src/server/auth.ts','src/tests/productionApiHttp.test.ts',valid,'Live IAM/provider verification remains external.'],
  ['ASSIGNMENT','Exact tenant/client/case/engagement/year effective assignment','src/server/assignment-authorization.ts','src/tests/staffAssignmentDateAuthorization.test.ts',valid,'Deployed assignment provisioning is not performed.'],
  ['RLS','SQL RLS/private storage/default deny definitions','supabase/migrations/20261004000000_taxguard_private_storage_client_scope.sql','src/tests/stageTwoStorageAndAssignmentGovernance.test.ts',valid,'Local/disposable evidence; service-role bypass requires server checks; deployed roles/grants not verified.'],
  ['CONSENT','Recorded consent minimization and purpose limitation','src/server/routes/profile-amendment.routes.ts','src/tests/profileRecordedEvidence.test.ts',valid,'No legal sufficiency conclusion or additional disclosure authority.'],
  ['CONSENT-POLICY','Section 7216 purpose/recipient/use/expiry legal policy','src/server/ai/governance/GovernanceControlPlane.ts','src/tests/aiGovernanceControlPlane.test.ts',policy,'Responsible counsel/practitioner must approve exact use/disclosure and transport mapping. Raw taxpayer export remains denied.'],
  ['EVIDENCE','Exact identity/version/hash/scope/release/quarantine evidence','src/server/ai/capabilities/ScopedReadRepository.ts','src/tests/aiGovernedCapabilities.test.ts',valid,'Source metadata cannot certify taxpayer identity or authorize actions.'],
  ['UNTRUSTED','Untrusted document/model output cannot grant tools/actions','src/server/ai/gateway/structuredOutput.ts','src/tests/aiGovernedGateway.test.ts',valid,'Unmapped per-ID tools remain unavailable.'],
  ['KILL','GLOBAL/AGENT/MODEL/TOOL/WORKFLOW kill switches','src/server/ai/governance/GovernanceControlPlane.ts','src/tests/aiGovernanceControlPlane.test.ts',valid,'Production switch commissioning requires authorized operational controls.'],
  ['GATEWAY','Independent model/prompt/schema/budget/pricing/usage validation','src/server/ai/gateway/GovernedAIGateway.ts','src/tests/aiGovernedGateway.test.ts',valid,'No live model approval, pricing authority, sensitive export or fallback activated.'],
  ['CAPABILITY','Fresh independently authorized scoped read capabilities','src/server/ai/capabilities/GovernedCapabilityExecutor.ts','src/tests/aiGovernedCapabilitiesPersistence.test.ts',valid,'Counts/metadata compatibility only, not general execution.'],
  ['LEDGER','Immutable root/child/run/attempt/evidence terminal ledger','src/server/ai/ledger/ExecutionLedgerService.ts','src/tests/aiExecutionLedger.test.ts',valid,'Distributed fencing/failover/receipt reconciliation commissioning still external.'],
  ['HUMAN-RETURN','Human-only A34 RETURN/REJECT and maker-checker','src/server/ai/review/HumanProposalReviewService.ts','src/tests/aiHumanProposalReview.test.ts',valid,'Production cutover/final APPROVED remains unavailable.'],
  ['MATERIAL-DRAFT','AI-16 policy structures and always-denied preparation','src/server/ai/review/MaterialActionPreparation.ts','src/tests/aiMaterialActionPreparation.test.ts',valid,'All action/attestation/target/cutover blockers remain. Structural validation is not authorization.'],
  ['MATERIAL-WRITE','AI-16 authoritative material service','docs/taxguard-ai-agent-gate-ai-16-pre-review.md','src/tests/aiHumanProposalReview.test.ts',policy,'No concrete approved operation or attestation sources; no target writer implemented.'],
  ['SQL-READ','Disabled SQL scoped metadata adapter','src/server/taxguard/SqlCaseReadPreparation.ts','src/tests/sqlCaseReadPreparation.test.ts',valid,'Disposable SQL validation passed; no released route/production factory/artifact hydration.'],
  ['DURABILITY','Replace process-local domain authority with durable adapters','src/server/taxguard/transactionalDatabase.ts',['src/tests/durableAuthority.test.ts','src/tests/productionRouteInventory.test.ts','src/tests-db/durableJobQueue.db.test.ts'],missing,'Local Map is not PostgreSQL durability. Schema-to-artifact/version reconciliation and authorized cutover needed. Block 81 inventory: 146 production routes refuse over in-memory state (23 have a durable router behind the cutover gate, 123 have no durable adapter); no route over process-local state answers in production. Block 82: durable job queue proposal 20261019240000 (review only) and cutover route jobs; the four in-memory job routes now have a durable replacement.'],
  ['IDEMPOTENCY','Fingerprint-bound simulated replay and ambiguous expiry','src/server/taxguard/operations/durableIdempotency.service.ts','src/tests/legacyIdempotencyIntegrity.test.ts',valid,'Still process-local; distributed durable atomic reservation/receipt recovery required.'],
  ['JOB-QUEUE','Process-local job scheduling/retry simulation','src/server/taxguard/operations/durableJobQueue.service.ts','src/tests/legacyJobClaimIntegrity.test.ts',valid,'Current owner/state settlement checks pass; no real distributed leases/fencing, durable worker recovery or immutable claim audit.'],
  ['MALWARE','Verified clean scanner transport','src/server/taxguard/providerReadiness.service.ts','src/tests/stageTwoProductionVerification.test.ts',infra,'Transport absent; never bypass quarantine or infer clean scan from configuration.'],
  ['OCR','Cloud extraction confidence/timeout/hash preparation','src/server/taxguard/ocrProvider.ts','src/tests/ocrTransportPreparation.test.ts',valid,'Zero/missing confidence, page shapes, source/response bounds, timeout and endpoint/hash tests pass. Production native filesystem export denied; vault/consent/provider commissioning still blocked.'],
  ['CALCULATION','Deterministic federal/state rule/calculation contract','src/taxguard/calculation/TaxCalculationContract.ts','src/tests/taxCalculationCore.test.ts',valid,'Applicable current-year/individual jurisdiction authority and reviewed fact binding required; not universal tax coverage.'],
  ['ACCOUNTING-PROVIDER','QuickBooks/Xero durable integration',['src/server/taxguard/bookkeeping/accountingSyncStore.ts','src/server/taxguard/bookkeeping/accountingProviders.ts','src/server/routes/bookkeeping.routes.ts','docs/proposed-migrations/20261203000000_taxguard_accounting_sync_authorization.sql'],['src/tests/accountingSyncAuthorization.test.ts','src/tests/accountingSyncHttp.test.ts','src/tests-db/accountingSyncConcurrency.db.test.ts','src/tests/taxGuardBookkeepingEngine.test.ts'],infra,'Durable scoped write authorization, maker-checker and idempotent execution are implemented with synthetic adapters only; proposal 20261203000000 awaits owner review; no commissioned transport/OAuth/read scope/external receipts; routes stay refused in production.'],
  ['PAYMENT','Signature-only payment proof and webhook replay boundary','src/server/taxguard/operations/engagementBilling.service.ts','src/tests/paymentsRouteAuthority.test.ts',infra,'External Stripe setup and durable financial action contracts not commissioned.'],
  ['COMMUNICATION','Scoped client-visible/internal message boundaries','src/server/clientServiceProjection.ts','src/tests/clientServiceAuthority.test.ts',valid,'No autonomous client contact. Durable send/receipt/calendar/SLA integration missing.'],
  ['LEGACY','Refuse fixed sample extraction/Gemini/legacy production cutover','src/server/productionApp.ts','src/tests/aiLegacyProductionBoundary.test.ts',valid,'Legacy samples stay unreleased; replace only through verified source pipeline.'],
  ['NAVIGATION','Shared responsive role-aware shell and mobile inert background','src/components/layout/DashboardApplicationShell.tsx','src/tests/dashboardApplicationShell.test.tsx',valid,'Authenticated browser/screen-reader interaction QA remains unperformed.'],
  ['BROWSER','Synthetic browser acceptance harness','qa/synthetic-shell/README.md','src/tests/syntheticShellIsolation.test.ts',valid,'Stored Windows Chromium report verifies 36 synthetic-shell tests; not the 29 full-product journeys, live authentication, provider commissioning or screen-reader acceptance.'],
  ['BUNDLE','Measured role-level frontend loading optimization','src/App.tsx','src/tests/lazyWorkspaceRouting.test.tsx',valid,'Initial main chunk 316.14 kB / 72.94 kB gzip versus 1,355.37 kB baseline; no 850 kB warning. Lazy client chunk 783.65 kB; no measured user latency claim.'],
  ['READINESS','Configuration vs verified health distinction','src/server/taxguard/providerReadiness.service.ts','src/tests/providerConfigurationTruthfulness.test.ts',valid,'Configuration alone is nonoperational; synthetic overrides cannot commission production. Real health/grants/cutover still external.'],
  ['OPS','Monitoring/recovery/rollback/commissioning acceptance','docs/DISASTER_RECOVERY.md','src/tests/finalReleaseGateVerification.test.ts',infra,'Historical runbooks contain unverified operational claims; current readiness plan must supersede them and keep signoff blank.'],
];
for (const [id, requirement, file, test, status, remaining] of controls) add(`CONTROL-${id}`, requirement, status, [file].flat(), [test].flat(), remaining);
rows.find(row => row.id === 'CONTROL-ACCEPTANCE-RUNNER').implementation.push('scripts/synthetic-acceptance-plan.mjs', 'scripts/record-local-browser-blockers.mjs');
rows.find(row => row.id === 'CONTROL-BROWSER').implementation.push('qa/playwright.synthetic.config.mjs', 'qa/browser/synthetic-shell.spec.mjs');
rows.find(row => row.id === 'CONTROL-BROWSER').implementation.push('package.json', 'scripts/setup-local-browser.mjs', 'scripts/run-local-browser.mjs', 'scripts/local-browser-prerequisites.mjs');
rows.find(row => row.id === 'CONTROL-BROWSER').tests.push('src/tests/localBrowserPrerequisites.test.ts', 'src/tests/localBrowserSetup.test.ts');
rows.find(row => row.id === 'CONTROL-BROWSER').implementation.push('qa/synthetic-shell/FixtureSelect.tsx', 'qa/synthetic-shell/main.tsx', 'qa/synthetic-shell/qa.css');
rows.find(row => row.id === 'CONTROL-BROWSER').tests.push('src/tests/syntheticFixtureLabels.test.tsx');
rows.find(row => row.id === 'CONTROL-IDENTITY').implementation.push('src/services/api.ts');
rows.find(row => row.id === 'CONTROL-IDENTITY').tests.push('src/tests/sessionTokenStorageRecovery.test.ts');
rows.find(row => row.id === 'CONTROL-IDENTITY').implementation.push('src/services/clearLegacyWorkflowHints.ts', 'src/components/workflow/LiveClientWorkflowRouter.tsx');
rows.find(row => row.id === 'CONTROL-IDENTITY').tests.push('src/tests/legacyWorkflowHintCleanup.test.ts');
rows.find(row => row.id === 'CONTROL-IDENTITY').tests.push('src/tests/apiResponseRecovery.test.ts');
rows.find(row => row.id === 'CONTROL-JOB-QUEUE').tests.push('src/tests/legacyJobSnapshotIsolation.test.ts');
rows.find(row => row.id === 'CONTROL-SQL-READ').tests.push('src/tests/sqlReviewerQueuePreparation.test.ts');
rows.find(row => row.id === 'CONTROL-SQL-READ').tests.push('src/tests/coreRlsRoleExecution.test.ts');
rows.find(row => row.id === 'CONTROL-RLS').tests.push('src/tests/coreRlsRoleExecution.test.ts');
rows.find(row => row.id === 'CONTROL-IDENTITY').implementation.push('src/components/auth/AuthPages.tsx');
rows.find(row => row.id === 'CONTROL-IDENTITY').tests.push('src/tests/authFormLabelAssociations.test.tsx');
rows.find(row => row.id === 'CONTROL-BROWSER').implementation.push('qa/product-browser/boundary.mjs', 'qa/product-browser/anonymous-boundaries.spec.mjs', 'qa/playwright.product-anonymous.config.mjs', 'scripts/run-local-product-browser.mjs');
rows.find(row => row.id === 'CONTROL-BROWSER').tests.push('src/tests/productAnonymousBrowserBoundary.test.ts');
for (const gate of [17,18,19,20]) add(`AI-${gate}`, `Dependent AI-${gate} release gate`, policy,
  ['docs/taxguard-ai-agent-gate-ai-16-pre-review.md'], ['src/tests/aiLegacyProductionBoundary.test.ts'], 'Canonical sequential execution depends on unresolved AI-16; independent negative tests do not complete this gate.');
for (const row of rows) for (const file of [...row.implementation, ...row.tests]) {
  if (!fs.existsSync(path.join(root, file))) throw new Error(`Missing evidence path: ${file}`);
}
const inventory = [];
function list(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) list(file);
    else if (/\.(md|sql)$/.test(entry.name) && !file.includes('taxguard-master-traceability')) {
      const content = fs.readFileSync(path.join(root, file), 'utf8');
      inventory.push({ file, sha256: createHash('sha256').update(content.replace(/\r\n/g, '\n')).digest('hex'), bytes: Buffer.byteLength(content.replace(/\r\n/g, '\n')),
        headings: file.endsWith('.md') ? content.split(/\r?\n/).filter(line => /^#{1,3} /.test(line)) : [] });
    }
  }
}
list('docs'); list('supabase/migrations');
// Directory listing order differs by platform; byte order keeps the inventory identical on Windows, macOS and Linux.
inventory.sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : 0));
// Phase 15: Honest, evidence-calculated multi-dimensional completion percentages.
// Derived strictly from repository registries; never inflated by file existence or build status.
const routeInventory = JSON.parse(fs.readFileSync(path.join(root, 'docs/development/production-route-inventory.json'), 'utf8'));
const routeCounts = {};
for (const g of routeInventory.groups) routeCounts[g.kind] = (routeCounts[g.kind] || 0) + g.routes.length;
const answeringApiRoutes = (routeCounts.DURABLE || 0) + (routeCounts.STATELESS || 0) + (routeCounts.DIAGNOSTIC || 0);
const nonRetiredApiRoutes = answeringApiRoutes + (routeCounts.VOLATILE_REFUSED || 0) + (routeCounts.DURABLE_GATED || 0) + (routeCounts.PROVIDER_REFUSED || 0);

const versionMap = JSON.parse(fs.readFileSync(path.join(root, 'docs/development/production-migration-version-map.json'), 'utf8'));
const coreMigrationsCount = versionMap.entries.filter(e => e.kind === 'core').length;
const totalMigrationsCount = versionMap.entries.length;

const sourceImplementedCount = rows.filter(r => r.status === valid || r.status === insufficient).length;
const automatedValidatedCount = rows.filter(r => r.status === valid).length;
const frontendRows = rows.filter(r => r.id.startsWith('ROLE-') || r.id.startsWith('STAGE-') && r.id.endsWith('-PRODUCT') || r.id.startsWith('CONTROL-FRONTEND-') || r.id.startsWith('CONTROL-PHASE12C-'));
const frontendImplementedCount = frontendRows.filter(r => r.status === valid || r.status === insufficient).length;
const pct = (num, den) => den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0;

const development_dimensions = {
  methodology: 'Evidence-calculated directly from canonical traceability rows, production route inventory, and migration manifest; Master Recovery 16.0 registration recovery does not represent whole-platform completion.',
  source_implementation: {
    percent: pct(sourceImplementedCount, rows.length),
    numerator: sourceImplementedCount,
    denominator: rows.length,
    basis: 'Traceability rows with bounded source implementation (IMPLEMENTED AND VALIDATED or IMPLEMENTED BUT INSUFFICIENTLY TESTED) out of 230 canonical rows.',
  },
  permanent_database_implementation: {
    percent: pct(coreMigrationsCount, totalMigrationsCount),
    numerator: coreMigrationsCount,
    denominator: totalMigrationsCount,
    basis: 'Core migrations in supabase/migrations/ versus total canonical + proposed SQL migrations in DAG order; proposed migrations remain unapplied to live production yialkjanoxqrlcsbykzc.',
  },
  api_integration: {
    percent: pct(answeringApiRoutes, nonRetiredApiRoutes),
    numerator: answeringApiRoutes,
    denominator: nonRetiredApiRoutes,
    basis: `Production-answering routes (DURABLE=${routeCounts.DURABLE || 0}, STATELESS=${routeCounts.STATELESS || 0}, DIAGNOSTIC=${routeCounts.DIAGNOSTIC || 0}) out of ${nonRetiredApiRoutes} non-retired routes (${routeCounts.VOLATILE_REFUSED || 0} VOLATILE_REFUSED, ${routeCounts.DURABLE_GATED || 0} DURABLE_GATED, ${routeCounts.PROVIDER_REFUSED || 0} PROVIDER_REFUSED remain closed).`,
  },
  frontend_integration: {
    percent: pct(frontendImplementedCount, frontendRows.length),
    numerator: frontendImplementedCount,
    denominator: frontendRows.length,
    basis: 'Bounded role shells, frontend contract controls, and stage product rows implemented locally out of all tracked frontend/role/stage-product rows.',
  },
  automated_validation: {
    percent: pct(automatedValidatedCount, rows.length),
    numerator: automatedValidatedCount,
    denominator: rows.length,
    basis: 'Canonical rows achieving IMPLEMENTED AND VALIDATED via local automated tests (unit/integration/PGlite); non-root PostgreSQL test:db and hosted provider tests remain separate.',
  },
  browser_acceptance: {
    percent: 0,
    numerator: 0,
    denominator: rows.length,
    basis: 'Independent real-browser acceptance remains NOT VERIFIED across all 230 canonical rows.',
  },
  production_commissioning: {
    percent: 0,
    numerator: 0,
    denominator: 1,
    basis: 'Live Supabase yialkjanoxqrlcsbykzc repair/migrations, Railway deployment, Resend/SMTP delivery, and controlled live registration acceptance remain pending operator execution.',
  },
  professional_and_regulatory_acceptance: {
    percent: 0,
    numerator: 0,
    denominator: 1,
    basis: 'OWNER_APPROVED_PROPOSALS is empty; AI-16 material writes, live payments, live e-filing transmission, and Section 7216 legal sign-off remain unapproved.',
  },
};

const artifact = { scope: 'Available canonical architecture only; absent per-ID page-9 mapping and external evidence are explicit blockers.',
  classifications: [valid, insufficient, missing, synthetic, infra, policy], development_dimensions, requirements: rows, source_inventory: inventory,
  evidence_versions: Object.fromEntries([...new Set(rows.flatMap(row => [...row.implementation, ...row.tests]))].sort().map(file => [file,
    createHash('sha256').update(fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')).digest('hex')])) };
for (const row of rows) {
  row.releaseClassification = row.status === valid ? 'COMPLETE AND VALIDATED'
    : row.status === infra || row.id === 'CONTROL-BROWSER' ? 'EXTERNAL INFRASTRUCTURE REQUIRED'
    : 'HUMAN GOVERNANCE APPROVAL REQUIRED';
  row.functionality = row.status === valid ? 'Named bounded function exists; full product integration is not implied' : 'Incomplete; see remaining boundary';
  row.automatedEvidence = 'Referenced tests included in local full-suite validation; not independent release acceptance';
  row.integrationAcceptance = 'Local synthetic evidence only; external integration NOT VERIFIED';
  row.browserAcceptance = 'NOT VERIFIED';
  row.securityAcceptance = 'Independent deployed security acceptance NOT VERIFIED; referenced local regressions are bounded evidence only';
  row.syntheticBrowserAcceptance = row.id === 'CONTROL-BROWSER'
    ? 'PASS: stored Windows Chromium report browser-84c48932-d463-4549-ba1e-44d9a87bff17, 36/36; not full-product acceptance'
    : 'Not independently certified by the shared-shell suite';
}
fs.writeFileSync(path.join(root, 'docs/taxguard-master-traceability.json'), JSON.stringify(artifact, null, 2) + '\n');
const link = file => `[${file}](${path.posix.relative('docs', file)})`;
const escape = value => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const lines = ['# TaxGuard architecture-to-implementation traceability', '',
  'Generated offline by `node scripts/build-local-traceability.mjs`. Current evidence is bounded local implementation/testing, not commissioning. Every A00-A60 identity, every LEGACY_18_V1 stage, role experience and common canonical control has a row. Supplementary reports remain source evidence; historical claims do not override current boundaries.', '',
  '## Evidence-Based Development Dimensions', '',
  '| Dimension | Percent | Basis |',
  '| --- | --- | --- |',
  ...Object.entries(development_dimensions).filter(([k]) => k !== 'methodology').map(([k, v]) => `| ${k} | ${v.percent}% (${v.numerator}/${v.denominator}) | ${escape(v.basis)} |`), '',
  'IMPLEMENTED AND VALIDATED applies to the named bounded function only. SAFE TO DEVELOP WITH SYNTHETIC DATA identifies unfinished preparation, not a grant. MISSING OR INCOMPLETE remains product work; policy and infrastructure blockers are separate. The missing multipage per-agent matrix cannot be reconstructed from names or the illustrative workflow image. No whole-product local completion claim.', '',
  '| ID | Requirement | Classification | Implementation/source | Test evidence | Remaining gap / boundary |',
  '| --- | --- | --- | --- | --- | --- |',
  ...rows.map(r => `| ${r.id} | ${escape(r.requirement)} | ${r.status} | ${r.implementation.map(link).join('<br>')} | ${r.tests.map(link).join('<br>')} | ${escape(r.remaining)} |`), '',
  'The companion JSON inventories documentation/migration content hashes and headings. Hashes identify reviewed source versions; they do not prove clinical/legal/security correctness. Protected directories, credentials and production systems are never read. Update classifications after actual validation and regenerate after source documentation changes.', ''];
lines.push('Per-requirement release classification, functionality, integration and browser acceptance fields and code/test evidence hashes are recorded in the JSON. Real-browser acceptance remains NOT VERIFIED for every row; bounded local validation does not satisfy release acceptance.', '');
fs.writeFileSync(path.join(root, 'docs/taxguard-master-traceability.md'), lines.join('\n'));
console.log(JSON.stringify({ requirements: rows.length, agents: identities.length, stages: names.length, inventoriedDocumentsAndMigrations: inventory.length, development_dimensions }));
