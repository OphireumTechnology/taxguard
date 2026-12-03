/**
 * DESTRIA TAX SERVICES LLC — Full-Stack Express + Vite Server Entry Point
 *
 * Initializes the durable PostgreSQL database adapter (pg.Pool when DATABASE_URL is set,
 * or durable on-disk PGlite locally), mounts the canonical Express API application, and
 * serves Vite dev middleware in development or static dist/ assets in production.
 */

import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createTaxGuardDatabase } from './src/server/db/database';
import { createTaxGuardApp } from './src/server/app';

const PORT = Number(process.env.PORT) || Number(process.env.APP_PORT) || 3000;
const HOST =
  process.env.NODE_ENV !== 'production' && process.env.TAXGUARD_LISTEN_HOST === '127.0.0.1'
    ? '127.0.0.1'
    : '0.0.0.0';

async function startServer() {
  const db = await createTaxGuardDatabase();
  const app = createTaxGuardApp(db);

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
    console.log(
      `[DESTRIA TAX SERVICES LLC] Server running on http://${HOST}:${PORT} (db=${db.driver}, durable=${db.durable})`
    );
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[TaxGuard Server] Received ${signal}. Shutting down...`);
    server.close(async () => {
      await db.close().catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((error) => {
  console.error('Fatal server startup error:', error);
  process.exit(1);
});
