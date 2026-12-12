import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import { env } from './apps/api/src/config/env.js';
import { getDb } from './apps/api/src/db/connection.js';
import { runMigrations } from './apps/api/src/db/migrations/001_initial_schema.js';
import { runPortalMigrations } from './apps/api/src/db/migrations/002_user_portal_and_requests.js';
import { runStage6Migrations } from './apps/api/src/db/migrations/003_rfid_qr_messages_device_lock.js';
import { attendanceRepository } from './apps/api/src/repositories/attendanceRepository.js';
import { apiErrorHandler, apiNotFoundHandler } from './apps/api/src/middleware/errorHandler.js';
import {
  corsGuardMiddleware,
  requestTelemetryMiddleware,
  securityHeadersMiddleware,
} from './apps/api/src/middleware/security.js';
import { v1Router } from './apps/api/src/routes/v1.js';

async function bootstrap(): Promise<void> {
  await runMigrations();
  await attendanceRepository.seedInitialDemoDataIfEmpty();
  await runPortalMigrations();
  await runStage6Migrations();

  const app = express();
  app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');

  // Compression and security middleware
  app.use(compression({ threshold: 512 }));
  app.use(securityHeadersMiddleware);
  app.use(corsGuardMiddleware);
  app.use(requestTelemetryMiddleware);
  app.use(express.json({ limit: '64kb' }));

  // Versioned REST API
  app.use('/api/v1', v1Router);
  app.use('/api', apiNotFoundHandler);
  app.use('/api', apiErrorHandler);

  // Frontend serving: Vite middleware in dev, optimized static dist in production
  if (!env.isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const assetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      app.use('/assets', express.static(assetsDir, { maxAge: '1y', immutable: true }));
    }
    app.use(express.static(distDir, { maxAge: 0 }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(env.port, '0.0.0.0', () => {
    console.log(
      `[Open Attendance] Listening on http://0.0.0.0:${env.port} (db=${env.db.dialect}, env=${env.nodeEnv})`
    );
  });

  // Graceful shutdown for zero-downtime rolling updates behind load balancer
  let isShuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[Open Attendance] Received ${signal}, draining connections...`);

    server.close(async () => {
      try {
        await getDb().close();
        console.log('[Open Attendance] Clean shutdown complete.');
        process.exit(0);
      } catch (err) {
        console.error('[Open Attendance] Shutdown error:', err);
        process.exit(1);
      }
    });

    // Force exit after 10s if sockets hang
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('[Open Attendance] Fatal startup error:', err);
  process.exit(1);
});
