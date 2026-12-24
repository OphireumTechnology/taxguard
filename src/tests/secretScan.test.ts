// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { findInPatch, findSecrets } from '../../scripts/staging/scan-secrets.mjs';

// Every value is put together here and is not a credential of anything.
const x = (n: number, c = 'S') => c.repeat(n);
const token = (role: string) => ['{"alg":"HS256"}', `{"role":"${role}"}`, x(24)].map(p => Buffer.from(p).toString('base64url')).join('.');

describe('secret scan', () => {
  it.each([
    ['googleApiKey', 'AI' + 'za' + x(35)], ['googleApiKey', `"AI${'za'}${x(34)}-",`], ['googleOAuth', 'GOC' + 'SPX-' + x(28)],
    ['awsAccessKey', 'AK' + 'IA' + x(16)], ['githubToken', 'gh' + 'p_' + x(36)], ['providerSecret', 'sk' + '-ant-' + x(44)], ['providerSecret', 'sk' + '_live_' + x(24)],
    ['providerSecret', 'wh' + 'sec_' + x(32)], ['providerSecret', 're' + `_${x(8)}_${x(24)}`], ['providerSecret', 'xo' + 'xb-' + x(24, '1')],
    ['privateKey', '-----BEGIN ' + 'PRIVATE KEY-----\\n' + x(64)], ['databasePassword', 'postgres' + `://owner:${x(12, 'k')}@db.project.supabase.co:5432/postgres`],
    ['supabaseServiceRoleJwt', token('service_role')],
  ])('finds %s and reports only its place', (pattern, value) => {
    const found = findSecrets(`first\nkey = ${value}\n`);
    expect(found).toEqual([{ line: 2, pattern }]);
    expect(JSON.stringify(found)).not.toContain(value);
  });
  it.each([token('anon'), 'AI' + 'za' + x(10), 'postgres' + '://owner:MySecretPass99@db.project.supabase.co/postgres', 'postgres' + `://owner:${x(12, 'k')}@127.0.0.1:5432/x`, x(64, 'a')])(
    'accepts text that is no credential', value => { expect(findSecrets(value)).toEqual([]); });

  it('finds a credential that a later commit removed again', () => {
    const key = 'AI' + 'za' + x(35);
    const patch = `commit ${x(40, 'b')}\n+++ b/a.ts\n@@ -1 +0,0 @@\n-${key}\ncommit ${x(40, 'c')}\n+++ b/a.ts\n@@ -0,0 +1 @@\n+${key}\n`;
    expect(findInPatch(patch)).toEqual([{ commit: x(12, 'c'), file: 'a.ts', pattern: 'googleApiKey' }]);
  });
});
