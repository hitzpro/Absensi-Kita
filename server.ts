import fs from 'node:fs';
import http from 'node:http';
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
  const httpServer = http.createServer(app);
  app.set('trust proxy', env.trustProxy);
  app.disable('x-powered-by');

  // Compression and security middleware
  app.use(compression({ threshold: 512 }));
  app.use(securityHeadersMiddleware);
  app.use(corsGuardMiddleware);
  app.use(requestTelemetryMiddleware);
  app.use(express.json({ limit: '512kb' }));

  // Versioned REST API
  app.use('/api/v1', v1Router);
  app.use('/api', apiNotFoundHandler);
  app.use('/api', apiErrorHandler);

  // Frontend serving: Vite middleware in dev, optimized static dist in production
  if (!env.isProd) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: hmrDisabled
        ? {
            middlewareMode: true,
            allowedHosts: true,
            hmr: false,
            ws: false,
          }
        : {
            middlewareMode: true,
            allowedHosts: true,
            ws: { server: httpServer },
          },
      appType: 'spa',
    });

    if (hmrDisabled) {
      // Vite still injects /@vite/client in middlewareMode even with hmr:false/ws:false;
      // serve a clean no-op client shim that keeps CSS injection working without opening a WebSocket.
      const noopViteClient = [
        'import "/node_modules/vite/dist/client/env.mjs";',
        'const sheetsMap = new Map();',
        'let lastInsertedStyle;',
        'export function updateStyle(id, content) {',
        '  let style = sheetsMap.get(id);',
        '  if (!style) {',
        '    style = document.createElement("style");',
        '    style.setAttribute("type", "text/css");',
        '    style.setAttribute("data-vite-dev-id", id);',
        '    style.textContent = content;',
        '    if (!lastInsertedStyle) {',
        '      document.head.appendChild(style);',
        '      setTimeout(() => { lastInsertedStyle = undefined; }, 0);',
        '    } else {',
        '      lastInsertedStyle.insertAdjacentElement("afterend", style);',
        '    }',
        '    lastInsertedStyle = style;',
        '  } else if (style.textContent !== content) {',
        '    style.textContent = content;',
        '  }',
        '  sheetsMap.set(id, style);',
        '}',
        'export function removeStyle(id) {',
        '  const style = sheetsMap.get(id);',
        '  if (style && style.parentNode) style.parentNode.removeChild(style);',
        '  sheetsMap.delete(id);',
        '}',
        'export function createHotContext() {',
        '  return {',
        '    data: {},',
        '    accept() {},',
        '    acceptExports() {},',
        '    dispose() {},',
        '    prune() {},',
        '    decline() {},',
        '    invalidate() {},',
        '    on() {},',
        '    off() {},',
        '    send() {},',
        '  };',
        '}',
        'export function injectQuery(url, queryToInject) {',
        '  if (url[0] !== "." && url[0] !== "/") return url;',
        '  const pathname = url.replace(/[?#].*$/, "");',
        '  const { search, hash } = new URL(url, "http://vite.dev");',
        '  return `${pathname}?${queryToInject}${search ? `&` + search.slice(1) : ""}${hash || ""}`;',
        '}',
        'export class ErrorOverlay extends HTMLElement {}',
      ].join('\n');

      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(noopViteClient);
      });
    }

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

  const server = httpServer.listen(env.port, '0.0.0.0', () => {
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
