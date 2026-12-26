-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261226160000 (diagnostics), 20261012240000 (ledger), 20261012280000 (billing), 20261012270000 (documents), 20261226170000 (bytes of
-- a document), 20261227115000 (stored files of a case) and the core migration 20261122120000 (AI workforce).
-- More diagnostic checks, of records that must agree with each other: open cases and the people assigned to them, journal
-- entries, invoices with their lines, credits and payments, and stored documents. They only read. A result holds
-- identifiers, never amounts, names, paths or checksums. Also: a finding names the version and environment of its last
-- measurement, and the command center counts the approvals that wait and lists the last steps of findings.
-- Rollback: docs/proposed-migrations/rollback/20261227120000_taxguard_diagnostic_records.rollback.sql

-- The audit log is large; these entries are few.
CREATE INDEX IF NOT EXISTS idx_taxguard_audit_document_integrity ON public.taxguard_audit_log(tenant_id, (metadata->>'documentId')) WHERE action = 'DOCUMENT_INTEGRITY_FAILED';

CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_collect_records(p_tenant text, p_actor text, p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE answers jsonb := '[]'::jsonb; found jsonb;
BEGIN
  PERFORM public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  -- A closed case may name somebody who has left; an open one needs a person who can work on it.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', c.case_id || ': ' || w.part, 'detail', 'The person is not an active member')), '[]') INTO found FROM public.taxguard_cases c
    CROSS JOIN LATERAL (VALUES ('preparer', c.preparer_uid), ('reviewer', c.reviewer_uid)) w(part, uid)
    WHERE c.tenant_id = p_tenant AND c.status IN ('ACTIVE','ON_HOLD') AND NOT EXISTS (SELECT 1 FROM public.taxguard_members m WHERE m.tenant_id = p_tenant AND m.uid = w.uid AND m.status = 'active');
  answers := answers || public.taxguard_diagnostic_answer('DAG03-06', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', e.entry_id::text, 'detail', e.status)), '[]') INTO found FROM public.taxguard_ledger_entries e
    LEFT JOIN (SELECT client_id, entry_id, sum(debit_cents) AS d, sum(credit_cents) AS k FROM public.taxguard_ledger_lines WHERE tenant_id = p_tenant GROUP BY client_id, entry_id) l ON l.client_id = e.client_id AND l.entry_id = e.entry_id
    WHERE e.tenant_id = p_tenant AND e.status IN ('POSTED','PREPARED') AND (l.d = l.k AND l.d = e.total_cents) IS NOT TRUE;
  answers := answers || public.taxguard_diagnostic_answer('DAG05-05', found);
  -- A void invoice keeps its lines but owes nothing, so its figures differ on purpose.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', x.id, 'detail', x.why)), '[]') INTO found FROM (
    SELECT i.id, CASE WHEN i.subtotal <> COALESCE((SELECT sum(l.amount) FROM public.taxguard_invoice_lines l WHERE l.invoice_id = i.id), 0) THEN 'Differs from its lines'
        WHEN i.credits_applied <> COALESCE((SELECT sum(c.amount) FROM public.taxguard_invoice_credits c WHERE c.invoice_id = i.id AND c.status = 'APPLIED'), 0) THEN 'Differs from its credits'
        WHEN i.total <> i.subtotal + i.adjustments + i.tax - i.credits_applied THEN 'Total differs from its parts'
        WHEN i.amount_paid <> COALESCE((SELECT sum(p.amount - p.refunded_amount) FROM public.taxguard_invoice_payments p WHERE p.invoice_id = i.id AND p.status IN ('SETTLED','REFUNDED')), 0) THEN 'Differs from its payments' END AS why
      FROM public.taxguard_invoices i WHERE i.tenant_id = p_tenant AND i.status <> 'VOID') x WHERE x.why IS NOT NULL;
  answers := answers || public.taxguard_diagnostic_answer('DAG05-06', found);
  -- What the bytes were is known from the audit entry of a refused download and from the last comparison of the case. A file
  -- that was restored and compared again is good, and a newer version replaces a damaged one.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', left(x.document_id || ' version ' || x.version, 200), 'detail', x.why)), '[]') INTO found FROM (
    SELECT d.document_id, d.version, CASE WHEN d.hash !~ '^[0-9a-f]{64}$' THEN 'No usable checksum is recorded'
        WHEN EXISTS (SELECT 1 FROM public.taxguard_audit_log a WHERE a.tenant_id = p_tenant AND a.action = 'DOCUMENT_INTEGRITY_FAILED' AND a.metadata->>'documentId' = d.document_id
          AND a.metadata->>'clientId' = d.client_id AND a.metadata->>'version' = d.version::text
          AND NOT EXISTS (SELECT 1 FROM public.taxguard_document_byte_checks b WHERE b.tenant_id = p_tenant AND b.case_id = d.case_id AND b.document_id = d.document_id AND b.version = d.version AND b.outcome = 'MATCHES' AND b.checked_at > a.timestamp)) THEN 'The stored file differed from its upload'
        WHEN (SELECT b.outcome FROM public.taxguard_document_byte_checks b WHERE b.tenant_id = p_tenant AND b.case_id = d.case_id AND b.document_id = d.document_id AND b.version = d.version ORDER BY b.check_no DESC LIMIT 1) = 'UNREADABLE' THEN 'The stored file could not be read' END AS why
      FROM public.taxguard_documents d WHERE d.tenant_id = p_tenant AND d.quarantine_status = 'CLEAN'
        AND NOT EXISTS (SELECT 1 FROM public.taxguard_documents newer WHERE newer.tenant_id = p_tenant AND newer.client_id = d.client_id AND newer.document_id = d.document_id AND newer.version > d.version AND newer.quarantine_status = 'CLEAN')) x WHERE x.why IS NOT NULL;
  answers := answers || public.taxguard_diagnostic_answer('DAG05-07', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', x.case_id, 'detail', x.n || ' stored files were never compared')), '[]') INTO found FROM (
    SELECT c.case_id, (SELECT count(*) FROM public.taxguard_case_file_bytes_now(p_tenant, c.client_id, c.case_id) f WHERE f.outcome IS NULL) AS n FROM public.taxguard_cases c
      WHERE c.tenant_id = p_tenant AND EXISTS (SELECT 1 FROM public.taxguard_case_file_seals s WHERE s.tenant_id = p_tenant AND s.case_id = c.case_id)) x WHERE x.n > 0;
  RETURN answers || public.taxguard_diagnostic_answer('DAG05-08', found);
END $$;

-- As in 20261226160000. Added: the version and the environment of the last measurement.
CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_finding_get(p_tenant text, p_actor text, p_hash text, p_finding uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE f public.taxguard_diagnostic_findings; r public.taxguard_diagnostic_runs;
BEGIN
  PERFORM public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  SELECT * INTO f FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant AND finding_id = p_finding;
  IF NOT FOUND THEN RAISE EXCEPTION 'DIAGNOSTIC_FINDING_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO r FROM public.taxguard_diagnostic_runs WHERE tenant_id = p_tenant AND run_id = f.last_run;
  RETURN jsonb_build_object('findingId', f.finding_id, 'checkId', f.check_id, 'subject', f.subject, 'detail', f.detail, 'severity', f.severity, 'repairClass', f.repair_class, 'state', f.state, 'present', f.present, 'timesReopened', f.times_reopened,
    'firstSeenAt', f.first_seen_at, 'lastSeenAt', f.last_seen_at, 'lastMeasuredAt', f.last_measured_at, 'version', f.version, 'rootCause', f.root_cause, 'recommendation', f.recommendation, 'recommendedBy', f.recommended_by, 'approvedBy', f.approved_by,
    'repairReference', f.repair_reference, 'repairedBy', f.repaired_by, 'testReference', f.test_reference, 'verifiedBy', f.verified_by, 'measuredCommit', r.server_commit,
    'measuredEnvironment', (SELECT e->>'environment' FROM jsonb_array_elements(r.results) e WHERE e->>'checkId' = f.check_id LIMIT 1),
    'events', (SELECT COALESCE(jsonb_agg(jsonb_build_object('action', action, 'from', from_state, 'to', to_state, 'note', note, 'reference', reference, 'actor', actor_uid, 'at', created_at) ORDER BY event_id), '[]')
      FROM (SELECT * FROM public.taxguard_diagnostic_events WHERE tenant_id = p_tenant AND finding_id = p_finding ORDER BY event_id DESC LIMIT 200) e));
END $$;

-- What waits for a decision of a person, counted, and the last steps of findings without their texts.
CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_work(p_tenant text, p_actor text, p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  RETURN jsonb_build_object(
    'waiting', (SELECT jsonb_build_object('corrections', count(*) FILTER (WHERE state = 'RECOMMENDED'), 'verifications', count(*) FILTER (WHERE state = 'TESTED'), 'falseAlarms', count(*) FILTER (WHERE state = 'FALSE_POSITIVE_PROPOSED'))
        FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant)
      || jsonb_build_object('journalEntries', (SELECT count(*) FROM public.taxguard_ledger_entries WHERE tenant_id = p_tenant AND status = 'PREPARED'),
        'invoices', (SELECT count(*) FROM public.taxguard_invoices WHERE tenant_id = p_tenant AND status = 'PENDING_APPROVAL'),
        'credits', (SELECT count(*) FROM public.taxguard_invoice_credits WHERE tenant_id = p_tenant AND status = 'REQUESTED'),
        'documents', (SELECT count(*) FROM public.taxguard_documents WHERE tenant_id = p_tenant AND status = 'PENDING_REVIEW' AND quarantine_status = 'CLEAN'),
        'agentResults', (SELECT count(*) FROM public.ai_workforce_advisories a WHERE a.tenant_id = p_tenant AND NOT EXISTS (SELECT 1 FROM public.ai_workforce_decisions d WHERE d.advisory_id = a.advisory_id))),
    'steps', (SELECT COALESCE(jsonb_agg(jsonb_build_object('findingId', s.finding_id, 'checkId', s.check_id, 'subject', s.subject, 'to', s.to_state, 'reference', s.reference, 'actor', s.actor_uid, 'at', s.created_at) ORDER BY s.event_id DESC), '[]')
      FROM (SELECT e.*, f.check_id, f.subject FROM public.taxguard_diagnostic_events e JOIN public.taxguard_diagnostic_findings f ON f.tenant_id = e.tenant_id AND f.finding_id = e.finding_id
        WHERE e.tenant_id = p_tenant AND e.action = 'MOVED' ORDER BY e.event_id DESC LIMIT 20) s));
END $$;

REVOKE ALL ON FUNCTION public.taxguard_diagnostic_collect_records(text, text, text), public.taxguard_diagnostic_finding_get(text, text, text, uuid), public.taxguard_diagnostic_work(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_diagnostic_collect_records(text, text, text), public.taxguard_diagnostic_finding_get(text, text, text, uuid), public.taxguard_diagnostic_work(text, text, text) TO service_role;
