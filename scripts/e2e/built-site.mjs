import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/**
 * Serves the BUILT website in front of a running E2E server (E2E_BUILT_SITE=1), so the browser suites test the bundle
 * and its Content Security Policy instead of the development modules. The policy that the build wrote into index.html
 * is sent as a header as well, with a report address, because a policy inside a page cannot report. Every blocked
 * script, style or request is collected and fails the run. Loopback and synthetic data only.
 */
export async function startBuiltSite(target, outDir, siteEnv = {}) {
  // A development-mode bundle: the suites sign in with the local synthetic accounts, which a production bundle does not offer.
  const build = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'development', '--outDir', outDir, '--emptyOutDir'],
    { env: { ...process.env, ...siteEnv, NODE_ENV: 'development' }, encoding: 'utf8' });
  if (build.status !== 0) throw new Error('Building the website failed:\n' + build.stderr.slice(-2000));
  const index = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(index)?.[1];
  if (!policy) throw new Error('The built page carries no Content Security Policy.');
  const violations = new Map(), upstream = new URL(target);
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent((req.url || '/').split('?')[0]);
    if (pathname === '/__csp') {
      let body = ''; req.on('data', c => { body += c; });
      req.on('end', () => { try { const r = JSON.parse(body)['csp-report'], key = `${r['effective-directive'] || r['violated-directive']} ${r['blocked-uri']} on ${new URL(r['document-uri']).pathname}`; violations.set(key, (violations.get(key) || 0) + 1); } catch { /* not a report */ } res.writeHead(204).end(); });
      return;
    }
    if (/^\/(api|webhooks|healthz)(\/|$)/i.test(pathname)) {
      const proxied = http.request({ host: upstream.hostname, port: upstream.port, path: req.url, method: req.method, headers: { ...req.headers, host: upstream.host } },
        answer => { res.writeHead(answer.statusCode || 502, answer.headers); answer.pipe(res); });
      proxied.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(proxied);
      return;
    }
    const file = path.resolve(outDir, '.' + pathname), inside = file.startsWith(path.resolve(outDir) + path.sep);
    const found = inside && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(outDir, 'index.html');
    res.writeHead(200, { 'content-type': types[path.extname(found).toLowerCase()] || 'application/octet-stream', 'content-security-policy': `${policy}; frame-ancestors 'none'; report-uri /__csp` });
    fs.createReadStream(found).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, violations, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}
