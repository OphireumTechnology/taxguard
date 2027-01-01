import React, { useCallback, useEffect, useRef, useState } from 'react';
import { documentStatusText, vaultMessage, vaultService, type VaultDocument, type VaultExtraction, type VaultFact } from '../../services/vaultService';
import { saveBlob } from '../../utils/saveBlob';

/** Staff review queue: approve / reject / request replacement, and field-by-field verification of OCR proposals. */
export function StaffDocumentReviewPanel({ canRecordFact = false }: { canRecordFact?: boolean } = {}) {
  const [queue, setQueue] = useState<{ status: 'loading' | 'ready' | 'error'; items: VaultDocument[]; message?: string }>({ status: 'loading', items: [] });
  const [selected, setSelected] = useState<VaultDocument | null>(null);
  const [fields, setFields] = useState<VaultExtraction[]>([]);
  const [note, setNote] = useState('');
  const [clientReason, setClientReason] = useState('');
  const [corrections, setCorrections] = useState<Record<string, string>>({});
  const [factDrafts, setFactDrafts] = useState<Record<string, { category: string; subcategory: string; description: string; supersedesRecordId: string }>>({});
  const [facts, setFacts] = useState<VaultFact[]>([]);
  const [factsFailed, setFactsFailed] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // The document whose fields are shown; a response for any other document is discarded.
  const shown = useRef('');
  const load = useCallback(() => {
    setQueue(q => ({ ...q, status: 'loading' }));
    vaultService.reviewQueue().then(r => setQueue({ status: 'ready', items: r.items })).catch(e => setQueue({ status: 'error', items: [], message: vaultMessage(e) }));
  }, []);
  useEffect(() => { load(); }, [load]);
  const loadFields = (d: VaultDocument) => {
    const key = shown.current = `${d.clientId}/${d.documentId}/${d.version}`;
    vaultService.detail(d.clientId, d.documentId).then(r => { if (shown.current === key) setFields(r.extractions.filter(x => x.version === d.version)); })
      .catch(e => { if (shown.current === key) setNotice({ error: true, text: vaultMessage(e) }); });
    if (canRecordFact) {
      vaultService.listFacts(d.clientId, { taxYear: d.taxYear }).then(r => { if (shown.current === key) { setFacts(r.facts); setFactsFailed(false); } })
        .catch(() => { if (shown.current === key) { setFacts([]); setFactsFailed(true); } });
    } else {
      setFacts([]);
    }
  };
  const open = (d: VaultDocument) => {
    setSelected(d); setNote(''); setClientReason(''); setNotice(null); setFields([]); setFacts([]); setFactsFailed(false);
    loadFields(d);
  };
  const act = async (op: () => Promise<unknown>, text: string, refreshQueue = true) => {
    if (busy || !selected) return;
    // The reviewer may open another document, of perhaps another client, before the answer comes. That document then stays
    // open with its own values; only the queue is read again.
    const key = shown.current, still = () => shown.current === key;
    setBusy(true); setNotice(null);
    try { await op(); if (refreshQueue) load(); if (!still()) return; setNotice({ error: false, text }); if (refreshQueue) { shown.current = ''; setSelected(null); } else loadFields(selected); }
    catch (e) { if (still()) setNotice({ error: true, text: vaultMessage(e) }); }
    finally { setBusy(false); }
  };
  return <section aria-labelledby="doc-review-heading" className="tg-manager-card">
    <h2 id="doc-review-heading">Document Review</h2>
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    {queue.status === 'loading' && <p role="status">Loading review queue…</p>}
    {queue.status === 'error' && <p role="alert">{queue.message}</p>}
    {queue.status === 'ready' && queue.items.length === 0 && <p role="status">No scanned documents are awaiting review for your clients.</p>}
    {queue.items.length > 0 && <div className="tg-manager-scroll"><table><caption className="sr-only">Documents awaiting review</caption>
      <thead><tr>{['Client', 'File', 'Year', 'Category', 'Uploaded by', 'Received', ''].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{queue.items.map(d => <tr key={d.documentId + d.version}><td>{d.clientName || d.clientId}</td><td>{d.fileName} (v{d.version})</td><td>{d.taxYear}</td><td>{d.category}</td>
        <td>{d.uploaderRole === 'client' ? 'Client' : d.uploadedBy}</td><td>{d.createdAt.slice(0, 10)}{d.status !== 'PENDING_REVIEW' && d.undecidedProposals
          ? <> · {d.undecidedProposals} proposed {d.undecidedProposals === 1 ? 'value' : 'values'} awaiting a decision</> : null}</td>
        <td><button type="button" aria-pressed={selected?.documentId === d.documentId} onClick={() => open(d)}>Review</button></td></tr>)}</tbody></table></div>}
    {selected && <div aria-live="polite">
      <h3>{selected.fileName} — {documentStatusText(selected.status)}</h3>
      <button type="button" onClick={() => vaultService.download(selected.clientId, selected.documentId, selected.version).then(file => saveBlob(file, selected.fileName))
        .catch(e => setNotice({ error: true, text: vaultMessage(e) }))}>Download this file</button>
      {selected.status === 'PENDING_REVIEW' && !selected.canReview && <p role="status">You uploaded this document; a different staff member must review it.</p>}
      {selected.status !== 'PENDING_REVIEW' && <p role="status">This document is already reviewed. Its proposed values still need a decision before the case can be validated.</p>}
      <h4>Proposed extracted values (not used until verified)</h4>
      {fields.length === 0 ? <p>No OCR proposals for this version.</p> : <ul>{fields.map(f => <li key={f.fieldId}>
        <strong>{f.fieldKey}</strong>: {JSON.stringify(f.proposedValue)} <small>(confidence {Math.round(f.confidence * 100)}%, {f.provider})</small>
        {f.decision ? <><span> — {f.decision.toLowerCase()}{f.decision === 'CORRECTED' ? `: ${JSON.stringify(f.verifiedValue)}` : ''}</span>
          {(f.decision === 'ACCEPTED' || f.decision === 'CORRECTED') && selected.status === 'VERIFIED' && selected.quarantineStatus === 'CLEAN' && (canRecordFact ? (() => {
            const draft = factDrafts[f.fieldId] ?? { category: selected.category || 'income', subcategory: f.fieldKey, description: `${selected.fileName} — ${f.fieldKey}`, supersedesRecordId: '' };
            const updateDraft = (patch: Partial<typeof draft>) => setFactDrafts(d => ({ ...d, [f.fieldId]: { ...draft, ...patch } }));
            const disputedFacts = facts.filter(x => x.status === 'DISPUTED');
            return <div role="group" aria-label={`Record ${f.fieldKey} as certified tax fact`}>
              <label>Category<input maxLength={50} value={draft.category} onChange={e => updateDraft({ category: e.target.value })} /></label>
              <label>Subcategory<input maxLength={80} value={draft.subcategory} onChange={e => updateDraft({ subcategory: e.target.value })} /></label>
              <label>Description<input maxLength={240} value={draft.description} onChange={e => updateDraft({ description: e.target.value })} /></label>
              {disputedFacts.length > 0 && <label>Supersede disputed fact<select value={draft.supersedesRecordId} onChange={e => updateDraft({ supersedesRecordId: e.target.value })}>
                <option value="">None (new fact)</option>
                {disputedFacts.map(df => <option key={df.recordId} value={df.recordId}>{df.description} (v{df.sourceDocumentVersion ?? '?'}, ${df.normalizedValue.toFixed(2)})</option>)}
              </select></label>}
              <button type="button" disabled={busy || !draft.category.trim() || !draft.subcategory.trim() || !draft.description.trim()}
                onClick={() => act(() => vaultService.recordFactFromExtraction(selected.clientId, f.fieldId, {
                  category: draft.category.trim(),
                  subcategory: draft.subcategory.trim(),
                  description: draft.description.trim(),
                  ...(draft.supersedesRecordId ? { supersedesRecordId: draft.supersedesRecordId } : {}),
                }), 'Certified tax fact recorded.', false)}>Record as tax fact</button>
            </div>;
          })() : <p role="status">Promoting this verified value to a certified tax fact requires an assigned accountant, reviewer, or administrator.</p>)}</> : <>
          <button type="button" disabled={busy} onClick={() => act(() => vaultService.verifyField(selected.clientId, f.fieldId, 'ACCEPTED'), 'Value accepted.', false)}>Accept</button>
          <label>Corrected value<input value={corrections[f.fieldId] ?? ''} onChange={e => setCorrections({ ...corrections, [f.fieldId]: e.target.value })} /></label>
          <button type="button" disabled={busy || !(corrections[f.fieldId] ?? '').trim()} onClick={() => act(() => vaultService.verifyField(selected.clientId, f.fieldId, 'CORRECTED', corrections[f.fieldId].trim()), 'Corrected value recorded.', false)}>Save correction</button>
          <button type="button" disabled={busy} onClick={() => act(() => vaultService.verifyField(selected.clientId, f.fieldId, 'REJECTED'), 'Value rejected.', false)}>Reject value</button></>}
      </li>)}</ul>}
      {canRecordFact && factsFailed && <p role="alert">Certified and disputed facts could not be loaded. Nothing is shown in their place.</p>}
      {canRecordFact && facts.length > 0 && <section aria-label="Certified and disputed facts">
        <h4>Certified &amp; Disputed Facts ({selected.taxYear})</h4>
        <ul>{facts.map(x => <li key={x.recordId}>
          <strong>{x.description}</strong>: ${x.normalizedValue.toFixed(2)} — <span>{x.status}</span>
          {x.sourceDocumentVersion ? <> (v{x.sourceDocumentVersion}{x.sourceDocumentSha256 ? `, sha ${x.sourceDocumentSha256.slice(0, 8)}` : ''})</> : null}
          {x.invalidationReason ? <small> · {x.invalidationReason}</small> : null}
        </li>)}</ul>
      </section>}
      {selected.status === 'PENDING_REVIEW' && <>
      <label>Internal review note (staff only)<input maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
      <label>Reason shown to client (required to reject or request a replacement)<input maxLength={500} value={clientReason} onChange={e => setClientReason(e.target.value)} /></label>
      <button type="button" disabled={busy || !selected.canReview} onClick={() => act(() => vaultService.review(selected.clientId, selected.documentId, selected.version, 'approve', selected.rowVersion, note || undefined), 'Document accepted.')}>Accept document</button>
      <button type="button" disabled={busy || !selected.canReview || clientReason.trim().length < 5} onClick={() => act(() => vaultService.review(selected.clientId, selected.documentId, selected.version, 'request_replacement', selected.rowVersion, note, clientReason), 'Replacement requested.')}>Request replacement</button>
      <button type="button" disabled={busy || !selected.canReview || clientReason.trim().length < 5} onClick={() => act(() => vaultService.review(selected.clientId, selected.documentId, selected.version, 'reject', selected.rowVersion, note, clientReason), 'Document rejected.')}>Reject</button>
      </>}
    </div>}
  </section>;
}
