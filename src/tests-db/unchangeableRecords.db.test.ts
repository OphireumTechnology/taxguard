import { afterAll, beforeAll, expect, it } from 'vitest';
// @ts-ignore plain JavaScript tool without type declarations
import { RECORDS } from '../../scripts/release/race-report.mjs';
import { startDatabase, type TestDatabase } from './harness';

// race-report.mjs accepts a write as recorded when it also wrote to one of these tables. That holds only while no
// function, whoever owns it, can change or remove a row of them.
let db: TestDatabase;
beforeAll(async () => { db = await startDatabase(); }, 240_000);
afterAll(async () => { await db?.stop(); });

it.each([...RECORDS] as string[])('%s: a trigger refuses every change and removal, also for the owner', async table => {
  const { rows } = await db.pool.query(`SELECT bool_or(tgtype & 16 <> 0) AS changes, bool_or(tgtype & 8 <> 0) AS removals FROM pg_trigger
    WHERE tgrelid = $1::regclass AND NOT tgisinternal AND tgtype & 2 <> 0 AND tgenabled IN ('O', 'A')`, ['public.' + table]);
  expect(rows).toEqual([{ changes: true, removals: true }]);
});
