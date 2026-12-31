/**
 * Signed payment provider events (POST /webhooks/payments/stripe). Closed in production until proposal 20261224100000
 * is approved and STRIPE_WEBHOOK_SECRET is set. It makes no charge and calls no provider: it only records what a
 * verified event proves, once, and settles the invoice the event names.
 */
import { Router, type Request, type Response } from 'express';
import { providerPaymentFacts, verifyStripeSignature, type ProviderPaymentFacts } from '../integrations/stripeSignature';
import { getSupabaseAdmin } from '../supabase';
import { BillingError, BillingStore } from '../taxguard/billing/billingStore';
import { practiceStoreConfigured } from './practice.routes';

export function createPaymentEventsRouter(deps: { store?: () => Pick<BillingStore, 'applyProviderEvent'>; env?: NodeJS.ProcessEnv } = {}) {
  const router = Router();
  const env = deps.env ?? process.env;
  router.post('/', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const secret = env.STRIPE_WEBHOOK_SECRET;
    if (!secret || (!deps.store && !practiceStoreConfigured())) return res.status(503).json({ code: 'PAYMENT_EVENTS_UNAVAILABLE' });
    // The signature covers the exact bytes received (kept by the JSON parser), never a re-serialised body.
    const raw = (req as Request & { rawBody?: Buffer }).rawBody;
    if (!Buffer.isBuffer(raw)) return res.status(400).json({ code: 'WEBHOOK_RAW_BODY_REQUIRED' });
    let event: any;
    try {
      verifyStripeSignature(raw.toString('utf8'), req.get('stripe-signature'), secret);
      event = JSON.parse(raw.toString('utf8'));
    } catch { return res.status(400).json({ code: 'WEBHOOK_SIGNATURE_INVALID' }); }
    let facts: ProviderPaymentFacts | null;
    try { facts = providerPaymentFacts(event); } catch { return res.status(400).json({ code: 'PAYMENT_EVIDENCE_INCOMPLETE' }); }
    if (!facts) return res.status(200).json({ received: true, outcome: 'IGNORED' });
    // Test money never settles a production invoice, and real money never settles a test one.
    if (facts.live !== (env.NODE_ENV === 'production')) return res.status(409).json({ code: 'PAYMENT_MODE_MISMATCH' });
    try {
      const store = deps.store?.() ?? new BillingStore(getSupabaseAdmin() as any);
      const { outcome, replayed } = await store.applyProviderEvent(facts);
      return res.status(200).json({ received: true, outcome, replayed });
    } catch (error) {
      // Any refusal is not a 2xx, so the provider repeats the event and shows it as failed.
      if (error instanceof BillingError) return res.status(error.status).json({ code: error.code });
      return res.status(503).json({ code: 'BILLING_STORE_UNAVAILABLE' });
    }
  });
  return router;
}
