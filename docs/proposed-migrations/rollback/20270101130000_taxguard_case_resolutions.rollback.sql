-- HAND-REVIEWED rollback: includes the MR63 internal evidence helper.
-- Rollback of 20270101130000_taxguard_case_resolutions.sql. REVIEW ONLY: never run it on a hosted database without an approved change record.
-- Run newest first. Rehearsed by src/tests-db/rollbackRehearsal.db.test.ts on synthetic data.
-- It does not reverse edits the migration made to rows that already existed.

BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL check_function_bodies = off;
SET LOCAL search_path = pg_catalog, public;

-- Refuse to delete real rows. Export them or restore the backup instead.
DO $rollback_guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.taxguard_case_resolutions) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = 'taxguard_case_resolutions';
  END IF;
END $rollback_guard$;

-- Remove what the migration added.
DROP TRIGGER trg_taxguard_case_res_guard ON public.taxguard_case_resolutions;
DROP TRIGGER trg_taxguard_case_res_trunc ON public.taxguard_case_resolutions;
DROP FUNCTION
  public.taxguard_case_resolution_create(p_tenant text, p_case text, p_actor text, p_kind text, p_summary text, p_evidence_ids jsonb, p_request_key text),
  public.taxguard_case_resolution_evidence(p_tenant text, p_case taxguard_cases, p_ids jsonb),
  public.taxguard_case_resolution_get(p_tenant text, p_case text, p_resolution_id uuid, p_actor text),
  public.taxguard_case_resolution_json(r taxguard_case_resolutions),
  public.taxguard_case_resolution_list(p_tenant text, p_case text, p_actor text),
  public.taxguard_case_resolution_resolve(p_tenant text, p_case text, p_resolution_id uuid, p_actor text, p_disposition text, p_note text),
  public.taxguard_case_resolutions_guard();
DROP TABLE public.taxguard_case_resolutions;

COMMIT;
