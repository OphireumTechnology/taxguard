import type { Request, Response, Router } from 'express';
import { createSafeRouter, sendRouteError, taxYearFrom } from '../middleware/routeSafety';
import type { DbClient } from '../db/postgres';
import { assertClientAccess, requireAuth, requireStaff } from '../middleware/authMiddleware';
import {
  IntegrationError, SandboxFilingTransmitter, SandboxSignatureProvider, recordFilingAcknowledgement, recordSignatureCallback,
  requestReturnSignature, transmitReturn, verifyCallback, type FilingTransmitter, type SignatureProvider,
} from '../integrations/signatureAndFiling';

export type IntegrationProviders = { signature: SignatureProvider | null; filing: FilingTransmitter | null };

/** Sandbox providers only when TAXGUARD_INTEGRATIONS_MODE=sandbox; otherwise every send answers INTEGRATION_NOT_CONFIGURED. */
export function providersFromEnv(env: NodeJS.ProcessEnv = process.env): IntegrationProviders {
  if (env.TAXGUARD_INTEGRATIONS_MODE === 'sandbox') return { signature: new SandboxSignatureProvider(), filing: new SandboxFilingTransmitter() };
  return { signature: null, filing: null };
}

const fail = (res: Response, err: unknown) =>
  err instanceof IntegrationError ? res.status(err.status).json({ code: err.code }) : sendRouteError(res, err);

export function createIntegrationsRouter(db: DbClient, providers: IntegrationProviders = providersFromEnv(), env: NodeJS.ProcessEnv = process.env): Router {
  const router = createSafeRouter();
  const authGuard = requireAuth(db), staffGuard = requireStaff(db);
  const actor = (req: Request) => ({ tenantId: req.postgresAuth!.tenantId, clientId: req.params.clientId, taxYear: taxYearFrom(req.body?.taxYear),
    actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role });

  router.post('/filing/clients/:clientId/signature/request', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    if (!providers.signature) return res.status(503).json({ code: 'INTEGRATION_NOT_CONFIGURED' });
    try { res.status(201).json(await requestReturnSignature(db, providers.signature, { ...actor(req), signerName: req.body?.signerName, signerEmail: req.body?.signerEmail })); }
    catch (err) { fail(res, err); }
  });

  router.post('/filing/clients/:clientId/transmit', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    if (!providers.filing) return res.status(503).json({ code: 'INTEGRATION_NOT_CONFIGURED' });
    try { res.status(201).json(await transmitReturn(db, providers.filing, actor(req))); } catch (err) { fail(res, err); }
  });

  // Provider callbacks carry no session; the HMAC over the raw body and a fresh timestamp are the authentication.
  const callback = (secretName: string, record: (db: DbClient, event: Record<string, unknown>) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      const event = verifyCallback(env[secretName] || '', (req as Request & { rawBody?: Buffer }).rawBody, req.get('x-taxguard-signature'), req.get('x-taxguard-timestamp'));
      res.json(await record(db, event));
    } catch (err) { fail(res, err); }
  };
  router.post('/integrations/signature/callback', callback('TAXGUARD_SIGNATURE_CALLBACK_SECRET', recordSignatureCallback));
  router.post('/integrations/filing/acknowledgement', callback('TAXGUARD_FILING_CALLBACK_SECRET', recordFilingAcknowledgement));
  return router;
}
