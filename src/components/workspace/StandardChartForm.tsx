import React, { useState } from 'react';

const RETURNS: Array<[string, string]> = [['1040_SCHED_C', 'Sole proprietor (1040, Schedule C)'], ['1065', 'Partnership (1065)'], ['1120S', 'S corporation (1120-S)'], ['1120', 'C corporation (1120)']];
/** Shown while a client has no accounts: the ledger cannot be used before a chart exists. Existing accounts are never replaced. */
export function StandardChartForm({ busy, onCreate }: { busy: boolean; onCreate: (formTarget: string) => void }) {
  const [target, setTarget] = useState('');
  return <form aria-label="Create the standard chart of accounts" onSubmit={e => { e.preventDefault(); onCreate(target); }}>
    <h3>Chart of accounts</h3>
    <p role="status">This client has no accounts yet. Create the standard chart to start; the reviewer can add or close accounts later.</p>
    <label>Business type<select required value={target} onChange={e => setTarget(e.target.value)}><option value="">Select a type</option>{RETURNS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
    <button type="submit" disabled={busy || !target}>Create standard chart</button>
  </form>;
}
