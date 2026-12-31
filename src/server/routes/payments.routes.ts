/**
 * Legacy invoice payments (development only; the durable billing routes replace them).
 * No charge is possible. An invoice becomes paid only through a signed provider event that proves the amount.
 */

import { shareOfDollars } from '../exactCents';
import { Router, Request, Response, NextFunction } from 'express';
import { db } from '../db';
import { settlementEvidence, verifyStripeSignature, type SettlementEvidence } from '../integrations/stripeSignature';
import { authenticateToken, AuthenticatedRequest } from '../auth';
import { Invoice } from '../../types';
import { isStaffCurrentlyAssignedToClient } from '../assignment-authorization';

export const paymentsRouter = Router();

export function requireLiveStripeProcessor(_req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV !== 'production') {
    next();
    return;
  }

  if (!process.env.STRIPE_SECRET_KEY) {
    res.status(503).json({
      code: 'PROVIDER_NOT_CONFIGURED',
      error: 'Stripe payment provider is not configured in production. Live charges are blocked.'
    });
    return;
  }

  res.status(503).json({
    code: 'PAYMENT_PROCESSOR_UNAVAILABLE',
    error: 'Live Stripe processing is unavailable. Configured credentials cannot be used to simulate a settled payment.'
  });
}

// Checks who may pay and how much is due. It never settles: no provider is commissioned.
paymentsRouter.post('/charge', authenticateToken, requireLiveStripeProcessor, (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

    const {
      amount,
      invoiceId,
      discountCode
    } = req.body;

    let targetInvoice: Invoice | undefined;
    let finalAmount = 0;

    if (invoiceId) {
      // INVOICE AUTHORITY & IDOR / BOLA PROTECTION
      targetInvoice = db.invoices.get(invoiceId);
      if (!targetInvoice) {
        return res.status(404).json({ error: 'Referenced invoice not found.' });
      }

      // Authorization check: Client cannot pay or access another client's invoice
      const isClientRole = req.user.role === 'client' || req.user.role === 'prospective_client';
      const isOwner = targetInvoice.clientId === req.user.id || (req.user.clientId && targetInvoice.clientId === req.user.clientId);

      if (isClientRole && !isOwner) {
        db.logSecurityEvent({
          eventType: 'UNAUTHORIZED_INVOICE_PAYMENT_ATTEMPT',
          ipAddress: req.ip || 'unknown',
          userId: req.user.id,
          details: `Client ${req.user.email} attempted to pay invoice #${targetInvoice.invoiceNumber} owned by client ${targetInvoice.clientId}.`,
          severity: 'critical'
        });
        return res.status(403).json({ error: 'Forbidden: You do not have authorization to pay or inspect this invoice.' });
      }

      if (targetInvoice.status === 'paid') {
        return res.status(400).json({ error: 'Invoice has already been paid and settled.' });
      }

      // SERVER AMOUNT AUTHORITY: Authoritative amount comes from invoice, NOT browser input!
      finalAmount = Number(targetInvoice.amount);
    } else {
      if (!amount || Number(amount) <= 0) {
        return res.status(400).json({ error: 'Valid payment amount is required when no invoice is referenced.' });
      }
      finalAmount = Number(amount);
    }

    let appliedDiscount = 0;

    // Support verified promotional codes (PALMETTO10 = 10% off, LEGACY25 = $25 off)
    if (discountCode) {
      const code = String(discountCode).toUpperCase().trim();
      if (code === 'PALMETTO10') {
        appliedDiscount = shareOfDollars(finalAmount, 10, 100);
        finalAmount = Math.max(0, finalAmount - appliedDiscount);
      } else if (code === 'LEGACY25') {
        appliedDiscount = 25;
        finalAmount = Math.max(0, finalAmount - appliedDiscount);
      }
    }

    finalAmount = Math.round(finalAmount * 100) / 100;

    // No payment provider is commissioned, so no charge can happen here. The invoice, the client's onboarding and the
    // audit log stay as they are: only a verified provider event (POST /webhook) settles an invoice.
    return res.status(503).json({
      code: 'PAYMENT_PROVIDER_NOT_COMMISSIONED',
      error: 'Card payment is not available. Nothing was charged and the invoice is unchanged.',
      status: 'NOT_CHARGED',
      invoiceId: targetInvoice?.id,
      amountDue: finalAmount,
      discountApplied: appliedDiscount
    });
  } catch {
    return res.status(500).json({ error: 'Payment processing failure.' });
  }
});

// Signed Webhook Verification Endpoint
paymentsRouter.post('/webhook', (req: Request, res: Response) => {
  const signature = req.headers['stripe-signature'];

  // Fail closed in every environment. Previously, outside production an unsigned request was
  // accepted (anyone could mark an invoice paid), and a hard-coded fallback secret made
  // signatures forgeable.
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return res.status(503).json({ error: 'Stripe webhook secret is not configured.', code: 'WEBHOOK_SECRET_NOT_CONFIGURED' });
  }
  const { id, type, data } = req.body || {};
  if (typeof signature !== 'string' || !signature) {
    return res.status(400).json({ error: 'Missing stripe-signature header.' });
  }
  // The signature covers the exact bytes received (captured by the JSON parser), never a re-serialised body.
  const raw = (req as any).rawBody;
  if (!Buffer.isBuffer(raw)) return res.status(400).json({ error: 'The raw request body is required.', code: 'WEBHOOK_RAW_BODY_REQUIRED' });
  try {
    verifyStripeSignature(raw.toString('utf8'), signature, webhookSecret);
  } catch {
    db.logSecurityEvent({
      eventType: 'STRIPE_WEBHOOK_SIGNATURE_MISMATCH',
      ipAddress: req.ip || 'unknown',
      details: 'Incoming webhook failed the signature check.',
      severity: 'critical'
    });
    return res.status(400).json({ error: 'Webhook signature verification failed.' });
  }

  // Duplicate webhook replay protection requires a stable provider event id (a generated id never deduplicates).
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(id)) {
    return res.status(400).json({ error: 'A provider event id is required.', code: 'WEBHOOK_EVENT_ID_REQUIRED' });
  }
  const eventId = id;
  if (db.webhooks.has(eventId)) {
    return res.status(200).json({ received: true, status: 'duplicate_ignored' });
  }

  // An invoice is settled only by an event that proves its full amount in its own currency. Anything else is refused
  // without being recorded, so the provider repeats it and a person sees it.
  let evidence: SettlementEvidence | null;
  try { evidence = settlementEvidence({ type, data }); } catch { return res.status(400).json({ error: 'The event does not prove a payment.', code: 'PAYMENT_EVIDENCE_INCOMPLETE' }); }
  if (evidence) {
    const inv = db.invoices.get(evidence.invoiceId);
    if (!inv) return res.status(404).json({ error: 'The event names no known invoice.', code: 'INVOICE_NOT_FOUND' });
    if (inv.status !== 'paid') {
      if (Math.round(Number(inv.amount) * 100) !== evidence.amountCents || String(inv.currency).toUpperCase() !== evidence.currency) {
        db.logSecurityEvent({ eventType: 'PAYMENT_AMOUNT_MISMATCH', ipAddress: req.ip || 'unknown', details: `A verified payment event does not match invoice ${inv.id}.`, severity: 'critical' });
        return res.status(409).json({ error: 'The payment does not match the invoice.', code: 'PAYMENT_AMOUNT_MISMATCH' });
      }
      db.invoices.set(inv.id, { ...inv, status: 'paid', paidAt: new Date().toISOString(), paymentMethod: 'Stripe (verified event)' });
    }
  }

  db.webhooks.set(eventId, {
    id: eventId,
    idempotencyKey: eventId,
    source: 'stripe',
    eventType: type || 'invoice.payment_succeeded',
    payload: data || req.body,
    status: 'processed',
    processedAt: new Date().toISOString()
  });

  return res.json({ received: true, eventId });
});

// List Invoices with strict client isolation
paymentsRouter.get('/invoices', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

  let list = Array.from(db.invoices.values());
  const isClientRole = req.user.role === 'client' || req.user.role === 'prospective_client';

  if (isClientRole) {
    const userClientId = req.user.clientId;
    list = list.filter(i => i.clientId === req.user!.id || (userClientId && i.clientId === userClientId));
  } else if (['accountant', 'senior_reviewer', 'reviewer', 'preparer'].includes(req.user.role)) {
    const tenantId = req.user.tenantId;
    if (!tenantId) return res.status(403).json({ error: 'Authorized tenant context is unavailable.' });
    list = list.filter(invoice => {
      const client = db.users.get(invoice.clientId) ||
        Array.from(db.users.values()).find(candidate =>
          ['client', 'prospective_client'].includes(candidate.role) &&
          candidate.clientId === invoice.clientId
        );
      return isStaffCurrentlyAssignedToClient({
        userId: req.user!.id,
        tenantId,
        clientId: invoice.clientId,
        clientTenantId: client?.tenantId,
        assignments: db.getClientBindings(invoice.clientId),
        authorizedClientIds: req.user!.authorizedClientIds,
        production: process.env.NODE_ENV === 'production'
      });
    });
  } else if (['admin', 'administrator', 'super_admin', 'super_administrator'].includes(req.user.role)) {
    const tenantId = req.user.tenantId;
    if (!tenantId) return res.status(403).json({ error: 'Authorized tenant context is unavailable.' });
    list = list.filter(invoice => {
      const client = db.users.get(invoice.clientId) ||
        Array.from(db.users.values()).find(candidate =>
          ['client', 'prospective_client'].includes(candidate.role) &&
          candidate.clientId === invoice.clientId
        );
      return client?.tenantId === tenantId;
    });
  } else if (req.query.clientId && typeof req.query.clientId === 'string') {
    return res.status(403).json({ error: 'Forbidden: Invoice access is not permitted.' });
  } else {
    return res.status(403).json({ error: 'Forbidden: Invoice access is not permitted.' });
  }

  return res.json({ invoices: list });
});
