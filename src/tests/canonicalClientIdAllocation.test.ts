import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTaxGuardDatabase, type TaxGuardDatabase } from '../server/db/database';
import { allocateCanonicalClientId, formatCanonicalClientId } from '../server/routes/clientRegistration.routes';

// Master Recovery 7.9 Phase 03: the experimental registration router must issue the canonical client ID
// (taxguard_provision_client_identity, proposal 20261012060000), never the former random TG-YYYY-XXXXXX form.
const CANONICAL = /^[A-Z0-9]{3,9}$/;

describe('canonical client ID format', () => {
  it('matches the SQL allocator at every block boundary', () => {
    expect([1, 7, 999, 1000, 123456, 999_999_999].map(formatCanonicalClientId))
      .toEqual(['001', '007', '999', '1000', '123456', '999999999']);
    expect(formatCanonicalClientId(1_000_000_000)).toBe('A00000000');
    expect(formatCanonicalClientId(1_000_000_000 + 100_000_000 - 1)).toBe('A99999999');
    expect(formatCanonicalClientId(1_000_000_000 + 100_000_000)).toBe('B00000000');
    expect(formatCanonicalClientId(1_000_000_000 + 26 * 100_000_000)).toBe('AA0000000');
    for (const n of [1, 999, 1000, 999_999_999, 1_000_000_000, 3_600_000_000]) {
      const id = formatCanonicalClientId(n);
      expect(id).toMatch(CANONICAL);
      expect(id).not.toMatch(/^0+$/);
    }
  });

  it('refuses a corrupt counter value', () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => formatCanonicalClientId(bad)).toThrow('CLIENT_COUNTER_CORRUPT');
  });
});

describe('canonical client ID allocation (isolated in-memory PostgreSQL)', () => {
  let db: TaxGuardDatabase;
  beforeAll(async () => { db = await createTaxGuardDatabase({ inMemory: true }); }, 30_000);
  afterAll(async () => { await db?.close(); });

  it('allocates sequential, unique canonical IDs from one locked counter', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await db.withTransaction(tx => allocateCanonicalClientId(tx)));
    expect(ids).toEqual(['001', '002', '003', '004', '005']);
    const counter = await db.query<{ current_sequence: string | number }>(`SELECT current_sequence FROM taxguard_client_id_sequence WHERE id = 'primary'`);
    expect(Number(counter.rows[0].current_sequence)).toBe(5);
  });

  it('never reissues an ID that an existing client already holds', async () => {
    const before = await db.query<{ current_sequence: string | number }>(`SELECT current_sequence FROM taxguard_client_id_sequence WHERE id = 'primary'`);
    const nextId = formatCanonicalClientId(Number(before.rows[0].current_sequence) + 1);
    await db.query(`INSERT INTO taxguard_clients (client_id, tenant_id, legal_name, email) VALUES ($1, 'tenant_synthetic', 'Synthetic Existing', 'existing@example.test')`, [nextId]);
    await expect(db.withTransaction(tx => allocateCanonicalClientId(tx))).rejects.toThrow('CLIENT_ID_COLLISION');
    // The failed transaction rolls back its counter increment, so the existing client keeps its ID.
    const after = await db.query<{ current_sequence: string | number }>(`SELECT current_sequence FROM taxguard_client_id_sequence WHERE id = 'primary'`);
    expect(Number(after.rows[0].current_sequence)).toBe(Number(before.rows[0].current_sequence));
  });
});
