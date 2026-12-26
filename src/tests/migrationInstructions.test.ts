import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApplyPacket } from '../../scripts/staging/migration-apply-packet.mjs';

// A person follows docs/production/MIGRATION-INSTRUCTIONS.md word for word on a database that matters. Its numbers and
// messages must be those of the files that are really written, and no other guide may send that person another way.
const guide = fs.readFileSync('docs/production/MIGRATION-INSTRUCTIONS.md', 'utf8');
const packet = buildApplyPacket() as { files: { order: number; name: string; apply: string; rollback: string | null }[] };

describe('the instructions for applying migrations', () => {
  const forward = packet.files, back = packet.files.filter(f => f.rollback);
  it('name the real number of files, forwards and back', () => {
    expect(forward.length).toBeGreaterThan(100);
    expect(guide).toContain(`each of the ${forward.length} migrations`); expect(guide).toContain(`all ${forward.length} forwards, ${back.length} back`);
    expect(guide).toContain(`the way back for ${back.length} files`); expect(guide).toContain(`The first ${forward.length - back.length} files have no way back`);
    expect(guide).toContain('`back/' + forward.length + '_'); expect(guide).toContain(`001_${forward[0].name}.sql`);
  });
  it('explain the messages with which the files really stop', () => {
    const inFiles = new Set(packet.files.flatMap(f => [...(f.apply + (f.rollback ?? '')).matchAll(/RAISE EXCEPTION '([A-Z_]+)(?:: %)?'(?:, \w+)?; END IF;/g)].map(m => m[1])));
    for (const code of ['CHANGE_RECORD_REQUIRED', 'ANOTHER_MIGRATION_IS_RUNNING', 'UNKNOWN_MIGRATION_RECORDED', 'ALREADY_APPLIED', 'EARLIER_MIGRATION_MISSING', 'LATER_MIGRATION_ALREADY_APPLIED', 'NEWER_MIGRATION_STILL_APPLIED']) {
      expect(guide, code).toContain(code); expect([...inFiles], code).toContain(code);
    }
  });
  it('are the only way: every other guide that names the push command says not to use it', () => {
    for (const file of ['docs/PRODUCTION_DEPLOYMENT.md', 'docs/PROVIDER_COMMISSIONING.md', 'docs/production/MIGRATION-INSTRUCTIONS.md'])
      for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(l => l.includes('supabase db push'))) expect(line, file).toMatch(/do not|never|not use/i);
  });
});
