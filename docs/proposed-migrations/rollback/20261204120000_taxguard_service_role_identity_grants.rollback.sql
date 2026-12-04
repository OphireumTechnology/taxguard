-- Rollback for 20261204120000_taxguard_service_role_identity_grants.sql
-- Removes the four additive service_role RLS policies on Master Recovery 8.5
-- registration foundation tables and optionally revokes non-core direct grants
-- if an operator needs to revert prior to cutover.
--
-- SAFETY NOTE:
--   Core identity/session/registration table grants (taxguard_identities,
--   taxguard_members, taxguard_clients, taxguard_client_id_sequence,
--   taxguard_sessions, taxguard_audit_log) and the primary client ID sequence
--   row are intentionally retained so rolling back cannot re-introduce P0
--   SQLSTATE 42501 ("permission denied for table taxguard_identities") or alter
--   issued client IDs.

DROP POLICY IF EXISTS service_role_all_taxguard_users ON public.taxguard_users;
DROP POLICY IF EXISTS service_role_all_taxguard_registration_provisions ON public.taxguard_registration_provisions;
DROP POLICY IF EXISTS service_role_all_taxguard_identity_verifications ON public.taxguard_identity_verifications;
DROP POLICY IF EXISTS service_role_all_taxguard_onboarding_dossiers ON public.taxguard_onboarding_dossiers;
