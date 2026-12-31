import React, { useCallback, useEffect, useRef, useState } from 'react';
import { caseMessage, caseService, type CaseFileBytes, type CaseFileCheck, type CaseFileSeal, type CaseNotice, type CaseRenewal } from '../../services/caseService';
import { newPracticeKey } from '../../services/practiceService';

/**
 * What follows after a return (proposals 20261226110000, 20261226120000 and 20261226150000): letters from tax offices, the next year and
 * the seal of the case file.
 * The server decides who may take which step. Nothing on this panel is sent to a tax office.
 */
const words = (s: string) => s.replace(/_/g, ' ').toLowerCase();
const money = (cents: number | null) => cents === null ? '' : ` · $${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
/** Whole cents from "1234.50", or undefined when the text is not an amount. */
export function centsOf(text: string): number | null | undefined {
  const typed = text.trim(); if (typed === '') return null;
  if (typed.includes(',') && !/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(typed)) return undefined; // "1,2,3" is not 123
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(typed.replace(/,/g, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : undefined;
}
const OUTCOMES = ['NO_CHANGE_NEEDED', 'RESPONSE_PREPARED', 'AMENDMENT_NEEDED', 'PAYMENT_DECISION_BY_CLIENT'];
const CATEGORIES = ['CAPITAL_LOSS', 'NET_OPERATING_LOSS', 'CREDIT', 'DEPRECIATION', 'BASIS', 'CONTRIBUTION', 'ESTIMATED_PAYMENT', 'OTHER'];
const NO_NOTICE = { agency: 'IRS', jurisdiction: '', noticeCode: '', noticeDate: '', receivedDate: '', responseDue: '', amount: '', summary: '' };
const NO_ITEM = { category: 'CAPITAL_LOSS', description: '', amount: '' };

export function CaseFollowUpPanel({ caseId, managing }: { caseId: string; managing: boolean }) {
  const [data, setData] = useState<{ status: 'loading' | 'ready' | 'error'; notices: CaseNotice[]; renewal: CaseRenewal | null; seals: CaseFileSeal[]; bytes: CaseFileBytes | null; message?: string }>({ status: 'loading', notices: [], renewal: null, seals: [], bytes: null });
  const [notice, setNotice] = useState(NO_NOTICE);
  const [item, setItem] = useState(NO_ITEM);
  // One key for each new entry: pressed twice, or sent again after a lost answer, it is stored once.
  const [keys, setKeys] = useState(() => ({ notice: newPracticeKey(), item: newPracticeKey() }));
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [outcomes, setOutcomes] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [check, setCheck] = useState<{ sealId: string; result: CaseFileCheck } | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true), asked = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(async () => {
    const mine = ++asked.current, wanted = () => mounted.current && asked.current === mine;
    try { const [notices, renewal, seals, bytes] = await Promise.all([caseService.notices(caseId), caseService.renewal(caseId), caseService.fileSeals(caseId), caseService.fileBytes(caseId)]); if (wanted()) setData({ status: 'ready', notices, renewal, seals, bytes }); }
    catch (e) { if (wanted()) setData({ status: 'error', notices: [], renewal: null, seals: [], bytes: null, message: caseMessage(e) }); }
  }, [caseId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (op: () => Promise<unknown>, success: string, after?: () => void) => {
    if (busy) return;
    setBusy(true); setMessage(null);
    try { await op(); if (!mounted.current) return; setMessage({ error: false, text: success }); after?.(); await load(); }
    catch (e) {
      if (!mounted.current) return;
      setMessage({ error: true, text: caseMessage(e) });
      const code = (e as { code?: string })?.code ?? '';
      if (/_CONFLICT$|_DECIDED$|_STATUS_INVALID$|ALREADY_RECORDED$/.test(code)) { setKeys({ notice: newPracticeKey(), item: newPracticeKey() }); await load(); }
    }
    finally { if (mounted.current) setBusy(false); }
  };
  const set = (patch: Partial<typeof NO_NOTICE>) => setNotice(n => ({ ...n, ...patch }));
  const reasonFor = (id: string) => (reasons[id] ?? '').trim();
  const move = (n: CaseNotice, to: string, success: string) => run(() => caseService.moveNotice(caseId, n.noticeId, { to, version: n.version, outcome: to === 'READY_FOR_REVIEW' ? outcomes[n.noticeId] : undefined,
    reason: reasonFor(n.noticeId) || undefined }), success, () => setReasons(r => ({ ...r, [n.noticeId]: '' })));
  const noticeCents = centsOf(notice.amount), itemCents = centsOf(item.amount);
  if (data.status !== 'ready') return <section aria-labelledby="case-letters-heading"><h4 id="case-letters-heading">Letters from tax offices and next year</h4>
    {data.status === 'loading' ? <p role="status">Loading letters…</p> : <p role="alert">{data.message} <button type="button" onClick={() => { setData(d => ({ ...d, status: 'loading' })); void load(); }}>Try again</button></p>}</section>;
  return <>
    <section aria-labelledby="case-letters-heading">
      <h4 id="case-letters-heading">Letters from tax offices</h4>
      <p>A record of what an office wrote and what the practice did. Nothing is sent to the office from here.</p>
      {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      {data.notices.length === 0 ? <p>No letters are recorded for this case.</p> : <ul>{data.notices.map(n => <li key={n.noticeId}>
        <p><strong>{n.agency}{n.jurisdiction ? ' ' + n.jurisdiction : ''} {n.noticeCode}</strong> of {n.noticeDate}: {words(n.status)}{n.outcome ? ` (${words(n.outcome)})` : ''}{money(n.amountCents)}
          {n.responseDue ? ` · answer due ${n.responseDue}` : ' · no due date'}{n.overdue ? ' · OVERDUE' : ''}</p>
        <p>{n.summary} — recorded by {n.recordedBy}{n.preparedBy ? `, prepared by ${n.preparedBy}` : ''}{n.closedBy ? `, closed by ${n.closedBy}` : ''}</p>
        {n.status !== 'CLOSED' && <div role="group" aria-label={`Steps for ${n.noticeCode} of ${n.noticeDate}`}>
          {n.status === 'OPEN' && <button type="button" disabled={busy} onClick={() => move(n, 'IN_PROGRESS', 'Work on the letter started.')}>Start work</button>}
          {n.status === 'IN_PROGRESS' && <><label>Outcome<select value={outcomes[n.noticeId] ?? ''} onChange={e => setOutcomes(o => ({ ...o, [n.noticeId]: e.target.value }))}><option value="">Select</option>
            {OUTCOMES.map(o => <option key={o} value={o}>{words(o)}</option>)}</select></label>
            <button type="button" disabled={busy || !outcomes[n.noticeId]} onClick={() => move(n, 'READY_FOR_REVIEW', 'Sent to the reviewer in this practice.')}>Ask for review</button></>}
          {n.status === 'READY_FOR_REVIEW' && <><label>Reason (recorded)<input maxLength={500} value={reasons[n.noticeId] ?? ''} onChange={e => setReasons(r => ({ ...r, [n.noticeId]: e.target.value }))} /></label>
            <button type="button" disabled={busy || reasonFor(n.noticeId).length < 5} onClick={() => move(n, 'CLOSED', 'Letter closed.')}>Close</button>
            <button type="button" disabled={busy || reasonFor(n.noticeId).length < 5} onClick={() => move(n, 'IN_PROGRESS', 'Returned for more work.')}>Return for more work</button></>}
        </div>}</li>)}</ul>}
      <details><summary>Record a letter</summary><form aria-label="Record a letter" onSubmit={e => { e.preventDefault(); const { amount: _amount, ...rest } = notice;
        void run(() => caseService.recordNotice(caseId, { ...rest, amountCents: noticeCents }, keys.notice), 'Letter recorded.', () => { setNotice(NO_NOTICE); setKeys(k => ({ ...k, notice: newPracticeKey() })); }); }}>
        <label>Office<select value={notice.agency} onChange={e => set({ agency: e.target.value, jurisdiction: '' })}><option value="IRS">IRS</option><option value="STATE">State</option><option value="LOCAL">Local</option><option value="FOREIGN">Foreign</option></select></label>
        {notice.agency !== 'IRS' && <label>{notice.agency === 'STATE' ? 'State (two letters)' : 'Place (letters, optional)'}<input required={notice.agency === 'STATE'} maxLength={notice.agency === 'STATE' ? 2 : 8} value={notice.jurisdiction} onChange={e => set({ jurisdiction: e.target.value.toUpperCase() })} /></label>}
        <label>Letter code<input required maxLength={40} value={notice.noticeCode} onChange={e => set({ noticeCode: e.target.value })} /></label>
        <label>Date on the letter<input required type="date" value={notice.noticeDate} onChange={e => set({ noticeDate: e.target.value })} /></label>
        <label>Date received<input required type="date" value={notice.receivedDate} onChange={e => set({ receivedDate: e.target.value })} /></label>
        <label>Answer due (if any)<input type="date" value={notice.responseDue} onChange={e => set({ responseDue: e.target.value })} /></label>
        <label>Amount in the letter (if any)<input inputMode="decimal" value={notice.amount} aria-invalid={noticeCents === undefined} onChange={e => set({ amount: e.target.value })} /></label>
        <label>Summary, without taxpayer numbers<textarea required minLength={5} maxLength={1000} value={notice.summary} onChange={e => set({ summary: e.target.value })} /></label>
        <button type="submit" disabled={busy || noticeCents === undefined}>{busy ? 'Saving…' : 'Record letter'}</button></form></details>
    </section>
    <section aria-labelledby="case-renewal-heading">
      <h4 id="case-renewal-heading">Next tax year</h4>
      {!data.renewal ? <><p>The next year is not open. Opening it creates a draft engagement: new terms, a new team and a new case still follow the usual steps.</p>
        {managing ? <button type="button" disabled={busy} onClick={() => run(() => caseService.renew(caseId), 'The next year is open as a draft engagement.')}>Open next year</button> : <p>A practice manager opens it.</p>}</>
        : <><p>Tax year {data.renewal.toYear}: engagement {data.renewal.engagementId} ({words(data.renewal.engagementStatus)}). Items below are notes for the preparer. Nothing is copied into a return.</p>
          {data.renewal.items.length === 0 ? <p>No items are proposed for the next year.</p> : <ul>{data.renewal.items.map(i => <li key={i.itemId}>
            <p><strong>{words(i.category)}</strong>: {i.description}{money(i.amountCents)} — {words(i.status)}, proposed by {i.proposedBy}{i.decidedBy ? `, decided by ${i.decidedBy}: ${i.decisionReason}` : ''}</p>
            {i.status === 'PROPOSED' && <div role="group" aria-label={`Decision on ${i.description}`}><label>Reason (recorded)<input maxLength={500} value={reasons[i.itemId] ?? ''} onChange={e => setReasons(r => ({ ...r, [i.itemId]: e.target.value }))} /></label>
              {(['CONFIRMED', 'REJECTED'] as const).map(d => <button key={d} type="button" disabled={busy || reasonFor(i.itemId).length < 5}
                onClick={() => run(() => caseService.decideRenewalItem(caseId, i.itemId, d, reasonFor(i.itemId)), d === 'CONFIRMED' ? 'Item confirmed.' : 'Item rejected.')}>{d === 'CONFIRMED' ? 'Confirm' : 'Reject'}</button>)}</div>}</li>)}</ul>}
          <form aria-label="Propose an item for next year" onSubmit={e => { e.preventDefault(); void run(() => caseService.proposeRenewalItem(caseId, { category: item.category, description: item.description.trim(), amountCents: itemCents ?? null }, keys.item),
            'Item proposed.', () => { setItem(NO_ITEM); setKeys(k => ({ ...k, item: newPracticeKey() })); }); }}>
            <label>Kind<select value={item.category} onChange={e => setItem(i => ({ ...i, category: e.target.value }))}>{CATEGORIES.map(c => <option key={c} value={c}>{words(c)}</option>)}</select></label>
            <label>Description<input required minLength={5} maxLength={500} value={item.description} onChange={e => setItem(i => ({ ...i, description: e.target.value }))} /></label>
            <label>Amount (if any)<input inputMode="decimal" value={item.amount} aria-invalid={itemCents === undefined} onChange={e => setItem(i => ({ ...i, amount: e.target.value }))} /></label>
            <button type="submit" disabled={busy || itemCents === undefined || item.description.trim().length < 5}>{busy ? 'Saving…' : 'Propose item'}</button></form></>}
    </section>
    <section aria-labelledby="case-seal-heading">
      <h4 id="case-seal-heading">Seal of the case file</h4>
      <p>A dated list of every checked document, workpaper and return version with its checksum. It is not a backup: it shows later whether a record was changed or is missing. It compares the recorded checksums and does not read the stored files again.</p>
      {data.seals.length === 0 ? <p>The case file has not been sealed yet.</p> : <ul>{data.seals.map(x => <li key={x.sealId}>{x.sealedAt.slice(0, 16).replace('T', ' ')} by {x.sealedBy}: {x.itemCount} files, checksum {x.sha256.slice(0, 12)}
        <button type="button" disabled={busy} onClick={() => run(async () => { const result = await caseService.checkSeal(caseId, x.sealId); if (mounted.current) setCheck({ sealId: x.sealId, result }); }, 'Case file compared with the seal.')} aria-label={`Compare with the seal of ${x.sealedAt.slice(0, 16).replace('T', ' ')}`}>Compare now</button>
        {check?.sealId === x.sealId && <p role="status">{check.result.intact ? 'Every sealed file is unchanged.' : 'The sealed files are not all as they were.'}{(['changed', 'missing', 'added'] as const).filter(k => check.result[k].length > 0)
          .map(k => ` ${k === 'added' ? 'Added since' : k === 'changed' ? 'Changed' : 'Missing'}: ${check.result[k].map(f => `${words(f.kind)} ${f.id} (version ${f.version})`).join(', ')}.`)}</p>}</li>)}</ul>}
      <button type="button" disabled={busy} onClick={() => run(() => caseService.sealFile(caseId), 'The current case file is sealed.', () => setCheck(null))}>Seal the current case file</button>
    </section>
    {data.bytes && <section aria-labelledby="case-bytes-heading">
      <h4 id="case-bytes-heading">Stored files</h4>
      <p>Reads every stored document of this case and compares it with the checksum of its upload. It proves nothing about a backup.</p>
      {data.bytes.documents === 0 ? <p>This case has no checked documents.</p> : <><p>{data.bytes.matches} of {data.bytes.documents} files were the same as uploaded when they were last compared{data.bytes.oldestCheck ? ` (oldest comparison ${data.bytes.oldestCheck.slice(0, 16).replace('T', ' ')})` : ''}. Never compared: {data.bytes.neverChecked}.</p>
        {data.bytes.problems.length > 0 && <ul aria-label="Files with a problem">{data.bytes.problems.map(p => <li key={p.id + p.version}>{p.id} (version {p.version}): {p.outcome === 'DIFFERS' ? 'not the file that was uploaded' : 'could not be read'}</li>)}</ul>}
        <button type="button" disabled={busy} onClick={() => run(() => caseService.compareFiles(caseId, () => mounted.current), 'Every stored file was compared. The result is shown below.')}>Compare the stored files</button></>}
    </section>}
  </>;
}
