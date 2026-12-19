import { expect, it, vi } from 'vitest';
import { restoreCatalog, restoreExpression } from '../../scripts/staging/restore-comparison';
import { ensureSchema } from '../server/db/schema';
import type { DbClient } from '../server/db/postgres';

it('compares PostgreSQL 17 literal casts without losing a policy or value change', () => {
  const original = "role = ANY ((ARRAY['staff'::character varying, 'reviewer'::character varying])::text[])";
  const restored = "role = ANY (ARRAY[('staff'::character varying)::text, ('reviewer'::character varying)::text])";
  expect(restoreExpression(original)).toBe(restored);
  expect(restoreExpression(original)).not.toBe(restored.replace('staff', 'client'));
  expect(restoreExpression(original)).not.toBe(restored.replace('ANY', 'ALL'));
});

it('expands only implicit ACLs and preserves additional grants, RLS and the raw catalog', () => {
  const owner = 'postgres=arwdDxtm/postgres';
  const defaults = new Map([['cases', [owner]]]);
  const table = { relname: 'cases', acl_default: true, acl: [] as string[], relrowsecurity: true };
  const raw = { tables: [table], constraints: [], indexes: [], policies: [] };
  const normalized = restoreCatalog(raw, defaults);
  expect(raw.tables[0].acl_default).toBe(true);
  const explicit = (acl: string[], rls = true) => restoreCatalog({ ...raw,
    tables: [{ ...table, acl_default: false, acl, relrowsecurity: rls }] }, defaults);
  expect(normalized).toEqual(explicit([owner]));
  expect(normalized).not.toEqual(explicit([owner, '=r/postgres']));
  expect(normalized).not.toEqual(explicit([owner], false));
  expect(() => restoreCatalog(raw, new Map())).toThrow('BACKUP_ACL_DEFAULT_MISSING');
});

it('initializes each database once and retries a failed application', async () => {
  const a = { exec: vi.fn().mockResolvedValue(undefined) };
  const b = { exec: vi.fn().mockRejectedValueOnce(new Error('synthetic')).mockResolvedValue(undefined) };
  await Promise.all([ensureSchema(a as unknown as DbClient), ensureSchema(a as unknown as DbClient)]);
  await expect(ensureSchema(b as unknown as DbClient)).rejects.toThrow('synthetic');
  await ensureSchema(b as unknown as DbClient);
  expect(a.exec).toHaveBeenCalledTimes(1);
  expect(b.exec).toHaveBeenCalledTimes(2);
});
