import { getDb } from '../connection.js';

const POSTGRES_SQL = `
ALTER TABLE admins ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE admins ADD COLUMN IF NOT EXISTS locked_device_id VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE admins ADD COLUMN IF NOT EXISTS locked_date VARCHAR(10) NOT NULL DEFAULT '';
ALTER TABLE admins ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;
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

export async function runAdminDeviceLockMigrations(): Promise<void> {
  const db = getDb();

  if (db.dialect === 'postgres') {
    await db.execRaw(POSTGRES_SQL);
  } else {
    await ensureSqliteColumn('admins', 'is_locked', 'INTEGER NOT NULL DEFAULT 0');
    await ensureSqliteColumn('admins', 'locked_device_id', "TEXT NOT NULL DEFAULT ''");
    await ensureSqliteColumn('admins', 'locked_date', "TEXT NOT NULL DEFAULT ''");
    await ensureSqliteColumn('admins', 'locked_at', 'TEXT');
  }

  await db.execute(
    'INSERT INTO schema_migrations (version) VALUES (?) ON CONFLICT (version) DO NOTHING',
    ['005_admin_device_lock']
  );
}
