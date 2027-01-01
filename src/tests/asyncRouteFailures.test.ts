import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiErrorHandler } from '../server/apiErrorHandler';
import { boundedPage } from '../server/middleware/routeSafety';
import { onboardingRouter } from '../server/routes/onboarding.routes';
import { createCasesWorkflowRouter } from '../server/routes/casesWorkflow.routes';

// Express 4 does not observe a rejected promise: the request stays open and Node stops on an unhandled rejection.
const unhandled: unknown[] = []; const note = (e: unknown) => { unhandled.push(e); };
afterEach(() => { process.off('unhandledRejection', note); unhandled.length = 0; vi.restoreAllMocks(); });
async function send(router: express.Router, method: string, path: string, body?: unknown) {
  process.on('unhandledRejection', note); vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const app = express(); app.use(express.json()); app.use(router); app.use(apiErrorHandler);
  const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  try {
    const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(3000) })
      .then(async r => ({ status: r.status, text: await r.text() }), () => ({ status: 0, text: 'no answer' }));
    return { ...answer, unhandled: unhandled.length };
  } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
}

describe('a route that fails', () => {
  it('answers an invitation token that is not text', async () => {
    for (const token of [{}, 7, ['x']]) expect(await send(onboardingRouter, 'POST', '/staff/accept-invitation', { token, password: 'Synthetic-password-1' }), JSON.stringify(token)).toMatchObject({ status: 400, unhandled: 0 });
  });
  it('answers when the database is gone, and says nothing about the database', async () => {
    const gone = async () => { throw new Error('connection to 10.0.0.1 refused'); };
    const answer = await send(createCasesWorkflowRouter({ query: gone, withTransaction: gone } as never), 'GET', '/cases');
    expect(answer).toMatchObject({ unhandled: 0 }); expect(answer.status).toBeGreaterThanOrEqual(400); expect(answer.text).not.toContain('10.0.0.1');
  });
  it('no route file has an async handler that nobody observes', () => {
    // Observed: a router that forwards, a wrapper around the handler, or a body that awaits only inside its try.
    const open: string[] = [];
    for (const name of fs.readdirSync('src/server/routes').filter(n => n.endsWith('.ts'))) {
      const text = fs.readFileSync(`src/server/routes/${name}`, 'utf8'); if (!/=\s*(express\.)?Router\(/.test(text)) continue;
      for (const m of text.matchAll(/\.(?:get|post|put|patch|delete)\([^;{]*?async \([^)]*\)[^{=]*=>\s*\{/g)) {
        if (/[A-Za-z]\(\s*async/.test(m[0].replace(/^\.\w+\(/, ''))) continue;
        let end = m.index + m[0].length, depth = 1; const start = end;
        while (end < text.length && depth) { depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0; end++; }
        const body = text.slice(start, end), first = body.search(/\btry\s*\{/);
        if (first < 0 || body.slice(0, first).includes('await')) open.push(`${name}:${text.slice(0, m.index).split('\n').length}`);
      }
    }
    expect(open).toEqual([]);
  });
});

it('an answer has a bounded number of rows, whatever is asked for', () => {
  for (const [asked, rows] of [[undefined, 30], ['20', 20], ['0', 30], ['-5', 30], ['1e9', 30], ['Infinity', 30], ['999999', 500], [['7'], 30], [{}, 30]] as const) expect(boundedPage(asked, 30), String(asked)).toBe(rows);
});
