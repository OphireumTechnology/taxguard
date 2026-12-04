-- TaxGuard Master Recovery 10.1: Individually audited, least-privilege service_role grants.
-- REVIEW ONLY; additive, idempotent, transactional.
--
-- Root cause addressed (Section 5 — Identity Store Permission Remediation & Master Recovery 10.1 Phase 2):
--   1. Core schema (20260928000000) enabled RLS and defined service_role RLS policies on
--      taxguard_identities, taxguard_members, taxguard_clients, taxguard_sessions,
--      taxguard_client_id_sequence, and taxguard_audit_log, but did not emit explicit
--      table/sequence GRANTs to service_role. Under Supabase / PostgreSQL non-superuser
--      service_role execution, PostgREST and direct SQL queries fail with SQLSTATE 42501
--      ("permission denied for table taxguard_identities").
--   2. Master Recovery 8.5 registration foundation (20261204074900) created taxguard_users,
--      taxguard_registration_provisions, taxguard_identity_verifications, and
--      taxguard_onboarding_dossiers with RLS enabled and client roles revoked, but omitted
--      explicit service_role table grants and service_role RLS policies.
--   3. Every privilege below is individually audited against real backend operations in
--      src/server/ and server.ts, SECURITY INVOKER triggers (ai_runs_capture_transition),
--      and WITH (security_invoker = true) views (ai_execution_history, ai_execution_correlated_history).
--      No wildcard loops and no DELETE grants are issued; ~130 RPC-only tables accessed
--      exclusively via SECURITY DEFINER functions receive zero direct service_role grants.
--
-- Security invariants preserved:
--   - Zero grants to PUBLIC, anon, or authenticated.
--   - Zero DELETE grants on any taxguard_* or ai_* object.
--   - Append-only audit, event, ledger-line, and AI decision tables never receive UPDATE.
--   - Read-only catalog, registry, policy, evaluation, and view objects receive SELECT only.
--   - Preserves existing Data API lockdown (20261014490000) and internal-only helper function
--     revocations (e.g., taxguard_session_actor remains revoked from service_role).
--   - Does NOT reset or decrement taxguard_client_id_sequence; only ensures 'primary' exists.
--
-- Rollback: docs/proposed-migrations/rollback/20261204120000_taxguard_service_role_identity_grants.rollback.sql

GRANT USAGE ON SCHEMA public TO service_role;

-- =============================================================================
-- 1. Identity, Registration, Session, Tenant & Staff Access (Audited Per-Object)
-- =============================================================================

-- Tenant bootstrap & lookup (src/server/taxguard/tenantBootstrap.ts)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_tenants TO service_role;

-- Durable identity store (src/server/supabase-db.ts — resolves P0 SQLSTATE 42501)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_identities TO service_role;

-- Tenant membership lookup & initial client membership creation (mutations via SECURITY DEFINER RPCs)
GRANT SELECT, INSERT ON TABLE public.taxguard_members TO service_role;

-- Client profiles & onboarding/practice updates (supabase-db.ts, clientRegistration, onboarding, cases)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_clients TO service_role;

-- Permanent client ID sequence counter with FOR UPDATE row lock (supabase-db.ts, clientRegistration)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_client_id_sequence TO service_role;

-- Durable session storage & revocation (supabase-db.ts, middleware/auth.ts, staffAccess.routes.ts)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_sessions TO service_role;

-- Master Recovery 8.5 registration & onboarding tables (clientRegistration, onboarding, staffAccess)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_users TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_registration_provisions TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_identity_verifications TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_onboarding_dossiers TO service_role;

-- Staff invitations & MFA recovery workflows (staffAccess.routes.ts, staffInvitationManagement.ts)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_staff_invitations TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_mfa_recovery_requests TO service_role;

-- Append-only security & workflow audit log (supabase-db.ts, auth.routes.ts, SqlCaseReadPreparation.ts)
GRANT INSERT ON TABLE public.taxguard_audit_log TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.taxguard_audit_log_event_sequence_seq TO service_role;

-- =============================================================================
-- 2. Tax Cases, Documents, Appointments, Intake & Double-Entry Ledger
-- =============================================================================

-- Active tax cases & workflow transitions (casesWorkflow, clientRegistration, frontendBridge, ScopedReadRepository)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_cases TO service_role;

-- Append-only case stage transition history (casesWorkflow, clientRegistration, frontendBridge)
GRANT SELECT, INSERT ON TABLE public.taxguard_case_stage_events TO service_role;

-- Read-only scope & directory lookups (mutations via SECURITY DEFINER RPCs)
GRANT SELECT ON TABLE public.taxguard_case_assignments TO service_role;
GRANT SELECT ON TABLE public.taxguard_staff_assignments TO service_role;
GRANT SELECT ON TABLE public.taxguard_engagements TO service_role;
GRANT SELECT ON TABLE public.taxguard_tax_years TO service_role;

-- Client document vault metadata & scan/review state (vaultAndLedger, onboardingAndCollection, casesWorkflow)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_documents TO service_role;

-- Client & staff appointment scheduling (practiceOperations.routes.ts, frontendBridge.routes.ts)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_appointments TO service_role;

-- Append-only public consultation intake (publicConsultations.routes.ts)
GRANT SELECT, INSERT ON TABLE public.taxguard_consultation_requests TO service_role;

-- Double-entry bookkeeping ledger (vaultAndLedger.routes.ts, frontendBridge.routes.ts, casesWorkflow.routes.ts)
GRANT SELECT, INSERT ON TABLE public.taxguard_ledger_accounts TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_ledger_periods TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_ledger_entries TO service_role;
GRANT SELECT, INSERT ON TABLE public.taxguard_ledger_lines TO service_role;

-- =============================================================================
-- 3. AI Workforce, Governance, Gateway & Execution Ledger (Audited Per-Object)
-- =============================================================================

-- Read-only AI registry, policy, catalog, proposal & evaluation tables (SELECT only)
GRANT SELECT ON TABLE public.ai_agents TO service_role;
GRANT SELECT ON TABLE public.ai_agent_versions TO service_role;
GRANT SELECT ON TABLE public.ai_agent_permissions TO service_role;
GRANT SELECT ON TABLE public.ai_agent_data_permissions TO service_role;
GRANT SELECT ON TABLE public.ai_models TO service_role;
GRANT SELECT ON TABLE public.ai_model_pricing TO service_role;
GRANT SELECT ON TABLE public.ai_prompts TO service_role;
GRANT SELECT ON TABLE public.ai_tools TO service_role;
GRANT SELECT ON TABLE public.ai_workflow_stages TO service_role;
GRANT SELECT ON TABLE public.ai_stage_permissions TO service_role;
GRANT SELECT ON TABLE public.ai_human_approval_policies TO service_role;
GRANT SELECT ON TABLE public.ai_evidence_sources TO service_role;
GRANT SELECT ON TABLE public.ai_proposals TO service_role;
GRANT SELECT ON TABLE public.ai_evaluation_dimensions TO service_role;
GRANT SELECT ON TABLE public.ai_evaluation_suites TO service_role;
GRANT SELECT ON TABLE public.ai_evaluation_runs TO service_role;
GRANT SELECT ON TABLE public.ai_evaluation_results TO service_role;

-- Read-only security_invoker=true execution history views (SELECT only)
GRANT SELECT ON TABLE public.ai_execution_history TO service_role;
GRANT SELECT ON TABLE public.ai_execution_correlated_history TO service_role;

-- Append-only AI policy, governance, gateway, capability, review & workforce audit tables (no UPDATE/DELETE)
GRANT INSERT ON TABLE public.ai_policy_events TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_governance_decisions TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_orchestration_roots TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_orchestration_events TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_execution_links TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_gateway_admissions TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_gateway_attempts TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_gateway_outcomes TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_capability_admissions TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_capability_events TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_run_evidence TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_run_transitions TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.ai_run_transitions_sequence_seq TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_execution_recovery TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_usage_reconciliations TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_human_reviews TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_security_events TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_workforce_decisions TO service_role;
GRANT SELECT, INSERT ON TABLE public.ai_workforce_advisories TO service_role;

-- Mutable AI execution state & kill switches (SqlGatewayStore, KillSwitchService, HumanProposalReviewService, sqlWorkforceStore)
GRANT SELECT, INSERT, UPDATE ON TABLE public.ai_runs TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.ai_kill_switches TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.ai_workforce_jobs TO service_role;

-- =============================================================================
-- 4. RLS Policies on Master Recovery 8.5 Registration Foundation Tables
-- =============================================================================

DROP POLICY IF EXISTS service_role_all_taxguard_users ON public.taxguard_users;
CREATE POLICY service_role_all_taxguard_users
  ON public.taxguard_users
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_registration_provisions ON public.taxguard_registration_provisions;
CREATE POLICY service_role_all_taxguard_registration_provisions
  ON public.taxguard_registration_provisions
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_identity_verifications ON public.taxguard_identity_verifications;
CREATE POLICY service_role_all_taxguard_identity_verifications
  ON public.taxguard_identity_verifications
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_onboarding_dossiers ON public.taxguard_onboarding_dossiers;
CREATE POLICY service_role_all_taxguard_onboarding_dossiers
  ON public.taxguard_onboarding_dossiers
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- =============================================================================
-- 5. Strict Client-Role Revocation & Canonical RPC Execution Boundaries
-- =============================================================================

REVOKE ALL ON TABLE
  public.taxguard_identities,
  public.taxguard_members,
  public.taxguard_sessions,
  public.taxguard_client_id_sequence,
  public.taxguard_users,
  public.taxguard_registration_provisions,
  public.taxguard_identity_verifications,
  public.taxguard_onboarding_dossiers
FROM PUBLIC, anon, authenticated;

-- Ensure canonical identity, registration, and session entrypoint RPCs are executable by service_role only.
GRANT EXECUTE ON FUNCTION public.taxguard_provision_client_identity(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_register_client_with_onboarding(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_create_session(text, text, text, bigint, bigint, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_revoke_session(text, text) TO service_role;

-- Ensure the primary client ID sequence counter row exists without altering any existing issued value.
INSERT INTO public.taxguard_client_id_sequence(id, current_sequence, last_issued_client_id)
  VALUES ('primary', 0, NULL)
  ON CONFLICT (id) DO NOTHING;
