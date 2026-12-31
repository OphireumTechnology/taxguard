import React, { useEffect, useRef, useState } from 'react';
import { apiEndpoint } from '../../config/apiEndpoint';
import { BrandedDatePicker } from '../ui/BrandedDatePicker';
import { InternationalPhoneInput } from '../common/InternationalPhoneInput';
import { isIntakeStorablePhone } from '../../utils/phoneFormat';
import { COMPANY_CONTACT } from '../../config/companyBranding';
import {
  clearPricingConsultationDraft,
  readPricingConsultationDraft,
  type PricingConsultationDraft,
} from '../../config/pricingConsultationBridge';

const TOPICS: Array<[string, string]> = [['INDIVIDUAL_TAX', 'Individual tax'], ['BUSINESS_TAX', 'Business tax'], ['TAX_PLANNING', 'Tax planning'],
  ['BOOKKEEPING', 'Bookkeeping'], ['IRS_NOTICE', 'IRS or state notice'], ['OTHER', 'Something else']];
const PARTS: Array<[string, string]> = [['MORNING', 'Morning'], ['AFTERNOON', 'Afternoon'], ['EVENING', 'Evening']];
const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const isoDay = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const newKey = () => 'cs-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2));
const field = 'w-full rounded-lg border border-[rgba(148,163,184,0.25)] bg-[#102D4F] px-3 py-2 text-sm text-white';

export function consultationErrorText(code?: string) {
  switch (code) {
    case 'CONSULTATION_RATE_LIMITED': return 'Too many requests were sent recently. Please try again later or call the office.';
    case 'CONSULTATION_CONSENT_REQUIRED': return 'Please confirm the consent statement.';
    case 'CONSULTATION_INPUT_INVALID': return 'Please check your details: a valid e-mail, a phone number if you prefer a call, and dates within the next four months.';
    case 'CONSULTATION_TOO_LARGE': return 'Your message is too long.';
    case 'CONSULTATION_PHONE_FORMAT': return 'Please enter the telephone number without an extension (digits, spaces, +, -, parentheses); add any extension to your message.';
    case 'CONSULTATION_UNAVAILABLE': case 'CONSULTATION_STORE_UNAVAILABLE': case 'API_NOT_RELEASED':
      return `Online consultation requests are not available right now. Please call the office at ${COMPANY_CONTACT.phoneDisplay} or e-mail ${COMPANY_CONTACT.email}.`;
    default: return `Your request was not received. Please try again or call the office at ${COMPANY_CONTACT.phoneDisplay}.`;
  }
}

/** Answers that mean online intake is closed (the production API stays closed until the owner approves the cutover). */
export function isIntakeUnavailable(httpStatus: number, code?: string) {
  return httpStatus === 503 || code === 'API_NOT_RELEASED' || code === 'CONSULTATION_UNAVAILABLE' || code === 'CONSULTATION_STORE_UNAVAILABLE';
}

/**
 * The existing fallback when online intake is unavailable: the office telephone and e-mail. Nothing is sent or stored
 * by the page; the visitor contacts the practice directly.
 */
export function ConsultationFallback() {
  return <section role="status" aria-label="Online consultation requests unavailable"
    className="space-y-3 rounded-2xl border border-[rgba(212,168,67,0.4)] bg-[#0D2745] p-6 text-sm text-[#F8FAFC]">
    <h2 className="font-serif text-xl font-bold">Request a consultation by phone or e-mail</h2>
    <p className="text-[#A9B7C8]">Online consultation requests are temporarily unavailable. You can still request a consultation directly: our team will arrange a time with you.</p>
    <ul className="space-y-2">
      <li><a href={COMPANY_CONTACT.phoneHref} className="font-semibold text-[#E5B552] hover:underline">Call {COMPANY_CONTACT.phoneDisplay}</a></li>
      <li><a href={`mailto:${COMPANY_CONTACT.email}?subject=${encodeURIComponent('Consultation request')}`} className="font-semibold text-[#E5B552] hover:underline">E-mail {COMPANY_CONTACT.email}</a></li>
    </ul>
    <p className="text-xs text-[#A9B7C8]">Please do not send tax documents or identification numbers by e-mail.</p>
  </section>;
}

/**
 * Public consultation request (proposal 043). Sends a request only: no account, no booking, no
 * e-mail. The server validates, rate-limits and stores it; staff contact the visitor to confirm.
 */
export function ConsultationRequestForm() {
  const [consent, setConsent] = useState<{ version: string; text: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [pricingDraft, setPricingDraft] = useState<PricingConsultationDraft | null>(() => readPricingConsultationDraft());
  const [f, setF] = useState(() => {
    const draft = readPricingConsultationDraft();
    return {
      fullName: '',
      email: '',
      phone: '',
      preferredContact: 'EMAIL',
      topic: String(draft?.topic || 'INDIVIDUAL_TAX'),
      modePreference: 'REMOTE',
      message: draft?.prefilledMessage || '',
      windows: [{ date: '', partOfDay: 'MORNING' }],
      agreed: false,
      website: '',
    };
  });
  const [state, setState] = useState<{ status: 'idle' | 'sending' | 'sent' | 'error'; text?: string; reference?: string }>({ status: 'idle' });
  const key = useRef(newKey());
  useEffect(() => {
    fetch(apiEndpoint('/api/public/consultation-requests/consent'), { cache: 'no-store', credentials: 'omit' })
      .then(r => r.ok ? r.json() : Promise.reject(r)).then(setConsent).catch(() => setUnavailable(true));
  }, []);
  const set = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); key.current = newKey(); if (state.status === 'error') setState({ status: 'idle' }); };
  const dismissPricingDraft = () => {
    clearPricingConsultationDraft();
    setPricingDraft(null);
    set({ message: '' });
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent || state.status === 'sending') return;
    if (!f.agreed) { setState({ status: 'error', text: consultationErrorText('CONSULTATION_CONSENT_REQUIRED') }); return; }
    // The server stores the phone under a strict database rule; an extension or other text would be refused there.
    if (f.phone.trim() && !isIntakeStorablePhone(f.phone)) { setState({ status: 'error', text: consultationErrorText('CONSULTATION_PHONE_FORMAT') }); return; }
    setState({ status: 'sending' });
    try {
      const r = await fetch(apiEndpoint('/api/public/consultation-requests'), { method: 'POST', cache: 'no-store', credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key.current },
        body: JSON.stringify({ fullName: f.fullName.trim(), email: f.email.trim(), ...(f.phone.trim() ? { phone: f.phone.trim() } : {}), preferredContact: f.preferredContact,
          topic: f.topic, modePreference: f.modePreference, preferredWindows: f.windows.filter(w => w.date), timezone: zone, ...(f.message.trim() ? { message: f.message.trim() } : {}),
          consent: true, consentVersion: consent.version, website: f.website }) });
      const data = await r.json().catch(() => null);
      if (isIntakeUnavailable(r.status, data?.code)) { setUnavailable(true); setState({ status: 'idle' }); return; }
      if (!r.ok || !data?.received) { setState({ status: 'error', text: consultationErrorText(data?.code) }); return; }
      clearPricingConsultationDraft();
      setPricingDraft(null);
      setState({ status: 'sent', reference: data.reference });
    } catch { setState({ status: 'error', text: consultationErrorText() }); }
  };
  if (unavailable) return <ConsultationFallback />;
  if (state.status === 'sent') return <section role="status" aria-label="Consultation request received" className="space-y-2 rounded-2xl border border-[rgba(212,168,67,0.4)] bg-[#0D2745] p-6 text-sm text-[#F8FAFC]">
    <h2 className="font-serif text-xl font-bold">Request received</h2>
    <p>Thank you. Our team reviews every request and will contact you to confirm a time. No appointment is booked until we do.</p>
    {state.reference && <p>Your reference: <strong>{state.reference}</strong></p>}
  </section>;
  return <form aria-label="Consultation request" onSubmit={submit} noValidate className="space-y-4 rounded-2xl border border-[rgba(148,163,184,0.18)] bg-[#0D2745] p-6 text-sm text-[#F8FAFC]">
    <h2 className="font-serif text-xl font-bold">Request a consultation</h2>
    <p className="text-[#A9B7C8]">This sends a request to the practice. It does not create an account or book a time.</p>
    {pricingDraft && (
      <div className="rounded-xl border border-[rgba(212,168,67,0.4)] bg-[#071A2E] p-4 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[#E1BB60]">
            Pricing Estimate Attached · Ref {pricingDraft.reference}
          </span>
          <button
            type="button"
            onClick={dismissPricingDraft}
            className="text-[#A9B7C8] hover:text-white underline"
          >
            Clear
          </button>
        </div>
        <div className="text-slate-200">{pricingDraft.engagementScopeSummary}</div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#A9B7C8] tabular-nums">
          {pricingDraft.estimatedOneTimeDisplay && <span>One-time / initial: {pricingDraft.estimatedOneTimeDisplay}</span>}
          {pricingDraft.estimatedMonthlyDisplay && <span>Monthly: {pricingDraft.estimatedMonthlyDisplay}</span>}
          {pricingDraft.estimatedAnnualDisplay && <span>Annual estimate: {pricingDraft.estimatedAnnualDisplay}</span>}
        </div>
      </div>
    )}
    {state.status === 'error' && <p role="alert" className="text-red-300">{state.text}</p>}
    <label className="block">Full name<input className={field} required minLength={2} maxLength={120} autoComplete="name" value={f.fullName} onChange={e => set({ fullName: e.target.value })} /></label>
    <label className="block">E-mail<input className={field} type="email" required maxLength={254} autoComplete="email" value={f.email} onChange={e => set({ email: e.target.value })} /></label>
    <div className="block"><label htmlFor="consultation-phone" className="block mb-1">Phone (optional)</label><InternationalPhoneInput id="consultation-phone" value={f.phone} onChange={val => set({ phone: val })} variant="dark" placeholder={COMPANY_CONTACT.phoneDisplay} aria-label="Phone (optional)" /></div>
    <label className="block">How should we contact you?<select className={field} value={f.preferredContact} onChange={e => set({ preferredContact: e.target.value })}>
      <option value="EMAIL">E-mail</option><option value="PHONE">Phone</option></select></label>
    <label className="block">Topic<select className={field} value={f.topic} onChange={e => set({ topic: e.target.value })}>{TOPICS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    <label className="block">Meeting preference<select className={field} value={f.modePreference} onChange={e => set({ modePreference: e.target.value })}>
      <option value="REMOTE">Video call</option><option value="PHONE">Phone call</option><option value="IN_PERSON">In person</option></select></label>
    <fieldset className="space-y-2"><legend>When are you generally available? (up to three, times in {zone})</legend>
      {f.windows.map((w, i) => <div key={i} className="flex flex-wrap gap-2">
        <BrandedDatePicker id={'consultation-window-date-' + i} label="Date" ariaLabel={'Preferred date ' + (i + 1)} value={w.date} minDate={isoDay(0)} maxDate={isoDay(120)}
          onChange={date => set({ windows: f.windows.map((x, j) => j === i ? { ...x, date } : x) })} />
        <label>Time of day<select className={field} value={w.partOfDay} onChange={e => set({ windows: f.windows.map((x, j) => j === i ? { ...x, partOfDay: e.target.value } : x) })}>
          {PARTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>)}
      {f.windows.length < 3 && <button type="button" onClick={() => set({ windows: [...f.windows, { date: '', partOfDay: 'MORNING' }] })}>Add another time</button>}
    </fieldset>
    <label className="block">Anything we should know? (optional; no account numbers or tax IDs, please)<textarea className={field} maxLength={1000} value={f.message} onChange={e => set({ message: e.target.value })} /></label>
    {/* Honeypot for automated submissions; hidden from people and assistive technology. */}
    <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
      <label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={e => set({ website: e.target.value })} /></label>
    </div>
    {consent && <label className="flex gap-2"><input type="checkbox" checked={f.agreed} onChange={e => set({ agreed: e.target.checked })} /><span>{consent.text}</span></label>}
    <button type="submit" disabled={!consent || state.status === 'sending'} className="rounded-lg bg-[#D4A843] px-4 py-2 font-bold text-[#06182B] disabled:opacity-50">{state.status === 'sending' ? 'Sending…' : 'Send request'}</button>
  </form>;
}
