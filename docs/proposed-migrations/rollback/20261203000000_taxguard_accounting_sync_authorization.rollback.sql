-- ROLLBACK for proposal 20261203000000 (durable accounting-sync write authorization). REVIEW ONLY; development and
-- rehearsal use. Never run against a hosted project without an approved change record.
-- After rollback the accounting-sync write routes answer 503 ACCOUNTING_SYNC_STORE_UNAVAILABLE (fail closed);
-- no write pipeline falls back to process memory. Recorded ACCOUNTING_WRITE_* audit rows are kept (append-only).
-- The tables hold authorization and execution history, so the script refuses while any row exists.

BEGIN;

-- Refuse to delete real rows. Export them or restore the backup instead.
DO $rollback_guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.taxguard_accounting_sync_executions) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = 'taxguard_accounting_sync_executions';
  END IF;
  IF EXISTS (SELECT 1 FROM public.taxguard_accounting_write_authorizations) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = 'taxguard_accounting_write_authorizations';
  END IF;
END $rollback_guard$;

DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_read_state(text, text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_reconcile(text, text, text, text, uuid, text, text, integer);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_finish_write(text, text, text, text, uuid, text, text, integer, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_begin_write(text, text, text, text, uuid, text, text, integer);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_cancel(text, text, text, text, uuid, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_confirm(text, text, text, text, uuid, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_approve(text, text, text, text, uuid, text, integer);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_prepare(text, text, text, text, text[]);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_client_authorize(text, text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_execution_json(public.taxguard_accounting_sync_executions);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_authorization_json(public.taxguard_accounting_write_authorizations);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_audit(text, text, text, text, text, jsonb);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_payload_hash(text, text, text[]);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_reviewer(text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_client_owner(text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_staff(text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_accounting_sync_provider(text);
DROP TABLE IF EXISTS public.taxguard_accounting_sync_executions;
DROP TABLE IF EXISTS public.taxguard_accounting_write_authorizations;

COMMIT;
