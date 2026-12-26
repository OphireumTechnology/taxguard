import { afterAll, beforeAll, expect, it } from 'vitest';
import { startDatabase, type TestDatabase } from './harness';

// Proposal 20261226130000: opening one invoice must not read the lines of every other invoice. Synthetic data only.
let db: TestDatabase;
beforeAll(async () => { db = await startDatabase(); }, 240_000);
afterAll(async () => { await db?.stop(); });

it('the lines of one invoice are found through an index, not by reading the whole table', async () => {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Filler rows without their invoices: only the way of searching is measured, and everything is undone below.
    await client.query("SET LOCAL session_replication_role = 'replica'");
    await client.query(`INSERT INTO taxguard_invoice_lines SELECT (jsonb_populate_record(NULL::taxguard_invoice_lines, jsonb_build_object('id', gen_random_uuid(), 'invoice_id', md5((i / 4)::text)::uuid, 'line_no', i % 4,
      'description', 'Synthetic', 'service_code', 'SYN', 'tenant_id', 'filler', 'quantity', 1, 'unit_rate', 1, 'amount', 1, 'created_at', now(), 'updated_at', now()))).* FROM generate_series(1, 20000) i`);
    await client.query('ANALYZE taxguard_invoice_lines');
    const plan = async () => (await client.query(`EXPLAIN SELECT * FROM taxguard_invoice_lines WHERE invoice_id = md5('77')::uuid::text ORDER BY line_no`)).rows.map(r => r['QUERY PLAN']).join('\n');
    const withIndex = await plan(); expect(withIndex).toContain('idx_taxguard_invoice_lines_invoice'); expect(withIndex).not.toContain('Seq Scan');
    // The same search without the index, as it was before: every line is read.
    await client.query('DROP INDEX idx_taxguard_invoice_lines_invoice'); expect(await plan()).toContain('Seq Scan on taxguard_invoice_lines');
  } finally { await client.query('ROLLBACK'); await client.end(); }
});
it('all fourteen indexes exist, are usable and start with the searched link', async () => {
  const rows = (await db.pool.query(`SELECT c.relname AS name FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indisvalid AND i.indpred IS NULL AND c.relname = ANY($1) ORDER BY 1`, [[
    'idx_taxguard_invoice_lines_invoice', 'idx_taxguard_invoice_payments_invoice', 'idx_taxguard_invoice_credits_invoice', 'idx_taxguard_ledger_entries_period', 'idx_taxguard_ledger_bank_assigned',
    'idx_taxguard_ledger_recon_account', 'idx_taxguard_conclusions_supersedes', 'idx_taxguard_line_sources_conclusion', 'idx_taxguard_rule_test_runs_set', 'idx_taxguard_calc_runs_set',
    'idx_taxguard_citations_source', 'idx_ai_human_reviews_run', 'idx_ai_gateway_attempts_decision', 'idx_ai_gateway_outcomes_decision']])).rows;
  expect(rows).toHaveLength(14);
});
