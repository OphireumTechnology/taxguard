-- ============================================================================
-- TaxGuard MR38.3 (gap R13)
-- Staff assignment checks its caller and records an audit entry
-- ============================================================================
-- Proposal only: requires owner review before staging. No table or row changes.
--   1. The person who assigns must be an active member of the practice with one
--      of the roles the server route already demands. Until now the function
--      believed whatever name the server passed.
--   2. Every new assignment writes one entry to taxguard_audit_log in the same
--      transaction. A repeated request that changes nothing writes nothing.
--   3. Everything else is the behaviour of migration 20261004000000.
-- Rollback: docs/proposed-migrations/rollback/20261224090000_taxguard_assign_staff_authority.rollback.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.taxguard_assign_staff(
  p_tenant_id VARCHAR,
  p_client_id VARCHAR,
  p_engagement_id VARCHAR,
  p_tax_year INTEGER,
  p_role VARCHAR,
  p_user_id VARCHAR,
  p_assigned_by VARCHAR,
  p_reason TEXT
)
RETURNS SETOF public.taxguard_staff_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  current_assignment public.taxguard_staff_assignments%ROWTYPE;
  new_assignment public.taxguard_staff_assignments%ROWTYPE;
  assigner_role TEXT;
BEGIN
  SELECT m.role INTO assigner_role
  FROM public.taxguard_members m
  WHERE m.tenant_id = p_tenant_id
    AND m.uid = p_assigned_by
    AND m.status = 'active'
    AND m.role IN ('admin', 'super_admin', 'senior_reviewer');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ASSIGNMENT_AUTHORITY_REQUIRED';
  END IF;

  IF p_role NOT IN ('preparer', 'accountant', 'reviewer', 'cpa_ea', 'admin', 'case_owner') THEN
    RAISE EXCEPTION 'INVALID_ASSIGNMENT_ROLE';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.taxguard_clients c
    WHERE c.tenant_id = p_tenant_id
      AND c.client_id = p_client_id
      AND c.status = 'active'
  ) THEN
    RAISE EXCEPTION 'CLIENT_SCOPE_INVALID';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.taxguard_members m
    WHERE m.tenant_id = p_tenant_id
      AND m.uid = p_user_id
      AND m.status = 'active'
      AND m.role NOT IN ('client', 'prospective_client')
  ) THEN
    RAISE EXCEPTION 'STAFF_MEMBERSHIP_INVALID';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id || ':' || p_client_id || ':' || p_role));

  SELECT *
  INTO current_assignment
  FROM public.taxguard_staff_assignments
  WHERE tenant_id = p_tenant_id
    AND client_id = p_client_id
    AND role = p_role
    AND status = 'ACTIVE'
  FOR UPDATE;

  IF FOUND AND current_assignment.user_id = p_user_id THEN
    RETURN NEXT current_assignment;
    RETURN;
  END IF;

  IF FOUND THEN
    UPDATE public.taxguard_staff_assignments
    SET status = 'REASSIGNED',
        effective_to = NOW(),
        updated_at = NOW()
    WHERE id = current_assignment.id;

    INSERT INTO public.taxguard_assignment_history (
      tenant_id, client_id, role, previous_user_id, new_user_id, changed_by, reassignment_reason
    ) VALUES (
      p_tenant_id, p_client_id, p_role, current_assignment.user_id, p_user_id, p_assigned_by,
      COALESCE(NULLIF(p_reason, ''), 'Staff assignment updated')
    );
  END IF;

  INSERT INTO public.taxguard_staff_assignments (
    id, tenant_id, client_id, engagement_id, tax_year, role, user_id, assigned_by,
    effective_from, status, created_at, updated_at
  ) VALUES (
    gen_random_uuid()::text, p_tenant_id, p_client_id, p_engagement_id, p_tax_year, p_role, p_user_id, p_assigned_by,
    NOW(), 'ACTIVE', NOW(), NOW()
  )
  RETURNING * INTO new_assignment;

  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
  VALUES (p_tenant_id, 'STAFF_ASSIGNED', p_assigned_by, assigner_role, jsonb_build_object(
    'clientId', p_client_id, 'assignmentId', new_assignment.id, 'role', p_role, 'staffUid', p_user_id,
    'previousStaffUid', current_assignment.user_id, 'reason', NULLIF(p_reason, '')));

  RETURN NEXT new_assignment;
END;
$$;

REVOKE ALL ON FUNCTION public.taxguard_assign_staff(VARCHAR, VARCHAR, VARCHAR, INTEGER, VARCHAR, VARCHAR, VARCHAR, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_assign_staff(VARCHAR, VARCHAR, VARCHAR, INTEGER, VARCHAR, VARCHAR, VARCHAR, TEXT)
  TO service_role;
