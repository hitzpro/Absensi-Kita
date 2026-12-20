import { getDb } from '../connection.js';

const POSTGRES_SQL = `
CREATE TABLE IF NOT EXISTS aslab_schedules (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  day_key VARCHAR(3) NOT NULL,
  shift_number INTEGER NOT NULL,
  time_range VARCHAR(32) NOT NULL DEFAULT '',
  lab_name VARCHAR(120) NOT NULL DEFAULT '',
  course_info TEXT NOT NULL DEFAULT '',
  assistant_name VARCHAR(120) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_aslab_schedules_day_shift ON aslab_schedules (day_key, shift_number);
CREATE INDEX IF NOT EXISTS idx_aslab_schedules_member ON aslab_schedules (member_id);

CREATE TABLE IF NOT EXISTS aslab_at_late_events (
  id SERIAL PRIMARY KEY,
  date VARCHAR(10) NOT NULL UNIQUE,
  triggered_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  grace_minutes INTEGER NOT NULL DEFAULT 10,
  at_holder_name VARCHAR(120) NOT NULL DEFAULT '',
  affected_shifts_json TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS aslab_at_late_confirmations (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES aslab_at_late_events(id) ON DELETE CASCADE,
  date VARCHAR(10) NOT NULL,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  shift_numbers_json TEXT NOT NULL DEFAULT '[]',
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (date, member_id)
);

CREATE INDEX IF NOT EXISTS idx_aslab_at_late_conf_date ON aslab_at_late_confirmations (date);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id SERIAL PRIMARY KEY,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  platform VARCHAR(16) NOT NULL,
  endpoint_or_token TEXT NOT NULL UNIQUE,
  subscription_json TEXT NOT NULL DEFAULT '',
  device_id VARCHAR(128) NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subs_member ON push_subscriptions (member_id);
`;

const SQLITE_SQL = `
CREATE TABLE IF NOT EXISTS aslab_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  day_key TEXT NOT NULL,
  shift_number INTEGER NOT NULL,
  time_range TEXT NOT NULL DEFAULT '',
  lab_name TEXT NOT NULL DEFAULT '',
  course_info TEXT NOT NULL DEFAULT '',
  assistant_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_aslab_schedules_day_shift ON aslab_schedules (day_key, shift_number);
CREATE INDEX IF NOT EXISTS idx_aslab_schedules_member ON aslab_schedules (member_id);

CREATE TABLE IF NOT EXISTS aslab_at_late_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  triggered_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  grace_minutes INTEGER NOT NULL DEFAULT 10,
  at_holder_name TEXT NOT NULL DEFAULT '',
  affected_shifts_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS aslab_at_late_confirmations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES aslab_at_late_events(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  shift_numbers_json TEXT NOT NULL DEFAULT '[]',
  confirmed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (date, member_id)
);

CREATE INDEX IF NOT EXISTS idx_aslab_at_late_conf_date ON aslab_at_late_confirmations (date);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  endpoint_or_token TEXT NOT NULL UNIQUE,
  subscription_json TEXT NOT NULL DEFAULT '',
  device_id TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_push_subs_member ON push_subscriptions (member_id);
`;

export async function runAslabScheduleAndPushMigrations(): Promise<void> {
  const db = getDb();
  await db.execRaw(db.dialect === 'postgres' ? POSTGRES_SQL : SQLITE_SQL);
  await db.execute(
    'INSERT INTO schema_migrations (version) VALUES (?) ON CONFLICT (version) DO NOTHING',
    ['006_aslab_schedules_and_push']
  );
}
