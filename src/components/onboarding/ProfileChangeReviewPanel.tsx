import React, { useCallback, useEffect, useState } from 'react';
import { onboardingApi, onboardingMessage, OnboardingRequestError, PROFILE_FIELDS, profileValueText, type ProfileChange } from '../../services/onboardingApi';

/**
 * Corrections to approved client profiles that wait for a practice manager or administrator. The database checks the
 * document, possible duplicates and the recorded value again on every decision, and refuses a person's own request.
 */
const Change: React.FC<{ q: ProfileChange; done: (text: string) => void; busy: boolean; setBusy: (v: boolean) => void }> = ({ q, done, busy, setBusy }) => {
  const [documentId, setDocumentId] = useState('');
  const [clientNote, setClientNote] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  const [duplicateOverride, setOverride] = useState(false);
  const [error, setError] = useState('');
  const label = PROFILE_FIELDS[q.field].label, documents = q.identityDocuments ?? [], needsDocument = q.field !== 'address';
  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(true); setError('');
    try {
      await onboardingApi.decideChange(q, decision, { clientNote, internalNote, ...(decision === 'approve' ? { documentId: documentId || undefined, duplicateOverride } : {}) });
      done(`${label} of client ${q.clientId}: ${decision === 'approve' ? 'approved' : 'not approved'}.`);
    } catch (e) {
      if (e instanceof OnboardingRequestError && e.code === 'ONBOARDING_DUPLICATE_REVIEW_REQUIRED') setDuplicate(true);
      setError(onboardingMessage(e));
    } finally { setBusy(false); }
  };
  return (
    <article aria-label={`${label} of client ${q.clientId}`}>
      <h3>{q.clientId} · {q.legalName} · {label}</h3>
      <dl>
        <dt>Recorded</dt><dd>{profileValueText(q.field, q.previous)}</dd>
        <dt>Requested</dt><dd>{profileValueText(q.field, q.proposed)}</dd>
        <dt>Reason</dt><dd>{q.reason}</dd>
        <dt>Asked on</dt><dd>{q.requestedAt.slice(0, 10)}</dd>
      </dl>
      {needsDocument && (documents.length > 0 ? <label>Verified document that proves it
        <select value={documentId} onChange={e => setDocumentId(e.target.value)}><option value="">Select</option>
          {documents.map(d => <option key={d.documentId} value={d.documentId}>{d.fileName ?? d.documentId} · version {d.version} · {d.uploadedAt.slice(0, 10)}</option>)}</select></label>
        : <p role="note">No verified identity document yet. Verify one under Document Review before approving.</p>)}
      <label>Note to the client (required to refuse)<input value={clientNote} maxLength={500} onChange={e => setClientNote(e.target.value)} /></label>
      <label>Internal note (staff only)<input value={internalNote} maxLength={1000} onChange={e => setInternalNote(e.target.value)} /></label>
      {duplicate && <label><input type="checkbox" checked={duplicateOverride} onChange={e => setOverride(e.target.checked)} /> Not a duplicate: approve anyway (internal note of at least 10 characters required)</label>}
      <button type="button" disabled={busy || (needsDocument && !documentId)} onClick={() => void decide('approve')}>Approve change</button>
      <button type="button" disabled={busy || clientNote.trim().length < 5} onClick={() => void decide('reject')}>Refuse change</button>
      {error && <p role="alert">{error}</p>}
    </article>
  );
};

export const ProfileChangeReviewPanel: React.FC = () => {
  const [items, setItems] = useState<ProfileChange[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    onboardingApi.changeQueue().then(r => { setItems(r.items); setError(''); }).catch(e => { setItems(null); setError(onboardingMessage(e)); });
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <section aria-labelledby="profile-change-review-title" className="tg-manager-card">
      <h2 id="profile-change-review-title">Profile changes</h2>
      <p>Changes that clients ask for after their onboarding was approved.</p>
      {error ? <p role="alert">{error} <button type="button" onClick={load}>Try again</button></p>
        : items === null ? <p role="status">Loading profile changes…</p> : items.length === 0 && <p role="status">No profile change is waiting.</p>}
      {items?.map(q => <Change key={q.changeId + q.version} q={q} busy={busy} setBusy={setBusy} done={text => { setNotice(text); load(); }} />)}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
};
