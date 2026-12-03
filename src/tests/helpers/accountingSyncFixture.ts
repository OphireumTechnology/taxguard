import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { applyProposals, pgliteRpc } from './pgliteRpc';
import { SqlAccountingSyncStore } from '../../server/taxguard/bookkeeping/accountingSyncStore';

/**
 * Isolated PGlite database with the core migrations, the durable ledger proposal (staff matrix and audit helpers),
 * the audit custody overlay (event_sequence, a declared dependency of the accounting proposal)
 * and the accounting-sync authorization proposal. Synthetic tenants, clients and staff only.
 *
 * Tenants tA and tB both contain a client called c1, so identical identifiers in two tenants are exercised.
 */
export const SYNC_PEOPLE = {
  ownerA: 'acs-owner-a', ownerA2: 'acs-owner-a2', ownerB: 'acs-owner-b',
  preparer: 'acs-preparer', reviewer: 'acs-reviewer', senior: 'acs-senior', reviewerPreparer: 'acs-rev-prep',
  unassigned: 'acs-unassigned', recruiter: 'acs-recruiter', admin: 'acs-admin',
  preparerB: 'acs-preparer-b', reviewerB: 'acs-reviewer-b',
} as const;

export async function accountingSyncFixture() {
  const pg = new PGlite();
  await pg.exec(`CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$; CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS 'SELECT current_user::text';
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;`);
  for (const name of fs.readdirSync('supabase/migrations').filter(n => n.endsWith('.sql')).sort())
    await pg.exec(fs.readFileSync('supabase/migrations/' + name, 'utf8').replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"[^"]+";/gi, ''));
  await applyProposals(pg, /^(20261012240000|20261015060000|20261203000000)_/);
  const P = SYNC_PEOPLE;
  await pg.exec(`INSERT INTO taxguard_tenants(id,name) VALUES('tA','Synthetic A'),('tB','Synthetic B');
    INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid) VALUES('tA','c1','${P.ownerA}'),('tA','c2','${P.ownerA2}'),('tB','c1','${P.ownerB}');
    INSERT INTO taxguard_members(tenant_id,uid,role,status) VALUES
      ('tA','${P.ownerA}','client','active'),('tA','${P.ownerA2}','client','active'),('tB','${P.ownerB}','client','active'),
      ('tA','${P.preparer}','accountant','active'),('tA','${P.reviewer}','reviewer','active'),('tA','${P.senior}','senior_reviewer','active'),
      ('tA','${P.reviewerPreparer}','reviewer','active'),('tA','${P.unassigned}','accountant','active'),('tA','${P.recruiter}','recruiter','active'),
      ('tA','${P.admin}','admin','active'),('tB','${P.preparerB}','accountant','active'),('tB','${P.reviewerB}','reviewer','active');
    INSERT INTO taxguard_staff_assignments(id,tenant_id,client_id,role,user_id,assigned_by,effective_from) VALUES
      ('acs-1','tA','c1','accountant','${P.preparer}','test',now()-interval '1 day'),('acs-2','tA','c1','reviewer','${P.reviewer}','test',now()-interval '1 day'),
      ('acs-3','tA','c1','senior_reviewer','${P.senior}','test',now()-interval '1 day'),('acs-4','tA','c1','second_reviewer','${P.reviewerPreparer}','test',now()-interval '1 day'),
      ('acs-5','tA','c1','recruiter','${P.recruiter}','test',now()-interval '1 day'),
      ('acs-8','tA','c2','accountant','${P.preparer}','test',now()-interval '1 day'),('acs-9','tA','c2','reviewer','${P.reviewer}','test',now()-interval '1 day'),
      ('acs-6','tB','c1','accountant','${P.preparerB}','test',now()-interval '1 day'),('acs-7','tB','c1','reviewer','${P.reviewerB}','test',now()-interval '1 day');`);
  const store = () => new SqlAccountingSyncStore(pgliteRpc(() => pg));
  return { pg, store };
}
export type AccountingSyncFixture = Awaited<ReturnType<typeof accountingSyncFixture>>;
