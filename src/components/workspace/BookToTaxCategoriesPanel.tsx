import React, { useCallback, useEffect, useRef, useState } from 'react';
import { bookToTaxApi, bookToTaxMessage, RETURN_FAMILIES } from '../../services/bookToTaxService';

/** The firm's own groupings for book-to-tax workpapers. The server decides who may save; no form line or tax rule is implied. */
export function BookToTaxCategoriesPanel() {
  const [family, setFamily] = useState('1040');
  const [list, setList] = useState<{ status: 'loading' | 'ready' | 'error'; items: Array<{ categoryCode: string; label: string }>; message?: string }>({ status: 'loading', items: [] });
  const [form, setForm] = useState({ categoryCode: '', label: '', referenceText: '' });
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(family); latest.current = family;
  const load = useCallback(() => {
    bookToTaxApi.categories(family).then(r => { if (latest.current === family) setList({ status: 'ready', items: r.items }); })
      .catch(e => { if (latest.current === family) setList({ status: 'error', items: [], message: bookToTaxMessage(e) }); });
  }, [family]);
  useEffect(() => { setList({ status: 'loading', items: [] }); load(); }, [load]);
  const save = async () => {
    if (busy) return;
    setBusy(true); setNotice(null);
    try { await bookToTaxApi.saveCategory({ returnFamily: family, ...form, categoryCode: form.categoryCode.trim().toUpperCase() });
      setNotice({ error: false, text: 'Category saved.' }); setForm({ categoryCode: '', label: '', referenceText: '' }); load(); }
    catch (e) { setNotice({ error: true, text: bookToTaxMessage(e) }); } finally { setBusy(false); }
  };
  return <section aria-labelledby="b2t-categories-heading">
    <h3 id="b2t-categories-heading">Book-to-tax categories</h3>
    <p>The firm's groupings that accounts are mapped to in a workpaper. They assert no form line and no tax rule.</p>
    <label>Categories for return family<select value={family} onChange={e => { setFamily(e.target.value); setNotice(null); }}>{RETURN_FAMILIES.map(f => <option key={f}>{f}</option>)}</select></label>
    {list.status === 'loading' && <p role="status">Loading categories…</p>}
    {list.status === 'error' && <p role="alert">{list.message}</p>}
    {list.status === 'ready' && (list.items.length ? <ul aria-label="Defined categories">{list.items.map(c => <li key={c.categoryCode}>{c.categoryCode} · {c.label}</li>)}</ul> : <p>No categories are defined for {family}.</p>)}
    <form aria-label="Book-to-tax category" onSubmit={e => { e.preventDefault(); void save(); }}>
      <label>Category code<input required pattern="[A-Za-z0-9_]{2,48}" title="2 to 48 letters, digits or underscores" value={form.categoryCode} onChange={e => setForm({ ...form, categoryCode: e.target.value })} /></label>
      <label>Category name<input required minLength={2} maxLength={160} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} /></label>
      <label>Firm reference (optional)<input maxLength={255} value={form.referenceText} onChange={e => setForm({ ...form, referenceText: e.target.value })} /></label>
      <p>Saving a code that exists changes its name.</p>
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save category'}</button>
    </form>
    {notice && <p role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </section>;
}
