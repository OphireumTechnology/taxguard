export interface BankRow { transactionDate: string; description: string; amount: number; externalTransactionId?: string }
export const MAX_BANK_ROWS = 1000;

/** One record per line; quoted fields may hold the separator, a doubled quote or a line break. */
function records(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0], separator = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',';
  const out: string[][] = []; let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
    else if (c === '"' && !field.trim()) { quoted = true; field = ''; }
    else if (c === separator) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); out.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (quoted) throw new Error('A quotation mark is not closed.');
  row.push(field); out.push(row);
  return out.map(r => r.map(f => f.trim())).filter(r => r.some(Boolean));
}
/** YYYY-MM-DD, or the United States order MM/DD/YYYY. Anything else, and a day that does not exist, is refused. */
function isoDate(value: string): string | null {
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  const iso = us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : value;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + 'T00:00:00Z') : null;
  return parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : null;
}
/** 1234.56, -1,234.56, $12.00 or (12.00) for money out. Never rounded: more than two decimals is refused. */
function amountOf(value: string): number | null {
  const m = /^(\()?(-)?\$?(-)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(\))?$/.exec(value.replace(/\s/g, ''));
  if (!m || Boolean(m[1]) !== Boolean(m[6]) || [m[1], m[2], m[3]].filter(Boolean).length > 1) return null;
  const size = Number(m[4].replace(/,/g, '') + (m[5] ?? ''));
  return size > 9_999_999_999 ? null : m[1] || m[2] || m[3] ? -size : size;
}
/** Reads a bank export with the columns date, description, amount and, when the bank gives one, reference. All rows or none. */
export function parseBankRows(text: string): { rows: BankRow[]; errors: string[] } {
  let all: string[][];
  try { all = records(text.replace(/^\uFEFF/, '')); } catch (e) { return { rows: [], errors: [(e as Error).message] }; }
  const head = (all.shift() ?? []).map(h => h.toLowerCase());
  const column = (...names: string[]) => head.findIndex(h => names.includes(h));
  const at = { date: column('date', 'transaction date'), description: column('description', 'memo'), amount: column('amount'), reference: column('reference', 'transaction id', 'id') };
  if (at.date < 0 || at.description < 0 || at.amount < 0) return { rows: [], errors: ['The first line must name the columns: Date, Description, Amount and optionally Reference.'] };
  if (!all.length) return { rows: [], errors: ['There are no transactions below the column names.'] };
  if (all.length > MAX_BANK_ROWS) return { rows: [], errors: [`Import at most ${MAX_BANK_ROWS} transactions at a time; this has ${all.length}.`] };
  const rows: BankRow[] = [], errors: string[] = [], seen = new Set<string>();
  all.forEach((r, i) => {
    const date = isoDate(r[at.date] ?? ''), description = r[at.description] ?? '', amount = amountOf(r[at.amount] ?? ''), reference = at.reference < 0 ? '' : r[at.reference] ?? '';
    const problem = !date ? 'the date is not a real day written as YYYY-MM-DD or MM/DD/YYYY' : !description || description.length > 500 ? 'the description is empty or longer than 500 characters'
      : !amount ? 'the amount is not a number other than zero with at most two decimals' : reference.length > 128 ? 'the reference is longer than 128 characters'
        : reference && seen.has(reference) ? 'the reference appears twice' : '';
    if (problem) { errors.push(`Transaction ${i + 1}: ${problem}.`); return; }
    if (reference) seen.add(reference);
    rows.push({ transactionDate: date!, description, amount: amount!, ...(reference ? { externalTransactionId: reference } : {}) });
  });
  return errors.length ? { rows: [], errors } : { rows, errors };
}
