/**
 * DESTRIA TAX SERVICES LLC — Server Entry Point
 * Express + PostgreSQL Authority + Vite middleware / production static server on port 3000.
 */
import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { closeDb, getDb } from './src/server/db/postgres';
import { ensureSchema } from './src/server/db/schema';
import { seedDatabase } from './src/server/db/seed';
import { createTaxGuardApp } from './src/server/app';

const PORT = Number(process.env.PORT || process.env.APP_PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function startServer() {
  const db = await getDb();
  await ensureSchema(db);
  await seedDatabase(db);

  const app = createTaxGuardApp(db);

  // Serve /public static assets
  const publicDir = path.resolve(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  if (!IS_PRODUCTION) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
    }
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[DESTRIA TAX SERVICES LLC] Server listening on http://0.0.0.0:${PORT} (DB: ${db.engine})`);
  });

  const gracefulShutdown = async (signal: string) => {
    console.log(`[Server] Received ${signal}, shutting down...`);
    server.close(async () => {
      await closeDb().catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGTERM', () => void gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => void gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
