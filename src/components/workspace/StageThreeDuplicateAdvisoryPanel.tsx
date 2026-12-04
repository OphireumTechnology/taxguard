import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  aiWorkforceService,
  AiWorkforceRequestError,
  workforceErrorMessage,
  inspectA10DecisionBinding,
  hasA10AdvisoryEvidence,
  isWorkforceEvidencePin,
  type ClientA10InspectionItem,
  type ClientWorkforceScope,
} from '../../services/aiWorkforceService';

interface StageThreeDuplicateAdvisoryPanelProps {
  tenantId: string;
  clientId: string;
  caseId: string;
  taxYear: number;
  activeStage: number;
}

const EVIDENCE_SOURCE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DECISIONS = ['ACKNOWLEDGE', 'ESCALATE', 'DISMISS', 'RETURN_FOR_CORRECTION'] as const;

/**
 * Stage Three Staff Panel for A10 (Duplicate/Fraud Indicator Agent — Narrow Byte-Duplicate Pilot).
 *
 * Security & Governance Guarantees:
 * - Equal SHA-256 hashes indicate equal recorded bytes only — never fraud, classification, or verified tax facts.
 * - Never deletes documents or alters tax records.
 * - Live decision button stays disabled/unavailable while A10's production reviewer role awaits owner approval.
 * - Flags stale evidence whenever document version, release status, or quarantine state changes.
 */
export const StageThreeDuplicateAdvisoryPanel: React.FC<StageThreeDuplicateAdvisoryPanelProps> = props => (
  <ScopedDuplicateAdvisories key={JSON.stringify([props.tenantId, props.clientId, props.caseId, props.taxYear, props.activeStage])} {...props} />
);

const MIN_RATIONALE_LENGTH = 10;
const MAX_RATIONALE_LENGTH = 2000;

function validRationale(value: string) {
  return value.length >= MIN_RATIONALE_LENGTH && value.length <= MAX_RATIONALE_LENGTH;
}

const ScopedDuplicateAdvisories: React.FC<StageThreeDuplicateAdvisoryPanelProps> = ({
  tenantId,
  clientId,
  caseId,
  taxYear,
  activeStage,
}) => {
  const [sourceIdsInput, setSourceIdsInput] = useState('');
  const [items, setItems] = useState<ClientA10InspectionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [selectedDecision, setSelectedDecision] = useState<Record<string, string>>({});

  const scope: ClientWorkforceScope = {
    tenant_id: tenantId,
    client_id: clientId,
    tax_case_id: caseId,
    tax_year: taxYear,
  };

  const latestRead = useRef(0);
  const [readSucceeded, setReadSucceeded] = useState(false);
  const loadAdvisories = useCallback(async () => {
    if (!tenantId || !clientId || !caseId) return;
    const read = ++latestRead.current;
    setItems([]);
    setReadSucceeded(false);
    setReadError(null);
    setLoading(true);
    try {
      const res = await aiWorkforceService.listA10CaseAdvisories(scope);
      if (read !== latestRead.current) return;
      setItems(res.items);
      setReadSucceeded(true);
    } catch (error) {
      if (read === latestRead.current) setReadError(workforceErrorMessage(error));
    } finally {
      if (read === latestRead.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, clientId, caseId, taxYear]);

  useEffect(() => {
    void loadAdvisories();
  }, [loadAdvisories]);

  const handleRunDuplicateCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || activeStage !== 3) return;
    const ids = sourceIdsInput
      .split(/[\s,]+/)
      .map(s => s.trim())
      .filter(Boolean);
    if (ids.length === 0 || ids.length > 10) {
      setNotice({ error: true, text: 'Enter between 1 and 10 authorized clean evidence source UUIDs.' });
      return;
    }

    if (ids.some(id => !EVIDENCE_SOURCE_UUID.test(id))) {
      setNotice({ error: true, text: 'Each evidence source ID must be a valid UUID.' });
      return;
    }
    const selectedSourceIds = ids.map(id => id.toLowerCase());
    const selectedSources = new Set(selectedSourceIds);
    if (selectedSources.size !== ids.length) {
      setNotice({ error: true, text: 'Enter each evidence source ID only once.' });
      return;
    }

    setBusy(true);
    setNotice(null);
    let submittedJobId: string | undefined;
    try {
      const submitted = await aiWorkforceService.submitA10Job({
        request_id: `a10-${crypto.randomUUID()}`,
        scope,
        evidence_source_ids: selectedSourceIds,
      });
      submittedJobId = submitted.job.job_id;
      const processed = await aiWorkforceService.processA10Job(submitted.job.job_id, tenantId);
      const advisory = processed?.advisory;
      if (processed?.job?.status !== 'COMPLETED' || processed.job.job_id !== submitted.job.job_id ||
          !advisory?.advisory_id || advisory.advisory_id !== processed.job.advisory_id ||
          advisory.job_id !== processed.job.job_id || advisory.agent_id !== 'A10' ||
          advisory.workflow_stage !== 3 || advisory.scope?.tenant_id !== tenantId ||
          advisory.scope.client_id !== clientId || advisory.scope.tax_case_id !== caseId ||
          advisory.scope.tax_year !== taxYear || !hasA10AdvisoryEvidence(advisory) ||
          advisory.evidence_fingerprint !== submitted.job.metadata_payload?.evidence_fingerprint ||
          advisory.evidence_fingerprint !== processed.job.metadata_payload?.evidence_fingerprint ||
          advisory.evidence_pins.length !== selectedSources.size ||
          !advisory.evidence_pins.every(pin => selectedSources.has(pin.source_id))) {
        setNotice({ error: true, text: `The server did not confirm the result for A10 job ${submittedJobId}. Check the refreshed advisories before retrying.` });
        await loadAdvisories();
        return;
      }
      const resultMessage = submitted.job.status === 'COMPLETED'
        ? 'Loaded the existing A10 advisory.'
        : submitted.job.status === 'FAILED'
          ? 'A10 retry completed.'
          : 'A10 duplicate check completed.';
      setNotice({
        error: false,
        text: `${resultMessage} Review advisory ${advisory.advisory_id} and its pinned evidence.`,
      });
      await loadAdvisories();
    } catch (error) {
      const message = workforceErrorMessage(error);
      setNotice({
        error: true,
        text: submittedJobId ? `${message} A10 job ID: ${submittedJobId}.` : message,
      });
      if (!(error instanceof AiWorkforceRequestError) || error.status >= 500 ||
          error.code === 'WORKFORCE_JOB_ALREADY_FINAL' || error.code === 'STALE_EVIDENCE_CONFLICT') {
        await loadAdvisories();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRecordDecision = async (item: ClientA10InspectionItem) => {
    if (busy || activeStage !== 3 || item.decisions.length || item.stale_evidence || !item.live_decision_available) return;
    const advisoryId = item.advisory.advisory_id;
    const decision = selectedDecision[advisoryId];
    if (!DECISIONS.some(option => option === decision && item.advisory.permitted_decisions.includes(option))) return;
    const rationale = (rationales[advisoryId] ?? '').trim();
    if (!validRationale(rationale)) {
      setNotice({ error: true, text: 'Enter a review rationale of 10 to 2,000 characters.' });
      return;
    }

    const clearDraft = () => {
      setSelectedDecision(prev => ({ ...prev, [advisoryId]: '' }));
      setRationales(prev => ({ ...prev, [advisoryId]: '' }));
    };

    setBusy(true);
    setNotice(null);
    try {
      const receipt = await aiWorkforceService.recordDecision(advisoryId, {
        request_id: `a10-dec-${crypto.randomUUID()}`,
        agent_id: 'A10',
        scope,
        expected_evidence_fingerprint: item.advisory.evidence_fingerprint,
        decision,
        rationale,
      });
      const recorded = receipt?.decision;
      const matched = typeof recorded?.decision_id === 'string' && recorded.decision_id.length > 0 &&
        recorded.decision === decision &&
        recorded.rationale === rationale &&
        inspectA10DecisionBinding(item.advisory, recorded) === 'MATCH';
      setNotice(matched
        ? { error: false, text: `Recorded human decision (${decision}). Decision ID ${recorded.decision_id}.` }
        : { error: true, text: 'The server response did not confirm the submitted decision and its evidence. Inspect the refreshed advisory before retrying.' });
      if (matched) clearDraft();
      await loadAdvisories();
    } catch (error) {
      if (!(error instanceof AiWorkforceRequestError) || error.status >= 500) {
        setNotice({
          error: true,
          text: 'The save could not be confirmed. Check the refreshed advisory for a recorded decision before retrying.',
        });
        await loadAdvisories();
        return;
      }
      setNotice({ error: true, text: workforceErrorMessage(error) });
      const evidenceConflict = error.status === 409 &&
        (error.code === 'CONCURRENT_DECISION_CONFLICT' || error.code === 'STALE_EVIDENCE_CONFLICT');
      if (evidenceConflict) clearDraft();
      // A rejection may reflect a changed assignment, role, stage, or decision gate.
      await loadAdvisories();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="stage-three-a10-heading"
      data-testid="stage-three-a10-panel"
      className="mt-4 rounded-xl border border-slate-700/80 bg-[#071A2E]/90 p-4 text-xs text-slate-200 space-y-3"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 id="stage-three-a10-heading" className="text-sm font-bold text-[#D4A843]">
            Stage Three · A10 Duplicate Document Advisory (Pilot)
          </h4>
          <p className="text-slate-300">
            Narrow exact SHA-256 byte comparison only (OV-01). Equal hashes indicate equal recorded bytes, never fraud, classification, or verified tax facts. Documents are never deleted or altered.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAdvisories()}
          disabled={loading || busy}
          className="rounded-lg border border-slate-600 px-2.5 py-1 text-slate-200 hover:border-[#D4A843]"
        >
          {loading ? 'Refreshing…' : 'Refresh advisories'}
        </button>
      </header>

      {activeStage !== 3 && (
        <p role="note" className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-2 text-amber-200">
          Case is currently in Stage {activeStage}. A10 submissions and decisions require Stage Three. Existing advisories remain visible below.
        </p>
      )}

      {notice && (
        <p
          role={notice.error ? 'alert' : 'status'}
          className={`rounded-lg border p-2 ${
            notice.error
              ? 'border-red-500/40 bg-red-950/30 text-red-200'
              : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
          }`}
        >
          {notice.text}
        </p>
      )}

      {readError && (
        <p role="alert" className="rounded-lg border border-red-500/40 bg-red-950/30 p-2 text-red-200">
          Could not refresh advisories. {readError}
        </p>
      )}

      <form onSubmit={handleRunDuplicateCheck} className="space-y-2">
        <label className="block space-y-1">
          <span className="text-slate-300 font-medium">
            Authorized clean evidence source IDs (1–10 UUIDs, comma or newline separated)
          </span>
          <textarea
            rows={2}
            value={sourceIdsInput}
            onChange={e => setSourceIdsInput(e.target.value)}
            placeholder="Paste 1–10 verified RELEASED/VERIFIED CLEAN evidence source UUIDs for this case"
            className="w-full rounded-lg border border-slate-600 bg-[#06182B] p-2 font-mono text-xs text-white"
          />
        </label>
        <button
          type="submit"
          disabled={busy || activeStage !== 3}
          className="rounded-lg bg-[#D4A843] px-3 py-1.5 font-bold text-[#06182B] disabled:opacity-50"
        >
          {busy ? 'Running Stage Three Check…' : 'Run A10 Byte-Duplicate Check'}
        </button>
      </form>

      <div className="space-y-2">
        {items.length === 0 && readSucceeded && (
          <p className="text-slate-400">No A10 duplicate advisories recorded for this case yet.</p>
        )}
        {items.map(item => {
          const adv = item.advisory;
          if (!hasA10AdvisoryEvidence(adv)) {
            return (
              <p key={adv.advisory_id} role="alert" className="rounded border border-amber-500/50 p-2">
                Advisory {adv.advisory_id.slice(0, 8)} has invalid pinned evidence. Refresh the advisory before reviewing it.
              </p>
            );
          }
          const recordedDecision = item.decisions[0];
          const decisionBinding = recordedDecision && inspectA10DecisionBinding(adv, recordedDecision);
          const options = DECISIONS.filter(option => adv.permitted_decisions.includes(option));
          const disposition = options.find(option => option === selectedDecision[adv.advisory_id]) ?? '';
          const decisionFieldsDisabled =
            busy || activeStage !== 3 || item.stale_evidence || !item.live_decision_available;
          const decisionDisabled =
            decisionFieldsDisabled ||
            Boolean(recordedDecision) ||
            !disposition ||
            !validRationale((rationales[adv.advisory_id] ?? '').trim());

          return (
            <article
              key={adv.advisory_id}
              className="rounded-lg border border-slate-700 bg-[#0A223D]/70 p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[#D4A843] font-semibold">
                  Advisory {adv.advisory_id.slice(0, 8)} · {adv.status}
                </span>
                <span className="text-slate-400">
                  Fingerprint {adv.evidence_fingerprint.slice(0, 12)}… · {adv.evidence_pins.length} pinned doc(s)
                </span>
              </div>
              <p className="text-white">{adv.summary}</p>

              <details className="rounded border border-slate-700 p-2">
                <summary>Inspect pinned evidence</summary>
                {adv.job_id && <p className="break-all">Job ID {adv.job_id}</p>}
                {typeof adv.structured_data?.replaced_job_id === 'string' && (
                  <p className="break-all">Replaces job {adv.structured_data.replaced_job_id}</p>
                )}
                <p className="break-all">Advisory ID {adv.advisory_id}</p>
                {typeof adv.structured_data?.submission_request_id === 'string' && (
                  <p className="break-all">Original request ID: {adv.structured_data.submission_request_id}</p>
                )}
                <p className="break-all">Evidence fingerprint: {adv.evidence_fingerprint}</p>
                <ul className="space-y-2">
                  {adv.evidence_pins.map(pin => (
                    <li key={pin.source_id} className="break-all">
                      <p>Document {pin.document_record_id} · Version {pin.document_version}</p>
                      <p>Source {pin.source_id}</p>
                      <p>SHA-256 {pin.source_hash}</p>
                    </li>
                  ))}
                </ul>
              </details>

              {item.stale_evidence && (
                <p role="alert" className="rounded border border-amber-500/50 bg-amber-950/40 p-2 text-amber-200">
                  {item.stale_reason === 'WORKFORCE_EVIDENCE_METADATA_AMBIGUOUS'
                    ? workforceErrorMessage(new AiWorkforceRequestError(409, item.stale_reason))
                    : `Stale evidence detected (${item.stale_reason}). Re-run A10 on current document versions before recording any decision.`}
                </p>
              )}

              {!item.live_decision_available && (!recordedDecision ||
                item.live_decision_block_reason === 'WORKFORCE_DECISION_BINDING_MISMATCH') && (
                <p role="note" className="rounded border border-slate-600 bg-slate-900/60 p-2 text-slate-300">
                  {item.live_decision_block_reason === 'WORKFORCE_KILL_SWITCH_ACTIVE'
                    ? 'A10 review decisions are paused. You can still inspect the pinned evidence.'
                    : item.live_decision_block_reason === 'WORKFORCE_DECISION_BINDING_MISMATCH'
                      ? 'A saved decision could not be verified. Ask the case administrator to reconcile the review record.'
                      : item.live_decision_block_reason === 'WORKFORCE_DECISION_HISTORY_CONFLICT'
                        ? 'Multiple saved decisions match this advisory. Ask the case administrator to reconcile the review record.'
                        : `Decision unavailable (${item.live_decision_block_reason}).`}
                </p>
              )}

              {recordedDecision ? (
                <div className="rounded border border-emerald-500/40 bg-emerald-950/20 p-2 text-emerald-200">
                  <strong>Human decision recorded:</strong> {recordedDecision.decision} by {recordedDecision.reviewer_uid} ({recordedDecision.reviewer_role}) — {recordedDecision.rationale}
                  <p className="break-all">Decision ID {recordedDecision.decision_id}</p>
                  {recordedDecision.synthetic_staging_gate_used === true && (
                    <p>Recorded using the synthetic staging review gate.</p>
                  )}
                  <p>Recorded <time dateTime={recordedDecision.recorded_at}>{recordedDecision.recorded_at}</time></p>
                  {recordedDecision.bound_evidence_fingerprint && (
                    <p className="break-all">Reviewed evidence fingerprint {recordedDecision.bound_evidence_fingerprint}</p>
                  )}
                  {Array.isArray(recordedDecision.bound_evidence_versions) &&
                    recordedDecision.bound_evidence_versions.length > 0 &&
                    recordedDecision.bound_evidence_versions.every(isWorkforceEvidencePin) && (
                    <details>
                      <summary>Evidence versions bound to this decision</summary>
                      <ul className="space-y-2">
                        {recordedDecision.bound_evidence_versions.map(pin => (
                          <li key={pin.source_id} className="break-all">
                            <p>Document {pin.document_record_id} · Version {pin.document_version}</p>
                            <p>Source {pin.source_id}</p>
                            <p>SHA-256 {pin.source_hash}</p>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {decisionBinding === 'MATCH' && (
                    <p>
                      Decision evidence matches the advisory’s pinned document versions.
                      {item.stale_evidence && ' Those versions differ from the current case evidence.'}
                    </p>
                  )}
                  {decisionBinding === 'INCOMPLETE' && (
                    <p role="note">This decision record has incomplete evidence binding. Verify the reviewed document versions before using it for acceptance.</p>
                  )}
                  {decisionBinding === 'MISMATCH' && (
                    <p role="alert">The recorded decision evidence differs from the advisory. Resolve the discrepancy before using this decision for acceptance.</p>
                  )}
                  {recordedDecision.synthetic_staging_gate_used && <p>Recorded under the synthetic staging gate.</p>}
                </div>
              ) : (
                <div className="flex flex-col gap-2 pt-1">
                  <div className="flex flex-wrap gap-2">
                    <label className="flex items-center gap-1.5">
                      <span>Disposition</span>
                      <select
                        value={disposition}
                        onChange={e => setSelectedDecision(prev => ({ ...prev, [adv.advisory_id]: e.target.value }))}
                        disabled={decisionFieldsDisabled}
                        className="rounded border border-slate-600 bg-[#06182B] px-2 py-1 text-white"
                      >
                        <option value="" disabled>Select a disposition</option>
                        {options.map(d => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                    </label>
                    <input
                      type="text"
                      value={rationales[adv.advisory_id] ?? ''}
                      onChange={e => setRationales(prev => ({ ...prev, [adv.advisory_id]: e.target.value }))}
                      disabled={decisionFieldsDisabled}
                      maxLength={MAX_RATIONALE_LENGTH}
                      aria-label="Independent reviewer rationale"
                      placeholder="Review rationale (10 to 2,000 characters)"
                      className="flex-1 min-w-[220px] rounded border border-slate-600 bg-[#06182B] px-2 py-1 text-white"
                    />
                    <button
                      type="button"
                      disabled={decisionDisabled}
                      onClick={() => void handleRecordDecision(item)}
                      className="rounded-lg border border-[#D4A843] px-3 py-1 font-semibold text-[#D4A843] disabled:opacity-40"
                    >
                      Record Human Decision
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
