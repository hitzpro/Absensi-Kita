import compression from 'compression';
import express, { Express } from 'express';
import { env } from './config/env.js';
import { ensureDbInitialized } from './db/init.js';
import { apiErrorHandler, apiNotFoundHandler } from './middleware/errorHandler.js';
import {
  corsGuardMiddleware,
  requestTelemetryMiddleware,
  securityHeadersMiddleware,
} from './middleware/security.js';
import { v1Router } from './routes/v1.js';

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');

  app.use(compression({ threshold: 512 }));
  app.use(securityHeadersMiddleware);
  app.use(corsGuardMiddleware);
  app.use(requestTelemetryMiddleware);
  app.use(express.json({ limit: '512kb' }));

  // Fast liveness probe before DB init so Vercel serverless health can always be checked independently
  app.get('/api/v1/health/live', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      data: {
        status: 'alive',
        provider: env.supabase.enabled ? 'supabase' : env.db.dialect,
        uptimeSeconds: Math.floor(process.uptime()),
        serverTime: new Date().toISOString(),
      },
      error: null,
    });
  });

  // Ensure DB schema migrations have run before serving any DB-backed API route
  app.use('/api/v1', async (_req, _res, next) => {
    try {
      await ensureDbInitialized();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/v1', v1Router);
  app.use('/api', apiNotFoundHandler);
  app.use('/api', apiErrorHandler);

  return app;
}
