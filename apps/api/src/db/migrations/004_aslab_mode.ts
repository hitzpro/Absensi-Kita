import { env } from '../../config/env.js';
import { hashPassword } from '../../utils/crypto.js';
import { getDb } from '../connection.js';

const POSTGRES_ASLAB_SQL = `
CREATE TABLE IF NOT EXISTS aslab_daily_archives (
  date VARCHAR(10) PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

const SQLITE_ASLAB_SQL = `
CREATE TABLE IF NOT EXISTS aslab_daily_archives (
  date TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const DEFAULT_ASLAB_SETTINGS = JSON.stringify({
  lateLimitMinutes: 10,
  defaultRowsCount: 5,
  maxAssignPerShift: 6,
});

export async function runAslabMigrations(): Promise<void> {
  const db = getDb();
  const schemaSql = db.dialect === 'postgres' ? POSTGRES_ASLAB_SQL : SQLITE_ASLAB_SQL;
  await db.execRaw(schemaSql);

  const existingMigration = await db.query<{ version: string }>(
    'SELECT version FROM schema_migrations WHERE version = ?',
    ['004_aslab_mode']
  );

  if (existingMigration.length === 0) {
    await db.execute('INSERT INTO schema_migrations (version) VALUES (?)', ['004_aslab_mode']);
  }

  // Ensure default Aslab settings exist
  const defaultSettings: Array<[string, string]> = [
    ['aslab_mode', 'true'],
    ['aslab_settings', DEFAULT_ASLAB_SETTINGS],
  ];

  for (const [key, value] of defaultSettings) {
    const existing = await db.query<{ key: string }>('SELECT key FROM settings WHERE key = ?', [key]);
    if (existing.length === 0) {
      await db.execute('INSERT INTO settings (key, value) VALUES (?, ?)', [key, value]);
    }
  }

  // Seed ONLY the default initial Admin account when admins table is empty (no dummy user/assistant accounts).
  // Flag admin_force_credential_update='true' so default admin is prompted to change username & password on first login.
  const adminCountRows = await db.query<{ total: number | string }>(
    'SELECT COUNT(*) AS total FROM admins'
  );
  if (Number(adminCountRows[0]?.total ?? 0) === 0) {
    const defaultAdminUser = env.security.seedAdminUser || 'admin';
    const defaultAdminPass = env.security.seedAdminPassword || 'admin1234';
    const passwordHash = await hashPassword(defaultAdminPass);
    await db.execute('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [
      defaultAdminUser,
      passwordHash,
    ]);

    const existingFlag = await db.query<{ key: string }>(
      "SELECT key FROM settings WHERE key = 'admin_force_credential_update'"
    );
    if (existingFlag.length === 0) {
      await db.execute(
        "INSERT INTO settings (key, value) VALUES ('admin_force_credential_update', 'true')"
      );
    } else {
      await db.execute(
        "UPDATE settings SET value = 'true' WHERE key = 'admin_force_credential_update'"
      );
    }
  }
}
