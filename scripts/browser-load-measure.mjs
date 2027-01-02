#!/usr/bin/env node
// Browser loading measurement for the built application (audit finding 5 acceptance).
//
//   node scripts/browser-load-measure.mjs [artifact=build/server.cjs] [--cwd=<dir to start the server in>] [--json=<out>]
//
// Starts the compiled server on loopback (NODE_ENV unset, no database or provider configuration) and loads public and
// authentication routes in headless Microsoft Edge (as the E2E suite does). Per route it records which JavaScript
// chunks were fetched and their bytes, DOMContentLoaded/load timings, time until the route's expected content was
// visible, uncaught page errors, and that the page is not blank. It also checks in-app navigation from the home page to
// the lazily loaded sign-in page and a mobile viewport. Runs unthrottled and with emulated "Fast 3G" network.
// Synthetic, read-only page loads; nothing is submitted.
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const artifact = args.find(a => !a.startsWith('--')) || 'build/server.cjs';
const cwd = args.find(a => a.startsWith('--cwd='))?.slice(6) || process.cwd();
const jsonOut = args.find(a => a.startsWith('--json='))?.slice(7);

const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const port = s.address().port; await new Promise(r => s.close(r));
const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, PORT: String(port), TAXGUARD_LISTEN_HOST: '127.0.0.1' };
const server = spawn(process.execPath, [path.resolve(cwd, artifact)], { cwd, env, stdio: 'ignore' });
const origin = `http://127.0.0.1:${port}`;
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(origin + '/api/health')).ok; } catch { /* starting */ } if (!up) await new Promise(r => setTimeout(r, 500)); }
if (!up) { console.error('server did not start'); server.kill(); process.exit(1); }

// [label, path, a locator factory that must become visible]
const routes = [
  ['home', '/', p => p.locator('main, #root > *').first()],
  ['book-consultation', '/book-consultation', p => p.getByRole('form', { name: 'Consultation request' }).or(p.getByRole('status', { name: 'Online consultation requests unavailable' }))],
  ['client-login', '/portal/login', p => p.locator('input[type="password"]').first()],
  ['client-register', '/portal/register', p => p.locator('input[type="email"]').first()],
  ['staff-login', '/staff/login', p => p.getByLabel('Staff Work Email', { exact: true })],
  ['admin-recovery', '/admin/reset-password#type=recovery&access_token=synthetic-not-a-token', p => p.locator('#root *').first()],
];
const FAST_3G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };
const browser = await chromium.launch({ channel: 'msedge', headless: true });

async function measure(label, url, ready, { viewport = { width: 1440, height: 1000 }, throttle = false } = {}) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  if (throttle) { const cdp = await context.newCDPSession(page); await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', FAST_3G); }
  const js = new Map(); const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 160)));
  page.on('response', async r => {
    const u = new URL(r.url());
    if (u.origin === origin && /\.js$/.test(u.pathname)) { try { js.set(u.pathname, (await r.body()).length); } catch { js.set(u.pathname, null); } }
  });
  const t0 = Date.now();
  await page.goto(origin + url, { waitUntil: 'load', timeout: 120_000 });
  let visibleMs = null;
  try { await ready(page).waitFor({ state: 'visible', timeout: 60_000 }); visibleMs = Date.now() - t0; } catch { /* stays null */ }
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; });
  const textLength = await page.evaluate(() => document.body.innerText.trim().length);
  await page.waitForTimeout(300);
  await context.close();
  const chunks = [...js.keys()].map(k => k.replace(/^\/assets\//, '').replace(/-[A-Za-z0-9_-]{8}\.js$/, '.js'));
  return { label, url: url.split('#')[0], viewport: `${viewport.width}x${viewport.height}`, throttle: throttle ? 'fast-3g' : 'none',
    jsRequests: js.size, jsBytes: [...js.values()].reduce((a, b) => a + (b || 0), 0), chunks: chunks.sort(), dclMs: nav.dcl, loadMs: nav.load,
    contentVisibleMs: visibleMs, blank: textLength < 20, pageErrors: errors };
}

const results = [];
for (const throttle of [false, true]) for (const [label, url, ready] of routes) results.push(await measure(label, url, ready, { throttle }));
for (const [label, url, ready] of routes.filter(r => ['home', 'client-login'].includes(r[0])))
  results.push(await measure(label + '-mobile', url, ready, { viewport: { width: 375, height: 812 } }));

// In-app navigation: home -> client sign-in, without a full page load (lazy chunk fetched on demand).
const navResult = await (async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage(); const errors = []; const lazy = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 160)));
  await page.goto(origin + '/', { waitUntil: 'load' });
  page.on('request', r => { if (/AuthPages|phoneFormat|registrationValidation/.test(r.url())) lazy.push(new URL(r.url()).pathname.replace(/^\/assets\//, '')); });
  const t0 = Date.now();
  await page.evaluate(() => { window.history.pushState({}, '', '/portal/login'); window.dispatchEvent(new PopStateEvent('popstate')); });
  let ok = true; try { await page.locator('input[type="password"]').first().waitFor({ state: 'visible', timeout: 30_000 }); } catch { ok = false; }
  const r = { label: 'in-app home->client-login', passwordFieldVisible: ok, ms: Date.now() - t0, lazyChunksFetched: lazy, pageErrors: errors };
  await context.close(); return r;
})();

await browser.close(); server.kill();
const summary = { origin: 'loopback', artifact, measuredAt: new Date().toISOString(), results, navigation: navResult };
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(summary, null, 2));
for (const r of results) console.log(`${r.label.padEnd(22)} ${r.throttle.padEnd(8)} js=${String(r.jsRequests).padStart(2)} ${String(r.jsBytes).padStart(8)} B  dcl=${String(r.dclMs).padStart(5)}ms load=${String(r.loadMs).padStart(5)}ms visible=${String(r.contentVisibleMs).padStart(5)}ms blank=${r.blank} errors=${r.pageErrors.length}`);
console.log(JSON.stringify(navResult));
const bad = results.filter(r => r.blank || r.contentVisibleMs === null || r.pageErrors.length) .map(r => r.label + '/' + r.throttle);
if (!navResult.passwordFieldVisible || navResult.pageErrors.length) bad.push(navResult.label);
console.log(bad.length ? `PROBLEMS: ${bad.join(', ')}` : 'All routes rendered content without page errors.');
process.exit(bad.length ? 1 : 0);
