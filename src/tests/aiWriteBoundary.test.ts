import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// AI agents advise; people decide. The AI code may record its own runs, advice and the decisions of people about that
// advice, and nothing else: no return, invoice, payment, approval or filing. Any new write has to be added here knowingly.
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : /\.ts$/.test(e.name) ? [path.join(dir, e.name)] : []);
const code = files('src/server/ai').map(file => ({ file: file.replace(/\\/g, '/'), text: fs.readFileSync(file, 'utf8') }));
const WRITE = /\b(?:INSERT\s+INTO|UPDATE(?!\s+(?:SET|OF|SKIP|NOWAIT)\b)|DELETE\s+FROM|MERGE\s+INTO|TRUNCATE(?:\s+TABLE)?)\s+((?:public\.)?[a-z_]+)/g;

describe('what the AI code can change', () => {
  it('writes only to tables of the AI itself', () => {
    const writes = code.flatMap(({ file, text }) => [...text.matchAll(WRITE)].map(m => ({ file, table: m[1].replace('public.', '') })));
    expect(writes.length).toBeGreaterThan(25); // the search still finds the writes
    // The one exception: the store adds an entry to the audit log with every result and decision.
    expect(writes.filter(w => !/^(?:ai|taxguard_ai)_/.test(w.table))).toEqual([{ file: 'src/server/ai/workforce/sqlWorkforceStore.ts', table: 'taxguard_audit_log' }]);
  });
  it('can only add to the audit log, never change or remove an entry', () => {
    const uses = code.flatMap(({ text }) => [...text.matchAll(/(\w+\s+\w+)\s+(?:public\.)?taxguard_audit_log/g)].map(m => m[1]));
    expect(uses).toEqual(['INSERT INTO']);
  });
  it('calls no database function that acts on a case, and starts no program', () => {
    expect(code.flatMap(({ file, text }) => [...text.matchAll(/\.rpc\(|child_process|\beval\(|new Function\(/g)].map(m => `${file} ${m[0]}`))).toEqual([]);
  });
  it('reaches the network only through the two reviewed model connections', () => {
    const senders = code.filter(({ text }) => /\bfetch\(|fetchImpl\(|new OpenAI\(|https?\.request\(|axios/.test(text)).map(c => c.file);
    expect(senders.sort()).toEqual(['src/server/ai/OpenAIReasoningProvider.ts', 'src/server/ai/gateway/LocalInferenceProviderAdapter.ts']);
  });
});
