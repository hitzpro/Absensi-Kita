import { runMigrations } from './migrations/001_initial_schema.js';
import { runPortalMigrations } from './migrations/002_user_portal_and_requests.js';
import { runStage6Migrations } from './migrations/003_rfid_qr_messages_device_lock.js';
import { runAslabMigrations } from './migrations/004_aslab_mode.js';
import { runAdminDeviceLockMigrations } from './migrations/005_admin_device_lock.js';

let initPromise: Promise<void> | null = null;

/**
 * Ensures all database tables and migrations are initialized once per process
 * (safe for both long-lived Node/Docker servers and Vercel serverless cold starts).
 */
export function ensureDbInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await runMigrations();
      await runPortalMigrations();
      await runStage6Migrations();
      await runAslabMigrations();
      await runAdminDeviceLockMigrations();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}
