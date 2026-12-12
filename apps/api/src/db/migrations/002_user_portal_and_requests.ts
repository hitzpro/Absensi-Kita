import { hashPassword } from '../../utils/crypto.js';
import { getDb } from '../connection.js';

const POSTGRES_PORTAL_SQL = `
CREATE TABLE IF NOT EXISTS member_accounts (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
  username VARCHAR(64) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  leave_quota INTEGER NOT NULL DEFAULT 12,
  class_or_dept VARCHAR(100) NOT NULL DEFAULT '',
  advisor_or_supervisor VARCHAR(120) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS member_requests (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  category VARCHAR(24) NOT NULL,
  title VARCHAR(100) NOT NULL,
  target_date VARCHAR(10) NOT NULL,
  requested_time VARCHAR(24) NOT NULL DEFAULT '',
  course_name VARCHAR(100) NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  attachment_name VARCHAR(160) NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  admin_note TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_member_requests_member ON member_requests(member_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_member_requests_status ON member_requests(status, id DESC);

CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  title VARCHAR(140) NOT NULL,
  body TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

const SQLITE_PORTAL_SQL = `
CREATE TABLE IF NOT EXISTS member_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  leave_quota INTEGER NOT NULL DEFAULT 12,
  class_or_dept TEXT NOT NULL DEFAULT '',
  advisor_or_supervisor TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS member_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  target_date TEXT NOT NULL,
  requested_time TEXT NOT NULL DEFAULT '',
  course_name TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  attachment_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  admin_note TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_member_requests_member ON member_requests(member_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_member_requests_status ON member_requests(status, id DESC);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export async function runPortalMigrations(): Promise<void> {
  const db = getDb();
  const schemaSql = db.dialect === 'postgres' ? POSTGRES_PORTAL_SQL : SQLITE_PORTAL_SQL;
  await db.execRaw(schemaSql);

  const existingMigration = await db.query<{ version: string }>(
    'SELECT version FROM schema_migrations WHERE version = ?',
    ['002_user_portal_and_requests']
  );

  if (existingMigration.length === 0) {
    await db.execute('INSERT INTO schema_migrations (version) VALUES (?)', [
      '002_user_portal_and_requests',
    ]);
  }

  // Seed default demo user1 -> EMP-001 (or first member) when no member_accounts exist
  const accountCountRows = await db.query<{ total: number | string }>(
    'SELECT COUNT(*) AS total FROM member_accounts'
  );
  if (Number(accountCountRows[0]?.total ?? 0) === 0) {
    const firstMemberRows = await db.query<{ id: number }>(
      "SELECT id FROM members WHERE code = 'EMP-001' UNION ALL SELECT id FROM members ORDER BY id ASC LIMIT 1"
    );
    const firstMember = firstMemberRows[0];
    if (firstMember) {
      const passwordHash = await hashPassword('user1234');
      await db.execute(
        `INSERT INTO member_accounts (member_id, username, password_hash, leave_quota, class_or_dept, advisor_or_supervisor)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          Number(firstMember.id),
          'user1',
          passwordHash,
          12,
          'Divisi Operasional · XII IPA 2',
          'Ratna Sari, S.Pd. / Dr. Hendra',
        ]
      );

      const reqCountRows = await db.query<{ total: number | string }>(
        'SELECT COUNT(*) AS total FROM member_requests'
      );
      if (Number(reqCountRows[0]?.total ?? 0) === 0) {
        const nowIso = new Date().toISOString();
        await db.execute(
          `INSERT INTO member_requests
           (member_id, category, title, target_date, requested_time, reason, status, admin_note, reviewed_at)
           VALUES (?, 'leave', 'Izin', '2026-12-08', '', 'Keperluan keluarga', 'approved', 'Disetujui admin', ?)`,
          [Number(firstMember.id), nowIso]
        );
        await db.execute(
          `INSERT INTO member_requests
           (member_id, category, title, target_date, requested_time, reason, status, admin_note)
           VALUES (?, 'correction', 'Koreksi Lupa Absen Pulang', '2026-12-10', '17:15', 'Lupa tap pulang saat rapat selesai', 'pending', '')`,
          [Number(firstMember.id)]
        );
      }
    }
  }

  // Seed default announcement if empty
  const annRows = await db.query<{ total: number | string }>(
    'SELECT COUNT(*) AS total FROM announcements'
  );
  if (Number(annRows[0]?.total ?? 0) === 0) {
    const activeFlag = db.dialect === 'postgres' ? true : 1;
    await db.execute('INSERT INTO announcements (title, body, is_active) VALUES (?, ?, ?)', [
      'Penyesuaian Jam Operasional Akhir Tahun',
      'Kiosk aktif pukul 07:00 – 18:00 sesuai jadwal operasional. Harap melakukan absen tepat waktu.',
      activeFlag,
    ]);
  }
}
