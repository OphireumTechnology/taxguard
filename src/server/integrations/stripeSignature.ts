import { createHmac, timingSafeEqual } from 'node:crypto';

/** Accepted clock difference between the provider's signature timestamp and this server (replay window). */
export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Verifies a Stripe signature header (`t=...,v1=...`) over the exact bytes received: a bounded timestamp, any of the
 * v1 signatures (the provider sends several during secret rotation), compared in constant time. Throws a coded error.
 */
export function verifyStripeSignature(payload: string, header: unknown, secret: string): void {
  if (!secret) throw new Error('PAYMENT_PROVIDER_NOT_CONFIGURED');
  const parts = String(header || '').split(',').map(part => part.trim().split('='));
  const timestamp = parts.find(([k]) => k === 't')?.[1];
  const signatures = parts.filter(([k, v]) => k === 'v1' && v).map(([, v]) => v);
  if (!timestamp || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) throw new Error('INVALID_STRIPE_SIGNATURE_HEADER');
  if (Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp)) > STRIPE_SIGNATURE_TOLERANCE_SECONDS) {
    throw new Error('STRIPE_SIGNATURE_TIMESTAMP_OUT_OF_TOLERANCE');
  }
  const expected = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest();
  if (!signatures.some(sig => /^[0-9a-f]{64}$/i.test(sig) && timingSafeEqual(Buffer.from(sig, 'hex'), expected))) {
    throw new Error('STRIPE_SIGNATURE_VERIFICATION_FAILED');
  }
}

export type SettlementEvidence = { invoiceId: string; amountCents: number; currency: string; paymentId: string };

/**
 * What a verified event proves about money received, or null when it proves nothing. A finished checkout may still be
 * unpaid, and Stripe reports one payment through several events, so the payment itself identifies the settlement.
 */
export function settlementEvidence(event: { type?: unknown; data?: { object?: any } }): SettlementEvidence | null {
  const o = event.data?.object;
  if (!o || typeof o !== 'object') return null;
  let amount: unknown, paymentId: unknown;
  if (event.type === 'payment_intent.succeeded') { amount = o.amount_received ?? o.amount; paymentId = o.id; }
  else if (event.type === 'checkout.session.completed') {
    if (o.payment_status !== 'paid') return null;
    amount = o.amount_total; paymentId = o.payment_intent;
  } else if (event.type === 'invoice.payment_succeeded') { amount = o.amount_paid; paymentId = o.payment_intent; }
  else return null;
  const invoiceId = o.metadata?.invoiceId;
  if (typeof invoiceId !== 'string' || !invoiceId || typeof paymentId !== 'string' || !paymentId ||
    typeof o.currency !== 'string' || !Number.isSafeInteger(amount) || (amount as number) <= 0) throw new Error('PAYMENT_EVIDENCE_INCOMPLETE');
  return { invoiceId, amountCents: amount as number, currency: o.currency.toUpperCase(), paymentId };
}
