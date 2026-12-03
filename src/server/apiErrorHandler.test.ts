import http from 'node:http';
import express from 'express';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { apiErrorHandler } from './apiErrorHandler';

// Synthetic values only. They stand in for what a database or provider error can carry.
const SECRET_MESSAGE = 'duplicate key value violates unique constraint "u" Key (email)=(taxpayer@example.test) ssn 123-45-6789 Bearer eyJsynthetic';

let server: http.Server;
let base = '';
beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: '1kb' }));
  app.get('/api/pg', () => { throw Object.assign(new Error(SECRET_MESSAGE), { code: '23505' }); });
  app.get('/api/app', () => { throw Object.assign(new Error(SECRET_MESSAGE), { status: 409, code: 'CLIENT_IDENTITY_CONFLICT' }); });
  app.post('/api/json', (_req, res) => { res.json({ ok: true }); });
  app.use('/api', apiErrorHandler);
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => { const closed = new Promise(r => server.close(r)); server.closeAllConnections(); await closed; });
afterEach(() => vi.restoreAllMocks());

function captureLogs() {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  return () => JSON.stringify(spy.mock.calls);
}

it('never logs or returns an error message, and hides driver error codes', async () => {
  const logs = captureLogs();
  const res = await fetch(`${base}/api/pg`);
  const body = await res.json();
  expect(res.status).toBe(500);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', correlationId: expect.stringMatching(/^ERR-[0-9a-f-]{36}$/) });
  for (const text of [JSON.stringify(body), logs()]) {
    expect(text).not.toContain('taxpayer@example.test');
    expect(text).not.toContain('123-45-6789');
    expect(text).not.toContain('eyJsynthetic');
    expect(text).not.toContain('23505');
  }
  expect(logs()).toContain(body.correlationId);
});

it('keeps an application error code and status with a neutral message', async () => {
  const logs = captureLogs();
  const res = await fetch(`${base}/api/app`);
  const body = await res.json();
  expect(res.status).toBe(409);
  expect(body).toEqual({ code: 'CLIENT_IDENTITY_CONFLICT', message: 'The request conflicts with the current state.', correlationId: expect.any(String) });
  expect(logs()).not.toContain('taxpayer@example.test');
});

it('answers malformed JSON as a neutral 400 without echoing the parser message', async () => {
  captureLogs();
  const res = await fetch(`${base}/api/json`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"Synthetic!Pass1",' });
  const body = await res.json();
  expect(res.status).toBe(400);
  expect(body.code).toBe('REQUEST_REJECTED');
  expect(JSON.stringify(body)).not.toContain('Synthetic!Pass1');
  expect(JSON.stringify(body)).not.toMatch(/Unexpected|JSON at position/);
});
