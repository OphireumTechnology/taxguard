import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEVELOPMENT_ONLY_SETTINGS, developmentSettingsPresent, ENVIRONMENT_SETTINGS, renderEnvExample } from '../server/config/environmentRegistry';
import { parseEnvText, validateStagingEnvironment } from '../server/config/stagingEnvironmentValidator';

const names = ENVIRONMENT_SETTINGS.map(s => s.name);
const root = process.cwd();
function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? sources(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);
}
/** Names read as process.env.X, process.env['X'], env.X (an injected environment) or values.X in a config module. */
function settingsRead(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  return [...text.matchAll(/(?:process\.env|\benv|\bvalues)\??(?:\.([A-Z][A-Z0-9_]{2,})|\[\s*['"]([A-Z][A-Z0-9_]{2,})['"]\s*\])/g)].map(m => m[1] || m[2]);
}

describe('environment settings registry', () => {
  it('lists each setting once, with an explanation', () => {
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    expect(ENVIRONMENT_SETTINGS.filter(s => s.about.length < 5)).toEqual([]);
  });

  it('knows every setting that server code reads', () => {
    const read = [...sources(path.join(root, 'src/server')), path.join(root, 'server.ts')].flatMap(f => settingsRead(f).map(n => `${n} (${path.relative(root, f)})`));
    expect(read.length).toBeGreaterThan(150);
    expect(read.filter(r => !names.includes(r.split(' ')[0]))).toEqual([]);
  });

  it('does not call a setting deprecated while application code still reads it', () => {
    const read = new Set([...sources(path.join(root, 'src')).filter(f => !/[\\/](tests|tests-db|tests-e2e|config)[\\/]/.test(f)), path.join(root, 'server.ts')].flatMap(settingsRead));
    expect(ENVIRONMENT_SETTINGS.filter(s => s.class === 'deprecated' && read.has(s.name)).map(s => s.name)).toEqual([]);
  });

  it('matches .env.example, which holds no value', () => {
    const text = fs.readFileSync(path.join(root, '.env.example'), 'utf8').replace(/\r\n/g, '\n');
    expect(text).toBe(renderEnvExample());
    expect(parseEnvText(text)).toEqual({});
  });

  it.each(DEVELOPMENT_ONLY_SETTINGS)('refuses the development setting %s in staging', name => {
    const { issues } = validateStagingEnvironment({ [name]: 'synthetic' });
    expect(issues).toContainEqual({ area: 'APP', field: name, code: 'DEVELOPMENT_SHORTCUT_DENIED' });
  });

  it('reports the names, never the values, of development settings', () => {
    expect(developmentSettingsPresent({ TAXGUARD_ALLOW_LOCAL_AUTH: 'synthetic-value', TAXGUARD_TENANT_ID: 't', SEED_STAFF_PASSWORD: '' })).toEqual(['TAXGUARD_ALLOW_LOCAL_AUTH']);
  });
});
