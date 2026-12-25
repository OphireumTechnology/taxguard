// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-ignore -- plain ESM script without type declarations
import { publicSettingsWithSecrets, refusePublicSecrets } from '../../scripts/frontend/public-settings-guard.mjs';

// Every value is put together here and is not a credential of anything.
const jwt = (role: string) => ['{"alg":"HS256"}', `{"role":"${role}"}`, 'S'.repeat(24)].map(p => Buffer.from(p).toString('base64url')).join('.');
describe('settings that become part of the website', () => {
  it('refuses a secret by its form and by its name, and names only the setting', () => {
    const value = 'AI' + 'za' + 'S'.repeat(35);
    expect(publicSettingsWithSecrets({ VITE_MAPS: value, VITE_SUPABASE_ANON_KEY: jwt('service_role'), VITE_GEMINI_API_KEY: 'x', VITE_DB_PASSWORD: 'x', VITE_SUPABASE_SERVICE_ROLE_KEY: 'x' }))
      .toEqual(['VITE_DB_PASSWORD', 'VITE_GEMINI_API_KEY', 'VITE_MAPS', 'VITE_SUPABASE_ANON_KEY', 'VITE_SUPABASE_SERVICE_ROLE_KEY']);
    let message = ''; try { refusePublicSecrets({ VITE_MAPS: value }); } catch (e) { message = (e as Error).message; }
    expect(message).toContain('VITE_MAPS'); expect(message).not.toContain(value);
  });
  it('accepts what is meant to be public, an empty setting, and a secret that stays on the server', () => {
    expect(() => refusePublicSecrets({ VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: jwt('anon'), VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x', VITE_GEMINI_API_KEY: '', GEMINI_API_KEY: 'x' })).not.toThrow();
  });
  it('accepts every VITE_ setting that the program itself reads', () => {
    const names = [...readFileSync('.env.example', 'utf8').matchAll(/^#?\s*(VITE_\w+)=/gm)].map(m => m[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(publicSettingsWithSecrets(Object.fromEntries(names.map(n => [n, 'x'])))).toEqual([]);
  });
  it('runs in every build', () => { expect(readFileSync('vite.config.ts', 'utf8')).toContain('refusePublicSecrets(settings)'); });
});
