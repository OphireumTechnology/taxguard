import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onboardingApi, onboardingMessage, PROFILE_FIELDS, profileValueText, type OnboardingView, type ProfileChange, type ProfileField, type ProfileValue } from '../../services/onboardingApi';

/**
 * The stored profile of a signed-in client and its corrections. An approved record is locked: the client asks for a
 * change with a reason and the practice decides. Only the last four digits of an identification number are ever entered.
 * When the stored record cannot be read either, the caller's own message is shown.
 */
const STATUS: Record<ProfileChange['status'], string> = { PENDING: 'Waiting for the practice', APPROVED: 'Approved', REJECTED: 'Not approved', WITHDRAWN: 'Withdrawn' };
const input = 'mt-1 w-full rounded-md border border-slate-600 bg-[#0B1F36] px-3 py-2 text-sm text-white';
const button = 'rounded-lg bg-[#D4A843] px-4 py-2 text-sm font-bold text-[#071A2E] disabled:opacity-50';
const recorded = (v: OnboardingView, field: ProfileField): ProfileValue => field === 'legalName' ? { legalName: v.legalName }
  : field === 'address' ? { ...v.address } : field === 'representative' ? { repName: v.representative?.fullName ?? null, repTitle: v.representative?.title ?? null }
    : { tinType: v.tinType, tinLast4: v.tinMasked?.slice(-4) ?? null };

export const DurableProfilePanel: React.FC<{ fallback: React.ReactElement }> = ({ fallback }) => {
  const [view, setView] = useState<OnboardingView | null>(null);
  const [changes, setChanges] = useState<ProfileChange[]>([]);
  const [failed, setFailed] = useState(false);
  const [field, setField] = useState<ProfileField | ''>('');
  const [value, setValue] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  // The same request sent twice must stay one request, so its key is kept until the content changes or it is confirmed.
  const attempt = useRef<{ content: string; key: string } | null>(null);
  const load = useCallback(async () => {
    const [record, list] = await Promise.all([onboardingApi.mine(), onboardingApi.changes()]);
    setView(record); setChanges(list.items);
  }, []);
  useEffect(() => { load().catch(() => setFailed(true)); }, [load]);

  if (failed) return fallback;
  if (!view) return <p role="status" className="p-6 text-slate-300">Loading your recorded profile…</p>;
  const fields = (Object.keys(PROFILE_FIELDS) as ProfileField[]).filter(f => f !== 'representative' || view.taxpayerType === 'entity');
  const act = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setNotice(null);
    try { await work(); setNotice({ error: false, text: done }); await load().catch(() => setNotice({ error: true, text: done + ' The list could not be refreshed. Reload the page.' })); }
    catch (e) { setNotice({ error: true, text: onboardingMessage(e) }); }
    finally { setBusy(false); }
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!field || busy) return;
    const content = JSON.stringify([field, value, reason]);
    if (attempt.current?.content !== content) attempt.current = { content, key: crypto.randomUUID() };
    const { key } = attempt.current;
    // The form is emptied before the confirmation appears, so it never clears what is typed next.
    await act(async () => { await onboardingApi.requestChange(key, field, value, reason); attempt.current = null; setField(''); setValue({}); setReason(''); }, 'Your request was sent to the practice.');
  };

  return (
    <section aria-labelledby="durable-profile-title" className="space-y-5 rounded-2xl border border-[#1E3A5F] bg-[#071A2E] p-6 text-slate-100">
      <h2 id="durable-profile-title" className="text-xl font-bold text-white">Your recorded profile</h2>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        {fields.map(f => <div key={f}><dt className="text-slate-400">{PROFILE_FIELDS[f].label}</dt>
          <dd>{Object.values(recorded(view, f)).some(Boolean) ? profileValueText(f, recorded(view, f)) : 'Not recorded'}</dd></div>)}
      </dl>
      {view.status !== 'APPROVED' ? <p>Your onboarding is not approved yet. You can still edit these details in Stage 01.</p> : (
        <form aria-label="Ask for a change" onSubmit={send} className="rounded-xl border border-slate-700 p-4">
          <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">What changed?
            <select required className={input} value={field} onChange={e => { setField(e.target.value as ProfileField | ''); setValue({}); }}>
              <option value="">Select</option>{fields.map(f => <option key={f} value={f}>{PROFILE_FIELDS[f].label}</option>)}
            </select></label>
          {field && Object.entries(PROFILE_FIELDS[field].parts).map(([part, label]) => <label key={part} className="text-sm">New {label.toLowerCase().replace('zip', 'ZIP')}
            {part === 'tinType' ? <select required className={input} value={value[part] ?? ''} onChange={e => setValue({ ...value, [part]: e.target.value })}><option value="">Select</option><option>SSN</option><option>ITIN</option><option>EIN</option></select>
              : <input required className={input} autoComplete="off" value={value[part] ?? ''} onChange={e => setValue({ ...value, [part]: e.target.value })}
                {...(part === 'tinLast4' ? { inputMode: 'numeric' as const, pattern: '[0-9]{4}', maxLength: 4 } : { maxLength: part === 'state' ? 2 : part === 'postalCode' ? 10 : 255 })} />}</label>)}
          {field && <>
            <label className="text-sm sm:col-span-2">Reason<input required className={input} minLength={10} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} /></label>
            <p className="text-xs text-slate-400 sm:col-span-2">{field === 'address' ? 'Never enter a full identification number.' : 'Upload a document that proves the change under Documents, in the category Identity. Never enter a full identification number.'}</p>
            <div className="sm:col-span-2"><button type="submit" disabled={busy} className={button}>Send request</button></div>
          </>}
          </fieldset>
        </form>
      )}
      {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'text-sm text-rose-300' : 'text-sm text-emerald-300'}>{notice.text}</p>}
      {changes.length > 0 && <section aria-labelledby="profile-changes-title">
        <h3 id="profile-changes-title" className="font-semibold text-white">Your requests</h3>
        <ul className="mt-2 space-y-3 text-sm">{changes.map(q => <li key={q.changeId} className="rounded-xl border border-slate-700 p-3">
          <p><strong>{PROFILE_FIELDS[q.field].label}</strong> · {STATUS[q.status]} · {q.requestedAt.slice(0, 10)}</p>
          <p>From {profileValueText(q.field, q.previous)} to {profileValueText(q.field, q.proposed)}</p>
          {q.clientNote && <p className="text-amber-200">Practice note: {q.clientNote}</p>}
          {q.status === 'PENDING' && <button type="button" disabled={busy} className="mt-2 underline" aria-label={`Withdraw the change of ${PROFILE_FIELDS[q.field].label.toLowerCase()}`}
            onClick={() => void act(() => onboardingApi.withdrawChange(q), 'Your request was withdrawn.')}>Withdraw</button>}
        </li>)}</ul>
      </section>}
    </section>
  );
};
