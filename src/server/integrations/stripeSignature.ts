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

export interface ProviderPaymentFacts {
  eventId: string; kind: 'SETTLEMENT' | 'REFUND' | 'DISPUTE'; state: 'SUCCEEDED' | 'FAILED' | 'OPEN' | 'WON' | 'LOST' | 'CLOSED';
  paymentId: string; objectId: string; invoiceId: string | null; amountMinor: number; currency: string; live: boolean; occurredAt: string;
}
const DISPUTE_STATE: Record<string, ProviderPaymentFacts['state']> = { won: 'WON', lost: 'LOST', warning_closed: 'CLOSED', prevented: 'CLOSED',
  needs_response: 'OPEN', under_review: 'OPEN', warning_needs_response: 'OPEN', warning_under_review: 'OPEN' };

/**
 * What a verified event states about a payment, a refund or a dispute, or null when it is not one we record. Refunds are
 * read from the refund itself, never from the charge's running total, so each one counts once. Throws when a relevant
 * event lacks a fact we need.
 */
export function providerPaymentFacts(event: any): ProviderPaymentFacts | null {
  const o = event?.data?.object, type = event?.type;
  const base = () => {
    if (typeof event.id !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(event.id) || typeof event.livemode !== 'boolean' ||
      !Number.isSafeInteger(event.created) || event.created <= 0) throw new Error('PAYMENT_EVIDENCE_INCOMPLETE');
    return { eventId: event.id, live: event.livemode, occurredAt: new Date(event.created * 1000).toISOString() };
  };
  const settled = settlementEvidence(event ?? {});
  if (settled) return { ...base(), kind: 'SETTLEMENT', state: 'SUCCEEDED', paymentId: settled.paymentId, objectId: settled.paymentId,
    invoiceId: settled.invoiceId, amountMinor: settled.amountCents, currency: settled.currency };
  if (typeof type !== 'string' || !o || typeof o !== 'object') return null;
  let kind: 'REFUND' | 'DISPUTE', state: ProviderPaymentFacts['state'] | undefined;
  if (['refund.created', 'refund.updated', 'refund.failed'].includes(type)) {
    if (o.status !== 'succeeded' && o.status !== 'failed' && o.status !== 'canceled') return null; // not decided yet
    kind = 'REFUND'; state = o.status === 'succeeded' ? 'SUCCEEDED' : 'FAILED';
  } else if (/^charge\.dispute\.(created|updated|closed|funds_withdrawn|funds_reinstated)$/.test(type)) {
    kind = 'DISPUTE'; state = DISPUTE_STATE[o.status];
  } else return null;
  if (!state || typeof o.id !== 'string' || !o.id || typeof o.payment_intent !== 'string' || !o.payment_intent ||
    typeof o.currency !== 'string' || !Number.isSafeInteger(o.amount) || o.amount <= 0) throw new Error('PAYMENT_EVIDENCE_INCOMPLETE');
  return { ...base(), kind, state, paymentId: o.payment_intent, objectId: o.id, invoiceId: null, amountMinor: o.amount, currency: o.currency.toUpperCase() };
}
