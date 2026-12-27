import { getDb } from '../connection.js';

const POSTGRES_SQL = `
ALTER TABLE attendances ADD COLUMN IF NOT EXISTS location_lat DOUBLE PRECISION;
ALTER TABLE attendances ADD COLUMN IF NOT EXISTS location_lng DOUBLE PRECISION;
ALTER TABLE attendances ADD COLUMN IF NOT EXISTS location_accuracy DOUBLE PRECISION;
ALTER TABLE attendances ADD COLUMN IF NOT EXISTS location_captured_at TIMESTAMPTZ;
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

export async function runAttendanceLocationMigrations(): Promise<void> {
  const db = getDb();

  if (db.dialect === 'postgres') {
    await db.execRaw(POSTGRES_SQL);
  } else {
    await ensureSqliteColumn('attendances', 'location_lat', 'REAL');
    await ensureSqliteColumn('attendances', 'location_lng', 'REAL');
    await ensureSqliteColumn('attendances', 'location_accuracy', 'REAL');
    await ensureSqliteColumn('attendances', 'location_captured_at', 'TEXT');
  }

  await db.execute(
    'INSERT INTO schema_migrations (version) VALUES (?) ON CONFLICT (version) DO NOTHING',
    ['008_attendance_location']
  );
}
