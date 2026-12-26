import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { closeDb, getDb } from './db/postgres';
import { assertLocalDevelopmentDatabase } from './db/developmentDatabaseGuard';
import { ensureSchema } from './db/schema';
import { seedDatabase } from './db/seed';
import { createTaxGuardApp } from './postgresApp';
import { mountRetiredLegacyRoutes } from './routes/retiredLegacyRoutes';

/**
 * Local development server over the embedded (or loopback) PostgreSQL application.
 *
 * It creates its own schema and seeds demo accounts with published passwords. It therefore refuses production and any
 * database that is not on this machine; hosted schemas change only through the reviewed migration process.
 */
export async function startPostgresDevelopmentServer(port: number): Promise<void> {
  assertLocalDevelopmentDatabase(process.env);
  const db = await getDb();
  await ensureSchema(db);
  await seedDatabase(db);

  const app = express();
  mountRetiredLegacyRoutes(app);
  app.use(createTaxGuardApp(db));

  const publicDir = path.resolve(process.cwd(), 'public');
  if (fs.existsSync(publicDir)) app.use(express.static(publicDir));

  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({ server: { middlewareMode: true, hmr: false }, appType: 'spa' });
  // The development server can serve any file in the repository. Reference designs stay private, as in production.
  app.use((req, res, next) => {
    let requested = req.originalUrl;
    try { requested = decodeURIComponent(requested); } catch { /* the raw form is checked below */ }
    if (/design-reference/i.test(requested)) { res.sendStatus(404); return; }
    next();
  });
  app.use(vite.middlewares);

  const host = process.env.TAXGUARD_LISTEN_HOST === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
  const server = app.listen(port, host, () => {
    console.log(`[DESTRIA TAX SERVICES LLC] Development server listening on http://${host}:${port} (DB: ${db.engine})`);
  });
  const stop = () => {
    server.close(() => { void closeDb().catch(() => undefined).finally(() => process.exit(0)); });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
