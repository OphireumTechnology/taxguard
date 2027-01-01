import type { AddressInfo } from 'node:net';
import express, { type RequestHandler, type Router } from 'express';
import { describe, expect, it } from 'vitest';
import { createDiagnosticsRouter } from '../server/routes/diagnostics.routes';
import { createSuperAdminConsoleRouter } from '../server/routes/superAdminConsole.routes';
import { diagnosticsMessage, DiagnosticsRequestError } from '../services/diagnosticsService';
import { withSessionEnd } from '../utils/sessionEnd';

// A person signed in with the local development sign-in has a valid session, but not one stored in the database. A page
// that needs the stored one must refuse, and must not say that the session is over: the website would sign the person out.
const signedIn: RequestHandler = (req: any, _res, next) => { req.user = { id: 'local-admin', role: 'super_admin', status: 'active', tenantId: 'tenantLocal', sessionAssuranceLevel: 'aal2' }; req.token = 'local-session'; next(); };
const none = { rpc: async () => { throw new Error('must not be reached'); } };
const routers: Array<[string, () => Router, string]> = [
  ['diagnostics', () => createDiagnosticsRouter({ authenticate: signedIn, client: () => none as never, probes: () => ({}) as never }), '/'],
  ['super administrator console', () => createSuperAdminConsoleRouter({ authenticate: signedIn, client: () => none as never } as never), '/dashboard'],
];
describe('a page that needs a session stored in the database', () => {
  it.each(routers)('%s refuses a local sign-in without ending it', async (_name, make, path) => {
    const app = express(); app.use('/api', make()); const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
    try {
      let ended = false; const send = withSessionEnd(fetch, { current: () => 'local-session', end: () => { ended = true; } });
      const answer = await send(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}`, { headers: { Authorization: 'Bearer local-session' } });
      expect([answer.status, await answer.json()]).toEqual([403, { code: 'STORED_SESSION_REQUIRED' }]);
      await new Promise(r => setTimeout(r)); expect(ended).toBe(false);
    } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
  });
  it('says what is missing', () => { expect(diagnosticsMessage(new DiagnosticsRequestError(403, 'STORED_SESSION_REQUIRED'))).toMatch(/local development sign-in/); });
});
