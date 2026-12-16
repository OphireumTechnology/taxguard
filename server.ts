import { mountRetiredLegacyRoutes } from './src/server/routes/retiredLegacyRoutes';
/**
 * DESTRIA TAX SERVICES LLC — Server Entry Point
 * Express + PostgreSQL Authority + Vite middleware / production static server on port 3000.
 */
import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createProductionApp } from './src/server/productionApp';
import { closeDb, getDb } from './src/server/db/postgres';
import { ensureSchema } from './src/server/db/schema';
import { seedDatabase } from './src/server/db/seed';
import { createTaxGuardApp } from './src/server/postgresApp';

const PORT = Number(process.env.PORT || process.env.APP_PORT || 3000);
if (!process.env.NODE_ENV && typeof __filename !== 'undefined' && __filename.endsWith('server.cjs')) {
  process.env.NODE_ENV = 'production';
}
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function startServer() {
  // A host without PostgreSQL can report liveness but cannot serve client data.
  if (IS_PRODUCTION && !process.env.DATABASE_URL?.trim()) {
    const unavailable = express();
    unavailable.get(['/healthz', '/api/health'], (_req, res) => res.json({ process: 'healthy', ready: false }));
    unavailable.use((_req, res) => res.status(503).json({ code: 'DATABASE_UNAVAILABLE' }));
    unavailable.listen(PORT, '0.0.0.0');
    return;
  }
  const db = await getDb();
  await ensureSchema(db);
  if (!IS_PRODUCTION) await seedDatabase(db);

  const app = express();
  if (IS_PRODUCTION && process.env.TAXGUARD_PRODUCTION_ROUTE_CUTOVER?.split(',').some(key => key.trim() === 'communications')) {
    const durable = createProductionApp();
    app.use((req, res, next) => /^\/api\/communications(?:\/|$)/.test(req.path) ? durable(req, res, next) : next());
  }
  mountRetiredLegacyRoutes(app);
  app.use(createTaxGuardApp(db));

  // Serve /public static assets
  const publicDir = path.resolve(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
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

  const listenHost = process.env.TAXGUARD_LISTEN_HOST === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0';
  const server = app.listen(PORT, listenHost, () => {
    console.log(`[DESTRIA TAX SERVICES LLC] Server listening on http://${listenHost}:${PORT} (DB: ${db.engine})`);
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
