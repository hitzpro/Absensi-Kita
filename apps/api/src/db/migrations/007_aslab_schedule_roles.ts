import { getDb } from '../connection.js';

const POSTGRES_SQL = `
ALTER TABLE aslab_schedules ADD COLUMN IF NOT EXISTS default_role VARCHAR(16) NOT NULL DEFAULT 'PENILAI';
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

export async function runAslabScheduleRolesMigrations(): Promise<void> {
  const db = getDb();

  if (db.dialect === 'postgres') {
    await db.execRaw(POSTGRES_SQL);
  } else {
    await ensureSqliteColumn('aslab_schedules', 'default_role', "TEXT NOT NULL DEFAULT 'PENILAI'");
  }

  await db.execute(
    'INSERT INTO schema_migrations (version) VALUES (?) ON CONFLICT (version) DO NOTHING',
    ['007_aslab_schedule_roles']
  );
}
