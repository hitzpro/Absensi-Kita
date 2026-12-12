import { rfidAdapter } from '../../credentials/rfid.js';
import { getDb } from '../connection.js';

const POSTGRES_SQL = `
ALTER TABLE members ADD COLUMN IF NOT EXISTS rfid_uid VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE member_accounts ADD COLUMN IF NOT EXISTS bound_device_id VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE member_accounts ADD COLUMN IF NOT EXISTS bound_device_label VARCHAR(160) NOT NULL DEFAULT '';
ALTER TABLE member_accounts ADD COLUMN IF NOT EXISTS bound_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS member_notifications (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title VARCHAR(140) NOT NULL,
  body TEXT NOT NULL,
  category VARCHAR(32) NOT NULL DEFAULT 'admin_message',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_member_notifications_member ON member_notifications(member_id, id DESC);
`;

const SQLITE_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS member_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'admin_message',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_member_notifications_member ON member_notifications(member_id, id DESC);
`;

async function ensureSqliteColumn(
  tableName: string,
  columnName: string,
  columnDef: string
): Promise<void> {
  const db = getDb();
  const cols = await db.query<{ name: string }>(`PRAGMA table_info(${tableName})`);
  if (!cols.some((c) => c.name === columnName)) {
    await db.execRaw(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef};`);
  }
}

export async function runStage6Migrations(): Promise<void> {
  const db = getDb();

  if (db.dialect === 'postgres') {
    await db.execRaw(POSTGRES_SQL);
  } else {
    await ensureSqliteColumn('members', 'rfid_uid', "TEXT NOT NULL DEFAULT ''");
    await ensureSqliteColumn('member_accounts', 'bound_device_id', "TEXT NOT NULL DEFAULT ''");
    await ensureSqliteColumn('member_accounts', 'bound_device_label', "TEXT NOT NULL DEFAULT ''");
    await ensureSqliteColumn('member_accounts', 'bound_at', 'TEXT');
    await db.execRaw(SQLITE_TABLES_SQL);
  }

  const existingMigration = await db.query<{ version: string }>(
    'SELECT version FROM schema_migrations WHERE version = ?',
    ['003_rfid_qr_messages_device_lock']
  );

  if (existingMigration.length === 0) {
    await db.execute('INSERT INTO schema_migrations (version) VALUES (?)', [
      '003_rfid_qr_messages_device_lock',
    ]);
  }

  // Seed sample RFID UIDs for the first 4 demo members if they have no RFID yet
  const sampleRfidPairs: Array<[string, string]> = [
    ['EMP-001', 'RFID-001'],
    ['EMP-002', 'RFID-002'],
    ['EMP-003', 'RFID-003'],
    ['EMP-004', 'RFID-004'],
  ];
  const activeFlag = db.dialect === 'postgres' ? true : 1;

  for (const [code, uid] of sampleRfidPairs) {
    const members = await db.query<{ id: number; rfid_uid: string }>(
      'SELECT id, rfid_uid FROM members WHERE code = ? LIMIT 1',
      [code]
    );
    const m = members[0];
    if (!m) continue;

    const existingCreds = await db.query<{ id: number }>(
      'SELECT id FROM credentials WHERE member_id = ? AND type = ? AND is_active = ? LIMIT 1',
      [Number(m.id), 'rfid', activeFlag]
    );
    if (!m.rfid_uid && existingCreds.length === 0) {
      await rfidAdapter.enroll(Number(m.id), uid);
    }
  }
}
