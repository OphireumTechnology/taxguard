import { unmatchedA10Records } from '../../shared/unmatchedA10Records';
import { prepareA10Rationale } from '../../shared/a10ReviewHistory';
import { formatA10ReviewTime } from '../../shared/a10ReviewTime';
import { CaseDocumentChoices } from './CaseDocumentChoices';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  aiWorkforceService,
  createA10DecisionRequests,
  createA10ProcessingGuard,
  retainA10Drafts,
  lostA10Access,
  shouldRecheckA10Decision,
  a10DraftKey,
  selectedA10Disposition,
  uniqueA10ReviewHistory,
  verifiedA10ReviewSnapshot,
  matchesA10RequestId,
  confirmedA10Advisory,
  matchesA10Completion,
  a10SubmissionError,
  AiWorkforceRequestError,
  workforceErrorMessage,
  parseA10EvidenceSelection,
  matchesA10DecisionReceipt,
  matchesA10AdvisoryEvidence,
  verifiedA10GroupCount,
  verifiedA10Groups,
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

const MAX_RATIONALE_LENGTH = 2000;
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
  <ScopedDuplicateAdvisoryPanel
    key={JSON.stringify([props.tenantId, props.clientId, props.caseId, props.taxYear])}
    {...props}
  />
);

const ScopedDuplicateAdvisoryPanel: React.FC<StageThreeDuplicateAdvisoryPanelProps> = ({
  tenantId,
  clientId,
  caseId,
  taxYear,
  activeStage,
}) => {
  const [sourceIdsInput, setSourceIdsInput] = useState('');
  const [items, setItems] = useState<ClientA10InspectionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [advisoryReadError, setAdvisoryReadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [decisionRequests] = useState(() => createA10DecisionRequests());
  const [processingGuard] = useState(() => createA10ProcessingGuard());
  React.useLayoutEffect(() => () => processingGuard.invalidate(), [processingGuard, activeStage]);
  const actionInFlight = useRef(false);
  const pendingSubmission = useRef<{ selection: string; requestId: string } | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [selectedDecision, setSelectedDecision] = useState<Record<string, string>>({});

  const scope: ClientWorkforceScope = {
    tenant_id: tenantId,
    client_id: clientId,
    tax_case_id: caseId,
    tax_year: taxYear,
  };

  const advisoryRead = useRef(0);
  const resetLostAccess = useCallback((error: unknown) => {
    if (!lostA10Access(error)) return false;
    processingGuard.invalidate();
    advisoryRead.current++;
    pendingSubmission.current = null;
    decisionRequests.retainSnapshots(new Map());
    setSourceIdsInput('');
    setItems([]);
    setSelectedDecision({});
    setRationales({});
    setLoading(false);
    setNotice(null);
    setAdvisoryReadError('Review access changed. Refresh under the authorized account before continuing.');
    return true;
  }, [decisionRequests, processingGuard]);

  const loadAdvisories = useCallback(async () => {
    const read = ++advisoryRead.current;
    setItems([]);
    setAdvisoryReadError(null);
    const hasScope = Boolean(tenantId && clientId && caseId);
    setLoading(hasScope);
    if (!hasScope) return;
    try {
      const res = await aiWorkforceService.listA10CaseAdvisories({
        tenant_id: tenantId, client_id: clientId, tax_case_id: caseId, tax_year: taxYear,
      });
      if (!Array.isArray(res?.items) || !uniqueA10ReviewHistory(res.items) || res.items.some(item => {
        const advisory = item?.advisory;
        return advisory?.agent_id !== 'A10' || advisory.workflow_stage !== 3 ||
          advisory.scope?.tenant_id !== tenantId || advisory.scope.client_id !== clientId ||
          advisory.scope.tax_case_id !== caseId || advisory.scope.tax_year !== taxYear ||
          typeof advisory.advisory_id !== 'string' || !advisory.advisory_id.trim() ||
          typeof advisory.evidence_fingerprint !== 'string' ||
          (item.stale_evidence ? item.live_decision_available :
            !/^[a-f0-9]{64}$/.test(advisory.evidence_fingerprint) || verifiedA10GroupCount(advisory) === null) ||
          typeof advisory.summary !== 'string' ||
          !Array.isArray(advisory.evidence_pins) || !Array.isArray(advisory.permitted_decisions) ||
          typeof item.stale_evidence !== 'boolean' || typeof item.live_decision_available !== 'boolean' ||
          (item.live_decision_available && (advisory.required_reviewer_role !== 'PENDING_OWNER_APPROVAL' ||
            item.live_decision_block_reason !== null)) ||
          !Array.isArray(item.decisions) || item.decisions.length > 1 ||
          (item.live_decision_available && item.decisions.length > 0) || item.decisions.some(decision =>
            typeof decision?.decision !== 'string' || !matchesA10DecisionReceipt(decision, {
              ...advisory.scope, advisory, advisory_id: advisory.advisory_id, decision: decision.decision,
              evidence_fingerprint: advisory.evidence_fingerprint,
            }));
      })) {
        throw new Error('The advisory response could not be verified for this case.');
      }
      if (read === advisoryRead.current) {
        // Only the latest verified response can retire drafts. Keep retry IDs
        // during a temporary review block on an otherwise unchanged snapshot.
        const current = new Map<string, string>();
        const editable = new Set<string>();
        for (const item of res.items) {
          if (item.decisions.length || item.stale_evidence) continue;
          const key = a10DraftKey(item.advisory);
          current.set(item.advisory.advisory_id, key);
          if (item.live_decision_available) editable.add(key);
        }
        decisionRequests.retainSnapshots(current);
        setRationales(prev => retainA10Drafts(prev, editable));
        setSelectedDecision(prev => retainA10Drafts(prev, editable));
        setItems(res.items);
        return res.items;
      }
    } catch (error) {
      if (read === advisoryRead.current && !resetLostAccess(error)) setAdvisoryReadError(workforceErrorMessage(error));
    } finally {
      if (read === advisoryRead.current) setLoading(false);
    }
  }, [tenantId, clientId, caseId, taxYear, decisionRequests, resetLostAccess]);

  useEffect(() => {
    void loadAdvisories();
    return () => { advisoryRead.current++; };
  }, [loadAdvisories, activeStage]);

  const handleRunDuplicateCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionInFlight.current || activeStage !== 3) return;
    const ids = parseA10EvidenceSelection(sourceIdsInput);
    if (!ids) {
      setNotice({ error: true, text: 'Enter 1 to 10 distinct authorized evidence source UUIDs.' });
      return;
    }

    const selection = [...ids].sort().join(',');
    if (pendingSubmission.current?.selection !== selection) {
      pendingSubmission.current = { selection, requestId: `a10-${crypto.randomUUID()}` };
    }
    const { requestId } = pendingSubmission.current;
    const isCurrent = processingGuard.checkpoint();
    const processIfCurrent = processingGuard.capture();
    actionInFlight.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const submitted = await aiWorkforceService.submitA10Job({
        request_id: requestId,
        scope,
        evidence_source_ids: ids,
      });
      if (!isCurrent()) return;
      const job = submitted?.job;
      if (typeof job?.job_id !== 'string' || !job.job_id.trim() ||
          job.agent_id !== 'A10' || job.workflow_stage !== 3 ||
          job.tenant_id !== tenantId || job.client_id !== clientId ||
          job.tax_case_id !== caseId || job.tax_year !== taxYear) {
        throw new AiWorkforceRequestError(503, 'A10_PROCESSING_UNCONFIRMED');
      }
      const submissionError = a10SubmissionError(job, submitted.created);
      if (submissionError) {
        throw new AiWorkforceRequestError(submissionError === 'A10_PROCESSING_UNCONFIRMED' ? 503 : 409, submissionError);
      }
      const outcome = await processIfCurrent(async () => ({
        processed: await aiWorkforceService.processA10Job(job.job_id, tenantId),
      }));
      if (!outcome) return;
      const { processed } = outcome;
      const advisory = processed?.advisory;
      if (!processed || !matchesA10Completion(job, processed.job, processed.replayed) || !advisory?.advisory_id ||
          advisory.advisory_id !== processed.job.advisory_id || advisory.job_id !== job.job_id ||
          advisory.agent_id !== 'A10' || advisory.workflow_stage !== 3 ||
          !matchesA10AdvisoryEvidence(advisory, ids) ||
          advisory.scope?.tenant_id !== tenantId || advisory.scope.client_id !== clientId ||
          advisory.scope.tax_case_id !== caseId || advisory.scope.tax_year !== taxYear) {
        throw new AiWorkforceRequestError(503, 'A10_PROCESSING_UNCONFIRMED');
      }
      const latest = await loadAdvisories();
      if (!isCurrent()) return;
      if (!confirmedA10Advisory(latest, advisory)) {
        setNotice({ error: true, text: 'The completed duplicate check could not be verified. Refresh or retry the same selection.' });
        return;
      }
      pendingSubmission.current = null;
      setNotice({
        error: false,
        text: processed.replayed
          ? 'Showing the completed A10 advisory for the current evidence versions.'
          : 'Stage Three A10 byte-duplicate advisory generated (advisory only; no documents altered).',
      });
    } catch (error) {
      if (resetLostAccess(error) || !isCurrent()) return;
      if (!(error instanceof AiWorkforceRequestError) ||
          error.status >= 500 || error.code === 'A10_PROCESSING_UNCONFIRMED') {
        await loadAdvisories();
        if (!isCurrent()) return;
        setNotice({
          error: true,
          text: 'The duplicate check could not be confirmed. Check the advisory list before retrying the same evidence selection.',
        });
        return;
      }
      if (error.code !== 'WORKFORCE_JOB_CLAIM_CONFLICT') pendingSubmission.current = null;
      if (['WORKFORCE_EVIDENCE_SUPERSEDED', 'STALE_EVIDENCE_CONFLICT', 'WORKFORCE_JOB_CLAIM_CONFLICT'].includes(error.code)) {
        await loadAdvisories();
        if (!isCurrent()) return;
      }
      setNotice({ error: true, text: workforceErrorMessage(error) });
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  };

  const handleRecordDecision = async (item: ClientA10InspectionItem) => {
    if (actionInFlight.current || activeStage !== 3) return;
    if (item.stale_evidence || !item.live_decision_available || item.decisions.length !== 0) return;
    const advisoryId = item.advisory.advisory_id;
    const options = DECISIONS.filter(option => item.advisory.permitted_decisions.includes(option));
    const draftKey = a10DraftKey(item.advisory);
    const decision = selectedA10Disposition(options, selectedDecision[draftKey]);
    if (!decision) return;
    const rationale = prepareA10Rationale(rationales[draftKey]);
    if (rationale === null) {
      setNotice({ error: true, text: 'Enter 10 to 2,000 readable characters including a letter or number.' });
      return;
    }

    actionInFlight.current = true;
    setBusy(true);
    setNotice(null);
    const isCurrent = processingGuard.checkpoint();
    let requestId = '';
    try {
      requestId = decisionRequests.requestId(advisoryId, draftKey, decision, rationale);
      const confirmation = await aiWorkforceService.recordDecision(advisoryId, {
        request_id: requestId,
        agent_id: 'A10',
        scope,
        expected_evidence_fingerprint: item.advisory.evidence_fingerprint,
        decision,
        rationale,
      });
      if (!isCurrent()) return;
      if (!await matchesA10RequestId(tenantId, advisoryId, requestId, confirmation?.decision) ||
          !matchesA10DecisionReceipt(confirmation?.decision, {
        ...scope, advisory: item.advisory, advisory_id: advisoryId, decision, rationale, evidence_fingerprint: item.advisory.evidence_fingerprint,
      })) {
        throw new AiWorkforceRequestError(503, 'WORKFORCE_DECISION_UNCONFIRMED');
      }
      if (!isCurrent()) return;
      const reread = verifiedA10ReviewSnapshot(await loadAdvisories(), item.advisory, confirmation.decision);
      if (!isCurrent()) return;
      if (!matchesA10DecisionReceipt(reread, {
        ...scope, advisory: item.advisory, advisory_id: advisoryId, decision, rationale, evidence_fingerprint: item.advisory.evidence_fingerprint,
      })) {
        setNotice({ error: true, text: 'The saved review could not be verified. Refresh the advisory before retrying.' });
        return;
      }
      setNotice({ error: false, text: `Synthetic staging review (${decision}) verified. Production approval remains pending.` });
      decisionRequests.clear(advisoryId);
      setRationales(prev => ({ ...prev, [draftKey]: '' }));
    } catch (error) {
      if (resetLostAccess(error) || !isCurrent()) return;
      if (shouldRecheckA10Decision(error, requestId)) {
        const refreshed = await loadAdvisories();
        if (!isCurrent()) return;
        const saved = verifiedA10ReviewSnapshot(refreshed, item.advisory);
        if (await matchesA10RequestId(tenantId, advisoryId, requestId, saved) &&
            matchesA10DecisionReceipt(saved, {
          ...scope, advisory: item.advisory, advisory_id: advisoryId, decision, rationale, evidence_fingerprint: item.advisory.evidence_fingerprint,
        })) {
          if (!isCurrent()) return;
          setNotice({ error: false, text: 'The saved synthetic staging review matches this disposition, rationale and evidence version.' });
          decisionRequests.clear(advisoryId);
          setRationales(prev => ({ ...prev, [draftKey]: '' }));
          return;
        }
        if (!isCurrent()) return;
        if (error instanceof AiWorkforceRequestError &&
            (error.code === 'CONCURRENT_DECISION_CONFLICT' || error.code === 'WORKFORCE_EVIDENCE_UNAVAILABLE')) {
          setNotice({ error: true, text: workforceErrorMessage(error) });
          return;
        }
        setNotice({
          error: true,
          text: 'The decision could not be confirmed. Check the saved decision before retrying.',
        });
        return;
      }
      if (error instanceof AiWorkforceRequestError && error.code === 'STALE_EVIDENCE_CONFLICT') {
        decisionRequests.clear(advisoryId);
        await loadAdvisories();
        if (!isCurrent()) return;
      }
      setNotice({ error: true, text: workforceErrorMessage(error) });
    } finally {
      actionInFlight.current = false;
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
          disabled={loading}
          className="rounded-lg border border-slate-600 px-2.5 py-1 text-slate-200 hover:border-[#D4A843]"
        >
          {loading ? 'Refreshing…' : 'Refresh advisories'}
        </button>
      </header>

      {activeStage !== 3 && (
        <p role="note" className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-2 text-amber-200">
          Case is currently in Stage {activeStage}. A10 submissions and review decisions require Stage Three. Existing case advisories remain visible below.
        </p>
      )}

      {advisoryReadError && (
        <p role="alert" className="text-rose-300">
          Could not refresh case advisories. {advisoryReadError}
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

      <form onSubmit={handleRunDuplicateCheck} className="space-y-2">
        <CaseDocumentChoices scope={scope} value={sourceIdsInput} onChange={setSourceIdsInput} max={10} disabled={busy} />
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
        {items.length === 0 && !loading && !advisoryReadError && (
          <p className="text-slate-400">No A10 duplicate advisories recorded for this case yet.</p>
        )}
        {items.map(item => {
          const adv = item.advisory;
          const draftKey = a10DraftKey(adv);
          const groups = item.stale_evidence ? null : verifiedA10Groups(adv);
          const unmatched = groups === null ? [] : unmatchedA10Records(adv.evidence_pins);
          const submissionFingerprint = adv.structured_data?.submission_request_fingerprint;
          const options = DECISIONS.filter(option => adv.permitted_decisions.includes(option));
          const alreadyDecided = item.decisions.length > 0;
          const choice = selectedA10Disposition(options, selectedDecision[draftKey]);
          const draft = rationales[draftKey] ?? '';
          const invalidDraft = prepareA10Rationale(draft) === null;
          const decisionDisabled =
            busy || activeStage !== 3 || groups === null ||
            alreadyDecided ||
            !choice ||
            item.stale_evidence ||
            !item.live_decision_available ||
            invalidDraft;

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
                  Fingerprint {adv.evidence_fingerprint.slice(0, 12)}… · {adv.evidence_pins.length} pinned source(s)
                </span>
              </div>
              <p className="text-white">{groups === null ? 'Duplicate findings unavailable until evidence is refreshed.' :
                `${groups.length} exact byte-duplicate group(s) covering ${groups.reduce((sum, group) => sum + group.length, 0)} of ${new Set(adv.evidence_pins.map(pin => pin.document_record_id.toLowerCase())).size} distinct documents. Additional records beyond one per group: ${groups.reduce((sum, group) => sum + group.length - 1, 0)}. Fraud is not assessed. Human review required.`}</p>
              {unmatched.length > 0 && (
                <details className="rounded border border-slate-700 p-2">
                  <summary className="cursor-pointer text-slate-200">
                    No exact match in this selection ({unmatched.length} distinct documents)
                  </summary>
                  <ul className="mt-2 space-y-2">
                    {unmatched.map(record => (
                      <li key={record.id} className="break-all text-slate-200">
                        Document <code>{record.id}</code> · Version {record.version}
                        {record.sources.map(source => (
                          <div key={source} className="text-slate-300">Source <code>{source}</code></div>
                        ))}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {!!groups?.length && (
                <section aria-label="Matching document groups" className="space-y-2">
                  {groups.map((records, index) => (
                    <details key={records.map(record => record.id).join(',')} className="rounded border border-slate-700 p-2">
                      <summary className="cursor-pointer text-slate-200">
                        Match {index + 1} · {records.length} distinct documents
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {records.map(record => (
                          <li key={record.id} className="break-all text-slate-200">
                            Document <code>{record.id}</code> · Version {record.version}
                            {record.sources.map(source => (
                              <div key={source} className="text-slate-300">Source <code>{source}</code></div>
                            ))}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </section>
              )}
              {typeof submissionFingerprint === 'string' && /^[0-9a-f]{64}$/.test(submissionFingerprint) && (
                <details className="text-slate-400">
                  <summary className="cursor-pointer">Submission reference</summary>
                  <code className="break-all">{submissionFingerprint}</code>
                </details>
              )}

              {item.stale_evidence && (
                <p role="alert" className="rounded border border-amber-500/50 bg-amber-950/40 p-2 text-amber-200">
                  {item.stale_reason === 'WORKFORCE_EVIDENCE_UNAVAILABLE'
                    ? 'Evidence verification is temporarily unavailable. Refresh advisories before reviewing.'
                    : `Stale evidence detected (${item.stale_reason}). Re-run A10 on current document versions before recording any decision.`}
                </p>
              )}

              {!item.live_decision_available &&
                item.live_decision_block_reason !== 'CONCURRENT_DECISION_CONFLICT' && (
                <p role="note" className="rounded border border-slate-600 bg-slate-900/60 p-2 text-slate-300">
                  {item.live_decision_block_reason === 'WORKFORCE_DECISION_HISTORY_CONFLICT' ||
                   item.live_decision_block_reason === 'WORKFORCE_DECISION_BINDING_MISMATCH'
                    ? 'Saved decision history needs reconciliation by the case administrator.'
                    : item.live_decision_block_reason === 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL'
                      ? 'A10 production review awaits owner approval.'
                      : `Decision unavailable (${item.live_decision_block_reason}).`}
                </p>
              )}

              {alreadyDecided ? (
                <div className="rounded border border-emerald-500/40 bg-emerald-950/20 p-2 text-emerald-200">
                  <strong>Synthetic staging review</strong>
                  <div>Production approval remains pending.</div>
                  <time dateTime={item.decisions[0].recorded_at}>{formatA10ReviewTime(item.decisions[0].recorded_at)}</time>
                  <div className="break-all">Decision ID <code>{item.decisions[0].decision_id}</code></div> {item.decisions[0].decision} by {item.decisions[0].reviewer_uid} ({item.decisions[0].reviewer_role}) — {item.decisions[0].rationale}
                </div>
              ) : (
                <div className="flex flex-col gap-2 pt-1">
                  <div className="flex flex-wrap gap-2">
                    <label className="flex items-center gap-1.5">
                      <span>Disposition</span>
                      <select
                        value={choice ?? ''}
                        onChange={e => setSelectedDecision(prev => ({ ...prev, [draftKey]: e.target.value }))}
                        disabled={busy || !item.live_decision_available || item.stale_evidence}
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
                      maxLength={MAX_RATIONALE_LENGTH}
                      value={draft}
                      aria-label="Independent reviewer rationale"
                      aria-invalid={draft.length > 0 && invalidDraft}
                      onChange={e => setRationales(prev => ({ ...prev, [draftKey]: e.target.value }))}
                      disabled={busy || !item.live_decision_available || item.stale_evidence}
                      placeholder="Independent reviewer rationale (min 10 chars)"
                      className="flex-1 min-w-[220px] rounded border border-slate-600 bg-[#06182B] px-2 py-1 text-white"
                    />
                    {draft.length > 0 && invalidDraft && (
                      <span role="status" className="text-amber-200">
                        Include a letter or number and at least 10 readable characters. Repeated spaces count once.
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={decisionDisabled}
                      onClick={() => void handleRecordDecision(item)}
                      className="rounded-lg border border-[#D4A843] px-3 py-1 font-semibold text-[#D4A843] disabled:opacity-40"
                    >
                      {item.live_decision_available ? 'Record synthetic staging review' : 'Review unavailable'}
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
