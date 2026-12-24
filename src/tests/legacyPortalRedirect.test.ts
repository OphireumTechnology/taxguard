import { describe, expect, it } from 'vitest';
import { legacyPortalTarget } from '../server/legacyPortalRedirect';

describe('redirect of the former /ar-tax-portal addresses', () => {
  it.each([['/ar-tax-portal', '/'], ['/ar-tax-portal/', '/'], ['/ar-tax-portal/portal/login', '/portal/login']])('%s goes to %s', (path, target) => {
    expect(legacyPortalTarget(path)).toBe(target);
  });
  it.each(['/ar-tax-portal//evil.example/x', '/ar-tax-portal///evil.example', '/ar-tax-portal/\\evil.example', '/ar-tax-portal/\\/evil.example', '/ar-tax-portal//\\evil.example',
    '/ar-tax-portal/\t/evil.example', '/ar-tax-portal/%09/evil.example'])(
    'never leaves this site: %s', path => {
      const target = legacyPortalTarget(path)!;
      expect(new URL(target, 'https://destriataxservices.com').origin).toBe('https://destriataxservices.com');
    });
  it.each(['/', '/portal/login', '/ar-tax-portal-old', '/x/ar-tax-portal/y'])('leaves %s alone', path => { expect(legacyPortalTarget(path)).toBeNull(); });
});
