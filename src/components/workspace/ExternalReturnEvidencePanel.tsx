import { useEffect, useRef, useState } from 'react';
import { taxEngineMessage, taxEngineService, type ExternalReturnStatus, type SignaturePackage } from '../../services/taxEngineService';

/** Staff review only. Server owns permissions, commission, session freshness, scope and all transitions. */
export function ExternalReturnEvidencePanel({ returnVersionId, pkg }: { returnVersionId: string; pkg: SignaturePackage }) {
  const [state, setState] = useState<ExternalReturnStatus | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [signer, setSigner] = useState('');
  const [receiptId, setReceiptId] = useState('');
  const [receiptSha256, setReceiptSha256] = useState('');
  const [selected, setSelected] = useState('');
  const [reference, setReference] = useState('');
  const [ack, setAck] = useState(false);
  const [prepAck, setPrepAck] = useState(false);
  const live = useRef(false);
  const inFlight = useRef(false);
  const refresh = async () => {
    const result = await taxEngineService.externalReturnStatus(returnVersionId);
    if (live.current) setState(result);
  };
  useEffect(() => {
    live.current = true;
    void refresh().catch(e => { if (live.current) setMessage({ text: taxEngineMessage(e), error: true }); });
    return () => { live.current = false; };
    // Mounted with a key per return package.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnVersionId, pkg.packageId]);
  const run = async (action: () => Promise<unknown>, text: string) => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage(null);
    try {
      await action();
      if (!live.current) return;
      setReceiptId(''); setReceiptSha256(''); setSelected(''); setReference(''); setAck(false); setPrepAck(false);
      setMessage({ text, error: false });
      try { await refresh(); } catch (e) {
        if (live.current) { setState(null); setMessage({ text: text + ' ' + taxEngineMessage(e), error: true }); }
      }
    } catch (e) {
      if (live.current) { setState(null); setMessage({ text: taxEngineMessage(e), error: true }); }
    } finally { inFlight.current = false; if (live.current) setBusy(false); }
  };
  const base = 'external-' + pkg.packageId;
  const commissioned = state?.signatureProvider;
  const current = state?.packageCurrent && state.packageId === pkg.packageId && !!state.formsSha256;
  const candidate = state?.items.find(item => item.evidenceId === selected && item.status === 'RECORDED_UNVERIFIED'
    && item.providerId === commissioned?.providerId && item.configVersion === commissioned?.configVersion);
  const validReceipt = /^[A-Za-z0-9_.:-]{1,128}$/.test(receiptId) && /^[a-f0-9]{64}$/.test(receiptSha256);
  return <section aria-label="External signature evidence and filing preparation">
    <h4>External evidence review</h4>
    <p>Record references to independently reviewed provider receipts only. TaxGuard does not verify a provider signature, send a return, or confirm government acceptance here.</p>
    {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    <button type="button" disabled={busy} onClick={() => void run(refresh, 'External evidence status refreshed.')}>Refresh evidence status</button>
    {!state ? <p>External evidence status unavailable until confirmed.</p> : <>
      <p>{state.attestedSigners} of {state.requiredSigners} named signers have manually attested evidence.</p>
      {!current && <p role="alert">This package is not current. No further evidence or filing preparation is permitted.</p>}
      {!commissioned && <p>No commissioned signature provider is available.</p>}
      {current && commissioned && <fieldset disabled={busy}>
        <legend>Record an unverified receipt</legend>
        <label htmlFor={base+'-signer'}>Named signer</label>
        <select id={base+'-signer'} value={signer} onChange={e => setSigner(e.target.value)}>
          <option value="">Choose signer</option>{pkg.signerUids.map(uid => <option key={uid} value={uid}>{uid}</option>)}
        </select>
        <label htmlFor={base+'-receipt'}>Provider event reference</label>
        <input id={base+'-receipt'} maxLength={128} value={receiptId} onChange={e => setReceiptId(e.target.value)} />
        <label htmlFor={base+'-digest'}>Receipt SHA-256</label>
        <input id={base+'-digest'} maxLength={64} value={receiptSha256} onChange={e => setReceiptSha256(e.target.value)} />
        <button type="button" disabled={!pkg.signerUids.includes(signer) || !validReceipt}
          onClick={() => void run(() => taxEngineService.recordExternalSignature(returnVersionId, { ...commissioned,
            packageId: pkg.packageId, formsSha256: state.formsSha256!, signerUid: signer, receiptId, receiptSha256 }), 'Receipt recorded as unverified.')}>Record receipt</button>
      </fieldset>}
      {state.items.length > 0 && <ul aria-label="Recorded evidence">{state.items.map(item =>
        <li key={item.evidenceId}>{item.signerUid}: {item.receiptId} — {item.status === 'ATTESTED' ? 'manually attested' : item.status === 'REJECTED' ? 'rejected' : 'unverified'}</li>)}</ul>}
      {current && commissioned && <fieldset disabled={busy}>
        <legend>Independent receipt review</legend>
        <label htmlFor={base+'-evidence'}>Unverified receipt</label>
        <select id={base+'-evidence'} value={selected} onChange={e => { setSelected(e.target.value); setAck(false); }}>
          <option value="">Choose receipt</option>{state.items.filter(item => item.status === 'RECORDED_UNVERIFIED'
            && item.providerId === commissioned.providerId && item.configVersion === commissioned.configVersion).map(item =>
            <option key={item.evidenceId} value={item.evidenceId}>{item.receiptId} ({item.signerUid})</option>)}
        </select>
        {candidate && <p>Recorded by {candidate.recordedBy}. Receipt SHA-256: {candidate.receiptSha256}.</p>}
        <label htmlFor={base+'-reference'}>Independent review reference</label>
        <input id={base+'-reference'} maxLength={250} value={reference} onChange={e => setReference(e.target.value)} />
        <label><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /> I independently checked this receipt against its provider record, the named signer and the current return.</label>
        <button type="button" disabled={!candidate || !ack || reference.trim().length < 10}
          onClick={() => candidate && void run(() => taxEngineService.reviewExternalSignature(returnVersionId, { evidenceId: candidate.evidenceId,
            receiptSha256: candidate.receiptSha256, decision: 'ATTESTED', reviewReference: reference.trim() }), 'Manual attestation recorded. Signature verification remains unavailable.')}>Attest receipt</button>
        <button type="button" disabled={!candidate || reference.trim().length < 10}
          onClick={() => candidate && void run(() => taxEngineService.reviewExternalSignature(returnVersionId, { evidenceId: candidate.evidenceId,
            receiptSha256: candidate.receiptSha256, decision: 'REJECTED', reviewReference: reference.trim() }), 'Receipt rejected.')}>Reject receipt</button>
      </fieldset>}
      <h4>Filing preparation</h4>
      {state.preparationId ? <p>{state.preparationCurrent ? 'Prepared, not transmitted.' : 'Prior preparation is no longer current.'}</p> :
        !state.filingProvider ? <p>No commissioned filing provider is available.</p> :
          current && commissioned && <fieldset disabled={busy}>
            <legend>Prepare filing metadata only</legend>
            <label><input type="checkbox" checked={prepAck} onChange={e => setPrepAck(e.target.checked)} /> I understand this does not transmit or file the return.</label>
            <button type="button" disabled={!prepAck || state.requiredSigners < 1 || state.attestedSigners !== state.requiredSigners}
              onClick={() => void run(() => taxEngineService.prepareExternalFiling(returnVersionId, { ...state.filingProvider!,
                packageId: pkg.packageId, formsSha256: state.formsSha256!, acknowledgePreparationOnly: true }), 'Filing metadata prepared. Nothing was transmitted.')}>Prepare filing metadata</button>
          </fieldset>}
      <p>Return use: blocked. Filing: not transmitted.</p>
    </>}
  </section>;
}
