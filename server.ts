/**
 * DESTRIA TAX SERVICES LLC — Full-Stack Express + Vite Server Entry Point
 * Serves Vite dev middleware in development and static production assets from dist/ in production.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT) || Number(process.env.APP_PORT) || 3000;
const HOST = process.env.NODE_ENV !== 'production' && process.env.TAXGUARD_LISTEN_HOST === '127.0.0.1'
  ? '127.0.0.1'
  : '0.0.0.0';

interface ConsultationRequestRecord {
  reference: string;
  fullName: string;
  email: string;
  phone?: string;
  preferredContact: string;
  topic: string;
  modePreference: string;
  preferredWindows?: Array<{ date: string; partOfDay: string }>;
  timezone?: string;
  message?: string;
  consentVersion: string;
  createdAt: string;
}

const consultationRequests: ConsultationRequestRecord[] = [];
const idempotencyRefs = new Map<string, string>();

const SAMPLE_CAREER_JOBS = [
  {
    id: 'job_senior_tax_cpa',
    title: 'Senior Tax Manager (CPA)',
    department: 'Tax Advisory & Preparation',
    location: 'Remote / Houston, TX',
    type: 'Full-Time',
    status: 'open',
    summary: 'Lead complex individual, partnership (1065), and S-Corp (1120-S) tax engagements and independent quality reviews.',
    description: 'Oversee federal and multi-state tax return preparation, review complex tax positions, and mentor tax associates.',
    requirements: ['Active CPA license', '5+ years public accounting tax experience', 'Multi-state compliance proficiency'],
    postedDate: '2026-01-15',
  },
  {
    id: 'job_tax_accountant',
    title: 'Tax & Bookkeeping Associate',
    department: 'Client Accounting Services',
    location: 'Remote',
    type: 'Full-Time',
    status: 'open',
    summary: 'Manage monthly close cycles, bank reconciliations, book-to-tax adjustments, and source document validation.',
    description: 'Support small-business and high-net-worth clients with general ledger maintenance and Stage 02/03 document reconciliation.',
    requirements: ['Bachelor degree in Accounting or Finance', '2+ years bookkeeping/tax experience', 'Strong attention to audit trails'],
    postedDate: '2026-02-01',
  },
];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'destria-taxguard',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/auth/local-login-status', (_req, res) => {
    res.json({
      localLoginAvailable: false,
      mode: process.env.NODE_ENV || 'development',
    });
  });

  app.post('/api/auth/login', (_req, res) => {
    res.status(401).json({
      code: 'LOCAL_AUTH_UNAVAILABLE',
      error: 'Local password authentication is not enabled without a configured identity provider.',
    });
  });

  app.get('/api/auth/me', (_req, res) => {
    res.status(401).json({ code: 'UNAUTHENTICATED', user: null });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/public/consultation-requests/consent', (_req, res) => {
    res.json({
      version: '2026-01',
      text: 'I understand that submitting this consultation request does not establish a formal CPA-client relationship until an engagement letter is signed.',
    });
  });

  app.post('/api/public/consultation-requests', (req, res) => {
    const body = req.body || {};
    if (body.website) {
      res.status(400).json({ received: false, code: 'CONSULTATION_INPUT_INVALID' });
      return;
    }
    if (!body.consent || !body.consentVersion) {
      res.status(400).json({ received: false, code: 'CONSULTATION_CONSENT_REQUIRED' });
      return;
    }
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim();
    if (fullName.length < 2 || !email.includes('@')) {
      res.status(400).json({ received: false, code: 'CONSULTATION_INPUT_INVALID' });
      return;
    }

    const idemKey = String(req.header('Idempotency-Key') || '');
    if (idemKey && idempotencyRefs.has(idemKey)) {
      res.json({ received: true, reference: idempotencyRefs.get(idemKey) });
      return;
    }

    const reference = `CR-${Date.now().toString(36).toUpperCase()}`;
    if (idemKey) idempotencyRefs.set(idemKey, reference);

    consultationRequests.push({
      reference,
      fullName,
      email,
      phone: body.phone ? String(body.phone) : undefined,
      preferredContact: String(body.preferredContact || 'EMAIL'),
      topic: String(body.topic || 'INDIVIDUAL_TAX'),
      modePreference: String(body.modePreference || 'REMOTE'),
      preferredWindows: Array.isArray(body.preferredWindows) ? body.preferredWindows : [],
      timezone: body.timezone ? String(body.timezone) : 'UTC',
      message: body.message ? String(body.message) : undefined,
      consentVersion: String(body.consentVersion),
      createdAt: new Date().toISOString(),
    });

    res.status(201).json({ received: true, reference });
  });

  app.get('/api/careers/jobs', (_req, res) => {
    res.json({ jobs: SAMPLE_CAREER_JOBS });
  });

  app.get('/api/careers/jobs/:id', (req, res) => {
    const job = SAMPLE_CAREER_JOBS.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ code: 'JOB_NOT_FOUND' });
      return;
    }
    res.json({ job });
  });

  app.get('/api/tax-forms', (_req, res) => {
    res.json({
      disclaimer: 'Reference catalog. Listing a form does not mean TaxGuard can prepare or file it.',
      catalogTaxYears: [2025, 2024, 2023],
      groups: [
        { id: 'individual-1040', label: 'Individual (Form 1040)' },
        { id: 'partnerships-1065', label: 'Partnerships (Form 1065)' },
        { id: 'c-corporations-1120', label: 'C Corporations (Form 1120)' },
        { id: 's-corporations-1120s', label: 'S Corporations (Form 1120-S)' },
        { id: 'state-local', label: 'State & Local Coverage' },
        { id: 'search-reference', label: 'Readiness & Pipeline Reference' },
      ],
      coreCategories: [],
      stateCategories: [],
      federalForms: [],
      states: [],
      preparationPipeline: [],
    });
  });

  app.get('/api/admin/provider-readiness', (_req, res) => {
    res.json({
      providers: [
        {
          provider: 'Supabase Identity & Vault',
          status: process.env.VITE_SUPABASE_URL ? 'configured' : 'unconfigured',
          description: 'External authentication and private storage integration.',
          lastChecked: new Date().toISOString(),
        },
        {
          provider: 'Local Development Store',
          status: 'active',
          description: 'In-memory preview API handlers.',
          lastChecked: new Date().toISOString(),
        },
      ],
    });
  });

  app.use('/api', (_req, res) => {
    res.status(503).json({
      code: 'DURABLE_STORE_UNAVAILABLE',
      error: 'This durable backend endpoint is not configured in preview mode.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: HOST,
        port: PORT,
        hmr: false,
      },
      appType: 'spa',
    });

    app.use((req, res, next) => {
      let requested = req.originalUrl;
      try {
        requested = decodeURIComponent(requested);
      } catch {
        // check raw url
      }
      if (/design-reference/i.test(requested)) {
        res.sendStatus(404);
        return;
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const indexPath = path.join(distPath, 'index.html');

    app.use(express.static(distPath));

    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/webhooks')) {
        next();
        return;
      }
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output missing.');
      }
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`[DESTRIA TAX SERVICES LLC] Server running on http://${HOST}:${PORT}`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[TaxGuard Server] Received ${signal}. Shutting down...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((error) => {
  console.error('Fatal server startup error:', error);
  process.exit(1);
});
