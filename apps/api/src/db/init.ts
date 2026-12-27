import { getDb } from './connection.js';
import { runMigrations } from './migrations/001_initial_schema.js';
import { runPortalMigrations } from './migrations/002_user_portal_and_requests.js';
import { runStage6Migrations } from './migrations/003_rfid_qr_messages_device_lock.js';
import { runAslabMigrations } from './migrations/004_aslab_mode.js';
import { runAdminDeviceLockMigrations } from './migrations/005_admin_device_lock.js';
import { runAslabScheduleAndPushMigrations } from './migrations/006_aslab_schedules_and_push.js';
import { runAslabScheduleRolesMigrations } from './migrations/007_aslab_schedule_roles.js';
import { runAttendanceLocationMigrations } from './migrations/008_attendance_location.js';
import { runUndoSnapshotsMigrations } from './migrations/009_undo_snapshots.js';

const MIGRATION_STEPS: Array<{ version: string; run: () => Promise<void> }> = [
  { version: '001_initial_schema', run: runMigrations },
  { version: '002_user_portal_and_requests', run: runPortalMigrations },
  { version: '003_rfid_qr_messages_device_lock', run: runStage6Migrations },
  { version: '004_aslab_mode', run: runAslabMigrations },
  { version: '005_admin_device_lock', run: runAdminDeviceLockMigrations },
  { version: '006_aslab_schedules_and_push', run: runAslabScheduleAndPushMigrations },
  { version: '007_aslab_schedule_roles', run: runAslabScheduleRolesMigrations },
  { version: '008_attendance_location', run: runAttendanceLocationMigrations },
  { version: '009_undo_snapshots', run: runUndoSnapshotsMigrations },
];

let initPromise: Promise<void> | null = null;

/**
 * Ensures all database tables and migrations are initialized once per process.
 * Fast-path: checks `schema_migrations` in ONE lightweight query so warm/cold
 * serverless starts skip all DDL round-trips when migrations are already applied.
 */
export function ensureDbInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      const db = getDb();
      let applied = new Set<string>();
      try {
        const rows = await db.query<{ version: string }>('SELECT version FROM schema_migrations');
        applied = new Set(rows.map((r) => String(r.version)));
      } catch {
        // Fresh database where schema_migrations table does not exist yet
      }

      const pending = MIGRATION_STEPS.filter((step) => !applied.has(step.version));
      if (pending.length === 0) {
        return;
      }

      for (const step of pending) {
        await step.run();
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}
