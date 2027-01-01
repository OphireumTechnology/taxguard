import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BILLING_METHODS, SERVICE_CATEGORIES, billingAlreadyRecorded, billingApi, billingMessage, ISSUED_INVOICE_STATUSES, newBillingKey, saveBlob, type AgingRow, type CatalogService, type Invoice } from '../../services/billingApiService';
import { LoadFailure } from '../common/LoadFailure';
import { Alert, LoadingIndicator } from '../ui';
import { useLatest } from '../../utils/useLatest';

/** Staff billing: AR aging, client invoices, draft / submit / approve / return / void, payments and credits. */
export function BillingWorkspacePanel() {
  const [aging, setAging] = useState<{ status: 'loading' | 'ready' | 'error'; rows: AgingRow[]; pending: number; message?: string }>({ status: 'loading', rows: [], pending: 0 });
  /** The client whose invoices are shown. Every action belongs to this client, never to what is being typed. */
  const [clientId, setClientId] = useState('');
  const [clientInput, setClientInput] = useState('');
  const opened = useRef('');
  const latestInvoices = useLatest();
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogService[]>([]);
  const blankService = { serviceCode: '', name: '', category: 'INDIVIDUAL_TAX', billingMethod: 'FLAT_FEE', baseFee: '', reason: '' };
  const [service, setService] = useState(blankService);
  const [line, setLine] = useState({ serviceCode: '', quantity: '1', unitRate: '', overrideReason: '' });
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [pay, setPay] = useState({ amount: '', method: 'CHECK' });
  // One idempotency key per refund operation (created when the form opens, reused for retries of that
  // form). A refused attempt records nothing, so a corrected resubmission is accepted; if a timed-out
  // attempt was in fact recorded, a changed resubmission is refused as key reuse instead of duplicating.
  const [refund, setRefund] = useState<{ paymentId: string; amount: string; reason: string; key: string } | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const keys = useRef<Record<string, string>>({});
  // Focus returns to the payment's "Record refund" trigger when its form closes (cancel or success).
  const refundReturnFocus = useRef<string | null>(null);
  useEffect(() => {
    if (refund || !refundReturnFocus.current) return;
    const id = refundReturnFocus.current; refundReturnFocus.current = null;
    document.querySelector<HTMLButtonElement>(`button[data-refund-trigger="${CSS.escape(id)}"]`)?.focus();
  }, [refund]);
  const keyFor = (k: string) => (keys.current[k] ??= newBillingKey());
  const loadAging = useCallback(() => {
    billingApi.aging().then(r => setAging({ status: 'ready', rows: r.clients, pending: r.pendingApproval })).catch(e => setAging({ status: 'error', rows: [], pending: 0, message: billingMessage(e) }));
    billingApi.catalog().then(r => { setCatalog(r.items.filter(s => s.isActive)); setCatalogFailed(false); }).catch(() => setCatalogFailed(true));
  }, []);
  useEffect(() => { loadAging(); }, [loadAging]);
  const loadInvoices = useCallback((id: string) => {
    if (!id) return;
    const wanted = latestInvoices();
    billingApi.invoices(id).then(r => { if (wanted()) setInvoices(r.items); }).catch(e => { if (wanted()) { setInvoices(null); setNotice({ error: true, text: billingMessage(e) }); } });
  }, [latestInvoices]);
  const openClient = (id: string) => {
    if (!id) return;
    if (id !== opened.current) setInvoices(null); // nothing of the client before stays on the screen
    opened.current = id; setClientId(id); setClientInput(id); loadInvoices(id);
  };
  const run = async (k: string, op: () => Promise<unknown>, text: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true); setNotice(null);
    try { await op(); delete keys.current[k]; setNotice({ error: false, text }); if (opened.current === clientId) loadInvoices(clientId); loadAging(); return true; }
    catch (e) {
      setNotice({ error: true, text: billingMessage(e) });
      // The earlier attempt was saved: show it, and let the next entry be a new one.
      if (billingAlreadyRecorded(e)) { delete keys.current[k]; if (opened.current === clientId) loadInvoices(clientId); loadAging(); }
      return false;
    }
    finally { setBusy(false); }
  };
  return <section aria-labelledby="billing-heading" className="tg-manager-card">
    <h2 id="billing-heading">Billing</h2>
    {notice && <Alert tone={notice.error ? 'error' : 'success'}>{notice.text}</Alert>}
    <h3>Accounts receivable aging</h3>
    {aging.status === 'loading' && <LoadingIndicator label="Loading receivables…" />}
    {aging.status === 'error' && <Alert tone="error">{aging.message}</Alert>}
    {aging.status === 'ready' && <><p>{aging.pending} invoice(s) awaiting approval.</p>
      {aging.rows.length === 0 ? <p role="status">No open receivables for your clients.</p> : <div className="tg-manager-scroll"><table><caption className="sr-only">Receivables by age</caption>
        <thead><tr>{['Client', 'Total due', 'Current', '1–30', '31–60', '61–90', '90+', 'Open'].map((h, i) => <th key={h} scope="col" className={i > 0 ? 'text-right' : undefined}>{h}</th>)}</tr></thead>
        <tbody>{aging.rows.map(r => <tr key={r.clientId}><td><button type="button" onClick={() => openClient(r.clientId)}>{r.clientName || r.clientId}</button></td>
          <td className="text-right tabular-nums">${r.totalDue}</td><td className="text-right tabular-nums">${r.current}</td><td className="text-right tabular-nums">${r.days1to30}</td><td className="text-right tabular-nums">${r.days31to60}</td><td className="text-right tabular-nums">${r.days61to90}</td><td className="text-right tabular-nums">${r.over90}</td><td className="text-right tabular-nums">{r.openInvoices}</td></tr>)}</tbody></table></div>}</>}
    <h3>Services and prices</h3>
    {catalogFailed && <LoadFailure what="The price list" retry={loadAging} />}
    {catalog.length === 0 ? !catalogFailed && <p role="status">No services yet. An invoice line needs a service.</p> : <ul aria-label="Price list">{catalog.map(s => <li key={s.serviceCode}>{s.name} ({s.serviceCode}) · ${s.baseFee} · {s.billingMethod.replaceAll('_', ' ').toLowerCase()}{' '}
      <button type="button" disabled={busy} aria-label={`Change ${s.name}`} onClick={() => setService({ serviceCode: s.serviceCode, name: s.name, category: s.category, billingMethod: s.billingMethod, baseFee: s.baseFee, reason: '' })}>Change</button></li>)}</ul>}
    <form className="tg-manager-controls" aria-label="Price list entry" onSubmit={e => { e.preventDefault();
        void run('service', () => billingApi.saveService({ ...service, reason: service.reason.trim() || undefined }), 'Service saved.').then(ok => { if (ok) setService(blankService); }); }}>
      <label>Price list code<input required pattern="[A-Z0-9_\-]{2,64}" title="2 to 64 capital letters, digits, hyphens or underscores" value={service.serviceCode} onChange={e => setService({ ...service, serviceCode: e.target.value.toUpperCase() })} /></label>
      <label>Price list name<input required minLength={2} maxLength={255} value={service.name} onChange={e => setService({ ...service, name: e.target.value })} /></label>
      <label>Category<select value={service.category} onChange={e => setService({ ...service, category: e.target.value })}>{SERVICE_CATEGORIES.map(c => <option key={c} value={c}>{c.replaceAll('_', ' ').toLowerCase()}</option>)}</select></label>
      <label>Billing method<select value={service.billingMethod} onChange={e => setService({ ...service, billingMethod: e.target.value })}>{BILLING_METHODS.map(m => <option key={m} value={m}>{m.replaceAll('_', ' ').toLowerCase()}</option>)}</select></label>
      <label>Price<input required inputMode="decimal" value={service.baseFee} onChange={e => setService({ ...service, baseFee: e.target.value })} /></label>
      <label>Reason (required for a new price)<input maxLength={500} value={service.reason} onChange={e => setService({ ...service, reason: e.target.value })} /></label>
      <button type="submit" disabled={busy}>Save service</button>
    </form>
    <form className="tg-manager-controls" onSubmit={e => { e.preventDefault(); openClient(clientInput.trim()); }}>
      <label>Client identifier<input value={clientInput} maxLength={64} onChange={e => setClientInput(e.target.value)} /></label><button type="submit">Open client billing</button>
    </form>
    {invoices && <>
      <form className="tg-manager-controls" onSubmit={e => { e.preventDefault(); void run('create-' + clientId, () => billingApi.create(clientId, dueDate, keyFor('create-' + clientId)), 'Draft invoice created.'); }}>
        <label>New invoice due date<input type="date" required value={dueDate} onChange={e => setDueDate(e.target.value)} /></label><button type="submit" disabled={busy}>Create draft invoice</button>
      </form>
      {invoices.length === 0 && <p role="status">No invoices for this client.</p>}
      {invoices.map(inv => <article key={inv.invoiceId} className="tg-manager-card">
        <h4 className="tabular-nums">{inv.invoiceNumber ?? 'Draft'} · {inv.status} · total ${inv.total} · balance ${inv.balanceDue} · due {inv.dueDate}</h4>
        {inv.reviewNote && <p>Reviewer note: {inv.reviewNote}</p>}
        {ISSUED_INVOICE_STATUSES.includes(inv.status) && <p><button type="button" disabled={busy} aria-label={`Download client invoice document ${inv.invoiceNumber ?? inv.invoiceId} (PDF)`}
          onClick={() => { billingApi.document(clientId, inv.invoiceId).then(blob => { saveBlob(blob, `invoice-${(inv.invoiceNumber ?? inv.invoiceId).replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`); setNotice({ error: false, text: 'Client invoice document downloaded (client fields only). Nothing was sent to the client.' }); }).catch(e => setNotice({ error: true, text: billingMessage(e) })); }}>Download client invoice (PDF)</button></p>}
        <ul>{inv.lines.map(l => <li key={l.lineNo}>{l.description} — {l.quantity} × ${l.unitRate} = ${l.amount}{l.rateOverrideReason ? ` (override: ${l.rateOverrideReason})` : ''}
          {inv.status === 'DRAFT' && <button type="button" disabled={busy} aria-label={`Remove line ${l.lineNo}: ${l.description}`} onClick={() => { const k = `remove-${inv.invoiceId}-${l.lineNo}`; void run(k, () => billingApi.removeLine(clientId, inv.invoiceId, l.lineNo, keyFor(k)), 'Line removed.'); }}>Remove</button>}</li>)}</ul>
        {inv.status === 'DRAFT' && <form onSubmit={e => { e.preventDefault(); void run('line-' + inv.invoiceId, () => billingApi.addLine(clientId, inv.invoiceId, { serviceCode: line.serviceCode, quantity: line.quantity,
            ...(line.unitRate ? { unitRate: line.unitRate, overrideReason: line.overrideReason } : {}) }, keyFor('line-' + inv.invoiceId)), 'Line added.'); }}>
          <label>Service<select required value={line.serviceCode} onChange={e => setLine({ ...line, serviceCode: e.target.value })}><option value="">Select</option>
            {catalog.map(s => <option key={s.serviceCode} value={s.serviceCode}>{s.name} (${s.baseFee})</option>)}</select></label>
          <label>Quantity<input required inputMode="decimal" value={line.quantity} onChange={e => setLine({ ...line, quantity: e.target.value })} /></label>
          <label>Rate override (optional)<input inputMode="decimal" value={line.unitRate} onChange={e => setLine({ ...line, unitRate: e.target.value })} /></label>
          {line.unitRate && <label>Override reason<input required minLength={5} value={line.overrideReason} onChange={e => setLine({ ...line, overrideReason: e.target.value })} /></label>}
          <button type="submit" disabled={busy}>Add line</button>
          <button type="button" disabled={busy} onClick={() => run('submit', () => billingApi.transition(clientId, inv.invoiceId, 'submit', inv.rowVersion), 'Submitted for approval.')}>Submit for approval</button>
        </form>}
        {inv.status === 'PENDING_APPROVAL' && <div>
          <label>Note (required to return)<input value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
          <button type="button" disabled={busy} onClick={() => run('approve', () => billingApi.transition(clientId, inv.invoiceId, 'approve', inv.rowVersion), 'Invoice approved and issued.')}>Approve and issue</button>
          <button type="button" disabled={busy || note.trim().length < 5} onClick={() => run('return', () => billingApi.transition(clientId, inv.invoiceId, 'return', inv.rowVersion, note), 'Returned to preparer.')}>Return</button>
        </div>}
        {['ISSUED', 'PARTIALLY_PAID', 'PAST_DUE'].includes(inv.status) && <form onSubmit={e => { e.preventDefault(); void run('pay-' + inv.invoiceId, () => billingApi.recordPayment(clientId, inv.invoiceId, pay.amount, pay.method, keyFor('pay-' + inv.invoiceId)), 'Payment recorded.'); }}>
          <label>Payment amount<input required inputMode="decimal" value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} /></label>
          <label>Method<select value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })}>{['CHECK', 'ACH', 'WIRE'].map(m => <option key={m}>{m}</option>)}</select></label>
          <button type="submit" disabled={busy}>Record payment</button>
          <button type="button" disabled={busy || !pay.amount || note.trim().length < 5} onClick={() => run('credit-' + inv.invoiceId, () => billingApi.requestCredit(clientId, inv.invoiceId, pay.amount, note, keyFor('credit-' + inv.invoiceId)), 'Credit requested for approval.')}>Request credit (amount + note)</button>
          <label>Note<input value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></label>
        </form>}
        {inv.credits.filter(cr => cr.status === 'REQUESTED').map(cr => <p key={cr.creditId}>Credit ${cr.amount} requested by {cr.requestedBy}: {cr.reason}
          <button type="button" disabled={busy} onClick={() => run('credit-d', () => billingApi.decideCredit(clientId, cr.creditId, true), 'Credit applied.')}>Apply</button>
          <button type="button" disabled={busy} onClick={() => run('credit-d', () => billingApi.decideCredit(clientId, cr.creditId, false), 'Credit rejected.')}>Reject</button></p>)}
        {inv.payments.length > 0 && <ul aria-label={`Payments for ${inv.invoiceNumber ?? inv.invoiceId}`}>{inv.payments.map(p => {
          const refundable = (Math.round(Number(p.amount) * 100) - Math.round(Number(p.refundedAmount) * 100)) / 100;
          const open = refund?.paymentId === p.paymentId;
          return <li key={p.paymentId}>Payment ${p.amount} ({p.method.replaceAll('_', ' ').toLowerCase()}, {p.status.toLowerCase()}){Number(p.refundedAmount) > 0 && <> · refunded ${p.refundedAmount}</>}
            {refundable > 0 && !open && <button type="button" disabled={busy} aria-label={`Record a refund for payment ${p.paymentId}`} data-refund-trigger={p.paymentId} onClick={() => setRefund({ paymentId: p.paymentId, amount: '', reason: '', key: newBillingKey() })}>Record refund</button>}
            {open && <form aria-label={`Refund for payment ${p.paymentId}`} onSubmit={e => { e.preventDefault(); const r = refund!;
              void run('refund', () => billingApi.recordRefund(clientId, r.paymentId, r.amount.trim(), r.reason.trim(), r.key),
                'Refund recorded. TaxGuard records refunds made outside the system; no money was moved.').then(ok => { if (ok) { refundReturnFocus.current = r.paymentId; setRefund(null); } }); }}>
              <p>Records money already returned to the client outside TaxGuard (up to ${refundable.toFixed(2)}). A practice manager is required; nothing is sent to a payment provider.</p>
              <label>Refund amount<input autoFocus inputMode="decimal" required value={refund!.amount} onChange={e => setRefund({ ...refund!, amount: e.target.value })} /></label>
              <label>Refund reason (recorded)<input required minLength={5} maxLength={500} value={refund!.reason} onChange={e => setRefund({ ...refund!, reason: e.target.value })} /></label>
              <button type="submit" disabled={busy || !/^\d{1,12}(\.\d{1,2})?$/.test(refund!.amount.trim()) || refund!.reason.trim().length < 5}>Record refund</button>
              <button type="button" disabled={busy} onClick={() => { refundReturnFocus.current = refund!.paymentId; setRefund(null); }}>Cancel</button>
            </form>}</li>;
        })}</ul>}
      </article>)}
    </>}
  </section>;
}
