import { createHash } from 'node:crypto';

/**
 * Content Security Policy of the built website. GitHub Pages cannot send response headers, so the build writes the
 * policy into index.html; it applies wherever that file is served.
 *
 * Scripts: only files of this site and the inline scripts present at build time, by their hash. A script that an
 * attacker manages to put into a page does not run, and data can be sent only to the addresses listed here.
 * Inline styles stay allowed because React components set them. frame-ancestors works only as a header; the server
 * sends it (src/server/securityHeaders.ts), GitHub Pages cannot.
 */
export function connectSources(env = {}) {
  const origins = new Set();
  for (const name of ['VITE_API_BASE_URL', 'VITE_SUPABASE_URL']) {
    const value = (env[name] || '').trim();
    if (!value) continue;
    let url;
    try { url = new URL(value); } catch { continue; } // a relative API address is this site
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error(`CSP_ADDRESS_INVALID:${name}`);
    if (url.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error(`CSP_ADDRESS_INVALID:${name}`);
    origins.add(url.origin);
    if (name === 'VITE_SUPABASE_URL') origins.add(url.origin.replace(/^http/, 'ws'));
  }
  return [...origins];
}

export function buildPolicy(html, env = {}) {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attributes]) => !/type="application\/ld\+json"/i.test(attributes)) // data, never run
    .map(([, , body]) => `'sha256-${createHash('sha256').update(body.replace(/\r\n?/g, '\n')).digest('base64')}'`);
  const connect = connectSources(env);
  const media = connect.filter(origin => origin.startsWith('http'));
  return [
    "default-src 'self'",
    ['script-src', "'self'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    ['img-src', "'self'", 'data:', 'blob:', ...media].join(' '),
    ['media-src', "'self'", 'blob:'].join(' '),
    ['connect-src', "'self'", ...connect].join(' '),
    "object-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'self'",
  ].join('; ');
}

/** Vite plugin: adds the policy as the first element after the character set, before any script. Build only. */
export function contentSecurityPolicy(env) {
  return {
    name: 'taxguard-content-security-policy', apply: 'build',
    transformIndexHtml: { order: 'post', handler(html) {
      const charset = /<meta charset="UTF-8"\s*\/?>/i;
      if (!charset.test(html)) throw new Error('CSP_CHARSET_NOT_FOUND');
      return html.replace(charset, found => `${found}\n    <meta http-equiv="Content-Security-Policy" content="${buildPolicy(html, env)}" />`);
    } },
  };
}
