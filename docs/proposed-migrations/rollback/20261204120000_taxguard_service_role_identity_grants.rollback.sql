-- Rollback for 20261204120000_taxguard_service_role_identity_grants.sql
-- Removes only the four additive service_role RLS policies added to Master Recovery 8.5
-- registration foundation tables. Existing client ID sequence rows and data are retained;
-- service_role table privileges on core tables are intentionally NOT revoked to avoid
-- re-introducing SQLSTATE 42501 ("permission denied for table taxguard_identities").

DROP POLICY IF EXISTS service_role_all_taxguard_users ON public.taxguard_users;
DROP POLICY IF EXISTS service_role_all_taxguard_registration_provisions ON public.taxguard_registration_provisions;
DROP POLICY IF EXISTS service_role_all_taxguard_identity_verifications ON public.taxguard_identity_verifications;
DROP POLICY IF EXISTS service_role_all_taxguard_onboarding_dossiers ON public.taxguard_onboarding_dossiers;
