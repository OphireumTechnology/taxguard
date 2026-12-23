// @vitest-environment node
import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { apiErrorHandler } from '../server/apiErrorHandler';
import { createProductionApp } from '../server/productionApp';

// What the production application answers to a request it cannot read, and to an exception nobody expected.
let server: http.Server, origin = '';
const previous = process.env.NODE_ENV;
beforeAll(async () => {
  process.env.NODE_ENV = 'production';
  server = createProductionApp().listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { process.env.NODE_ENV = previous; server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
afterEach(() => vi.restoreAllMocks());

describe('requests the production API cannot read', () => {
  it.each([
    ['broken JSON', '{"ssn":"000-00-0000",', 'application/json', 400],
    ['a body over the limit', JSON.stringify({ a: 'x'.repeat(300_000) }), 'application/json', 413],
    ['an unsupported character set', '{}', 'application/json; charset=nope', 415],
  ])('refuses %s as the caller\'s fault, with a reference and without the content', async (_name, body, type, status) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await fetch(`${origin}/api/anything`, { method: 'POST', body, headers: { 'content-type': type } });
    const text = await response.text(), answer = JSON.parse(text);
    expect(response.status).toBe(status);
    expect(answer).toMatchObject({ code: 'REQUEST_REJECTED', correlationId: expect.stringMatching(/^ERR-[0-9a-f-]{36}$/) });
    expect(text).not.toMatch(/000-00|JSON at|charset|stack|node_modules/i);
    expect(log.mock.calls.flat()).toContainEqual(expect.objectContaining({ correlationId: answer.correlationId, status }));
    expect(JSON.stringify(log.mock.calls)).not.toContain('000-00');
  });

  it('survives a caller who disconnects in the middle of a body', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await new Promise<void>(resolve => {
      const request = http.request(`${origin}/api/anything`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '5000' } });
      request.on('error', () => resolve());
      request.write('{"half":'); setTimeout(() => request.destroy(new Error('synthetic disconnect')), 50);
    });
    expect((await fetch(`${origin}/api/health`)).status).toBe(200);
  });
});

describe('unexpected exceptions', () => {
  it.each([
    ['a refused connection', Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' })],
    ['an invalid address', Object.assign(new TypeError('Invalid URL: https://private.example.test'), { code: 'ERR_INVALID_URL' })],
    ['a database error', Object.assign(new Error('Key (email)=(person@example.test) already exists'), { code: '23505' })],
  ])('answers %s with a reference only', async (_name, error) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = express();
    app.get('/api/x', (_req, _res, next) => next(error));
    app.use('/api', apiErrorHandler);
    const local = app.listen(0, '127.0.0.1');
    await new Promise(resolve => local.once('listening', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${(local.address() as AddressInfo).port}/api/x`);
      const text = await response.text();
      expect(response.status).toBe(500);
      expect(JSON.parse(text)).toMatchObject({ code: 'INTERNAL_SERVER_ERROR', correlationId: expect.stringMatching(/^ERR-/) });
      for (const secret of [error.message, String((error as { code?: string }).code), 'private', 'person@']) expect(text).not.toContain(secret);
      expect(JSON.stringify(log.mock.calls)).not.toContain(error.message);
    } finally { local.closeAllConnections(); await new Promise(resolve => local.close(resolve)); }
  });
});
