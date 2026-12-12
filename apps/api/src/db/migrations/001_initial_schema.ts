import { env } from '../../config/env.js';
import { hashPassword } from '../../utils/crypto.js';
import { getDb } from '../connection.js';

const POSTGRES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS members (
  id SERIAL PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  code VARCHAR(64) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credentials (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  type VARCHAR(24) NOT NULL,
  secret_hash VARCHAR(128) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_credentials_lookup ON credentials(type, secret_hash, is_active);

CREATE TABLE IF NOT EXISTS attendances (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  date VARCHAR(10) NOT NULL,
  check_in_at TIMESTAMPTZ NOT NULL,
  check_out_at TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL,
  source VARCHAR(24) NOT NULL DEFAULT 'kiosk',
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_attendances_member_date ON attendances(member_id, date);
CREATE INDEX IF NOT EXISTS idx_attendances_date ON attendances(date);

CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  username VARCHAR(64) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS settings (
  key VARCHAR(64) PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kiosk_devices (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  device_key_hash VARCHAR(128) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  action VARCHAR(64) NOT NULL,
  target VARCHAR(160) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
`;

const SQLITE_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_credentials_lookup ON credentials(type, secret_hash, is_active);

CREATE TABLE IF NOT EXISTS attendances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  check_in_at TEXT NOT NULL,
  check_out_at TEXT,
  status TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'kiosk',
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_attendances_member_date ON attendances(member_id, date);
CREATE INDEX IF NOT EXISTS idx_attendances_date ON attendances(date);

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kiosk_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  device_key_hash TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
`;

const DEFAULT_SETTINGS: Array<[string, string]> = [
  ['organization_name', 'Open Attendance'],
  ['work_start_time', '08:00'],
  ['work_end_time', '17:00'],
  ['late_tolerance_minutes', '15'],
  ['allow_multiple_shifts', 'false'],
  ['enforce_time_window', 'false'],
  ['check_in_cutoff_time', '12:00'],
];

export async function runMigrations(): Promise<void> {
  const db = getDb();
  const schemaSql = db.dialect === 'postgres' ? POSTGRES_SCHEMA_SQL : SQLITE_SCHEMA_SQL;
  await db.execRaw(schemaSql);

  const existingMigration = await db.query<{ version: string }>(
    'SELECT version FROM schema_migrations WHERE version = ?',
    ['001_initial_schema']
  );

  if (existingMigration.length === 0) {
    await db.execute('INSERT INTO schema_migrations (version) VALUES (?)', ['001_initial_schema']);
  }

  for (const [key, value] of DEFAULT_SETTINGS) {
    const existingSetting = await db.query<{ key: string }>(
      'SELECT key FROM settings WHERE key = ?',
      [key]
    );
    if (existingSetting.length === 0) {
      await db.execute('INSERT INTO settings (key, value) VALUES (?, ?)', [key, value]);
    }
  }

  // Seed initial admin only when explicitly provided via .env
  if (env.security.seedAdminUser && env.security.seedAdminPassword) {
    const existingAdmin = await db.query<{ id: number }>(
      'SELECT id FROM admins WHERE username = ?',
      [env.security.seedAdminUser]
    );
    if (existingAdmin.length === 0) {
      const passwordHash = await hashPassword(env.security.seedAdminPassword);
      await db.execute('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [
        env.security.seedAdminUser,
        passwordHash,
      ]);
    }
  }
}
