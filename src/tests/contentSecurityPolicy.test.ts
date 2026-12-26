// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildPolicy, connectSources, contentSecurityPolicy } from '../../scripts/frontend/content-security-policy.mjs';
import { applyFramingPolicy } from '../server/securityHeaders';

const page = (scripts: string) => `<html><head><meta charset="UTF-8" />${scripts}</head><body></body></html>`;
const directive = (policy: string, name: string) => policy.split('; ').find(part => part.startsWith(name + ' ')) ?? '';

describe('content security policy of the built website', () => {
  it('runs only files of the site and the inline scripts present at build time', () => {
    const inline = 'console.log(1)';
    const policy = buildPolicy(page(`<script>${inline}</script><script type="application/ld+json">{}</script><script type="module" src="/a.js"></script>`));
    expect(directive(policy, 'script-src')).toBe(`script-src 'self' 'sha256-${createHash('sha256').update(inline).digest('base64')}'`);
    expect(directive(policy, 'object-src')).toBe("object-src 'none'"); expect(directive(policy, 'base-uri')).toBe("base-uri 'none'");
    expect(directive(policy, 'form-action')).toBe("form-action 'self'");
  });
  it('sends data only to the configured addresses', () => {
    expect(directive(buildPolicy(page('')), 'connect-src')).toBe("connect-src 'self'");
    expect(connectSources({ VITE_API_BASE_URL: 'https://api.example.test/x', VITE_SUPABASE_URL: 'https://p.example.test' }))
      .toEqual(['https://api.example.test', 'https://p.example.test', 'wss://p.example.test']);
    expect(connectSources({ VITE_API_BASE_URL: '/api' })).toEqual([]);
  });
  it.each(['http://api.example.test', 'javascript:alert(1)'])('refuses the address %s', value => {
    expect(() => connectSources({ VITE_API_BASE_URL: value })).toThrow('CSP_ADDRESS_INVALID');
  });
  it('is written before the first script, and only by a build', () => {
    const plugin = contentSecurityPolicy({}) as any;
    expect(plugin.apply).toBe('build');
    const html = plugin.transformIndexHtml.handler(page('<script src="/a.js"></script>'));
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
    expect(() => plugin.transformIndexHtml.handler('<html></html>')).toThrow('CSP_CHARSET_NOT_FOUND');
  });
});

it('production responses switch off browser features the product does not use, and keep the consultation camera', () => {
  const sent: Record<string, string> = {};
  applyFramingPolicy({ setHeader: (name: string, value: string) => { sent[name] = value; } } as any, true);
  expect(sent['Permissions-Policy']).toBe('camera=(self), microphone=(self), geolocation=(), payment=(), usb=()');
});
