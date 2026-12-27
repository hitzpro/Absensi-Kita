import { getDb } from '../connection.js';

const POSTGRES_SQL = `
CREATE TABLE IF NOT EXISTS undo_snapshots (
  token VARCHAR(64) PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  kind VARCHAR(32) NOT NULL,
  payload_json TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_undo_snapshots_expires ON undo_snapshots (expires_at);
`;

const SQLITE_SQL = `
CREATE TABLE IF NOT EXISTS undo_snapshots (
  token TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_undo_snapshots_expires ON undo_snapshots (expires_at);
`;

export async function runUndoSnapshotsMigrations(): Promise<void> {
  const db = getDb();
  await db.execRaw(db.dialect === 'postgres' ? POSTGRES_SQL : SQLITE_SQL);
  await db.execute(
    'INSERT INTO schema_migrations (version) VALUES (?) ON CONFLICT (version) DO NOTHING',
    ['009_undo_snapshots']
  );
}
