/**
 * TaxGuard AI — Public Consultation Request Routes (Durable PostgreSQL)
 *
 * Replaces the legacy in-memory preview array with PostgreSQL persistence,
 * strict 8 KB payload limit, honeypot protection, consent verification,
 * idempotency deduplication, and append-only audit logging.
 */

import crypto from 'crypto';
import express, { Router, type Request, type Response } from 'express';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent } from '../db/database';
import { requireRoles, STAFF_WORKFORCE_ROLES } from '../middleware/auth';

const CONSENT_VERSION = '2026-01';
const CONSENT_TEXT =
  'I understand that submitting this consultation request does not establish a formal CPA-client relationship until an engagement letter is signed.';

const ALLOWED_CONTACT = new Set(['EMAIL', 'PHONE', 'VIDEO', 'IN_PERSON']);
const ALLOWED_MODES = new Set(['REMOTE', 'IN_OFFICE', 'PHONE', 'VIDEO']);

export function createPublicConsultationsRouter(db: TaxGuardDatabase): Router {
  const router = Router();

  router.get('/public/consultation-requests/consent', (_req: Request, res: Response) => {
    res.json({
      version: CONSENT_VERSION,
      text: CONSENT_TEXT,
    });
  });

  router.post(
    '/public/consultation-requests',
    express.json({ limit: '8kb' }),
    async (req: Request, res: Response) => {
      const body = req.body && typeof req.body === 'object' ? req.body : {};

      // Honeypot check (automated bots populate hidden "website" field)
      if (body.website && String(body.website).trim().length > 0) {
        res.status(400).json({ received: false, code: 'CONSULTATION_INPUT_INVALID' });
        return;
      }

      if (!body.consent || String(body.consentVersion || '').trim() !== CONSENT_VERSION) {
        res.status(400).json({
          received: false,
          code: 'CONSULTATION_CONSENT_REQUIRED',
          error: 'Explicit acknowledgment of the current consultation consent version is required.',
        });
        return;
      }

      const fullName = String(body.fullName || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      if (fullName.length < 2 || fullName.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({
          received: false,
          code: 'CONSULTATION_INPUT_INVALID',
          error: 'A valid full name and email address are required.',
        });
        return;
      }

      const preferredContact = String(body.preferredContact || 'EMAIL').trim().toUpperCase();
      const modePreference = String(body.modePreference || 'REMOTE').trim().toUpperCase();
      const topic = String(body.topic || 'INDIVIDUAL_TAX').trim().slice(0, 120);
      const phone = body.phone ? String(body.phone).trim().slice(0, 40) : null;
      const timezone = body.timezone ? String(body.timezone).trim().slice(0, 80) : 'UTC';
      const message = body.message ? String(body.message).trim().slice(0, 2000) : null;
      const preferredWindows = Array.isArray(body.preferredWindows) ? body.preferredWindows.slice(0, 5) : [];

      if (!ALLOWED_CONTACT.has(preferredContact) || !ALLOWED_MODES.has(modePreference)) {
        res.status(400).json({
          received: false,
          code: 'CONSULTATION_INPUT_INVALID',
          error: 'Invalid preferredContact or modePreference.',
        });
        return;
      }

      const idemKeyRaw = req.header('Idempotency-Key') || req.header('idempotency-key');
      const idempotencyKey = idemKeyRaw ? idemKeyRaw.trim().slice(0, 128) : null;

      try {
        if (idempotencyKey) {
          const existing = await db.query(
            `SELECT reference FROM taxguard_consultation_requests WHERE idempotency_key = $1 LIMIT 1`,
            [idempotencyKey]
          );
          if (existing.rows.length > 0) {
            res.status(200).json({
              received: true,
              reference: String(existing.rows[0].reference),
              idempotent_replay: true,
            });
            return;
          }
        }

        const reference = `CR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

        await db.withTransaction(async (tx) => {
          await tx.query(
            `INSERT INTO taxguard_consultation_requests (
              reference, idempotency_key, full_name, email, phone, preferred_contact,
              topic, mode_preference, preferred_windows, timezone, message, consent_version, status
            ) VALUES (
              $1, $2, $3, $4, $5, $6,
              $7, $8, $9::jsonb, $10, $11, $12, 'NEW'
            )`,
            [
              reference,
              idempotencyKey,
              fullName,
              email,
              phone,
              preferredContact,
              topic,
              modePreference,
              JSON.stringify(preferredWindows),
              timezone,
              message,
              CONSENT_VERSION,
            ]
          );

          await recordAuditEvent(tx, {
            tenantId: 'public',
            actorUid: 'public_intake',
            actorRole: 'public',
            action: 'PUBLIC_CONSULTATION_REQUEST_CREATED',
            resourceType: 'consultation_request',
            resourceId: reference,
            outcome: 'SUCCESS',
            details: {
              topic,
              preferred_contact: preferredContact,
              mode_preference: modePreference,
              consent_version: CONSENT_VERSION,
            },
          });
        });

        res.status(201).json({ received: true, reference, idempotent_replay: false });
      } catch {
        res.status(503).json({
          received: false,
          code: 'DURABLE_STORE_UNAVAILABLE',
          error: 'Unable to persist consultation request to durable storage.',
        });
      }
    }
  );

  // Authenticated staff read endpoint for consultation intake queue
  router.get(
    '/consultation-requests',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'CONSULTATION_QUEUE_ROLE_DENIED'),
    async (_req: Request, res: Response) => {
      try {
        const result = await db.query(
          `SELECT reference, full_name, email, phone, preferred_contact, topic,
                  mode_preference, preferred_windows, timezone, message,
                  consent_version, status, created_at
           FROM taxguard_consultation_requests
           ORDER BY created_at DESC
           LIMIT 100`
        );
        res.json({
          items: result.rows.map((r) => ({
            reference: String(r.reference),
            fullName: String(r.full_name),
            email: String(r.email),
            phone: r.phone ? String(r.phone) : undefined,
            preferredContact: String(r.preferred_contact),
            topic: String(r.topic),
            modePreference: String(r.mode_preference),
            preferredWindows: Array.isArray(r.preferred_windows) ? r.preferred_windows : [],
            timezone: String(r.timezone),
            message: r.message ? String(r.message) : undefined,
            consentVersion: String(r.consent_version),
            status: String(r.status),
            createdAt: new Date(r.created_at).toISOString(),
          })),
        });
      } catch {
        res.status(503).json({
          code: 'DURABLE_STORE_UNAVAILABLE',
          error: 'Unable to read consultation requests from durable storage.',
        });
      }
    }
  );

  return router;
}
