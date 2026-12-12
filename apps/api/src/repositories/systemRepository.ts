import { getDb } from '../db/connection.js';

export interface AdminRecord {
  id: number;
  username: string;
  password_hash: string;
  created_at: string;
}

export interface AuditLogRecord {
  id: number;
  admin_id: number | null;
  action: string;
  target: string;
  created_at: string;
}

export interface SystemHealthSnapshot {
  dialect: 'postgres' | 'sqlite';
  dbLatencyMs: number;
  migrations: string[];
  tableCounts: Record<string, number>;
}

const ALLOWED_TABLES = [
  'members',
  'credentials',
  'attendances',
  'admins',
  'settings',
  'kiosk_devices',
  'audit_logs',
] as const;

export const systemRepository = {
  async getHealthSnapshot(): Promise<SystemHealthSnapshot> {
    const db = getDb();
    const dbLatencyMs = Number((await db.ping()).toFixed(2));
    const migrationRows = await db.query<{ version: string }>(
      'SELECT version FROM schema_migrations ORDER BY version ASC'
    );

    const tableCounts: Record<string, number> = {};
    await Promise.all(
      ALLOWED_TABLES.map(async (table) => {
        const rows = await db.query<{ total: number | string }>(`SELECT COUNT(*) AS total FROM ${table}`);
        tableCounts[table] = Number(rows[0]?.total ?? 0);
      })
    );

    return {
      dialect: db.dialect,
      dbLatencyMs,
      migrations: migrationRows.map((r) => r.version),
      tableCounts,
    };
  },

  async hasAnyAdmin(): Promise<boolean> {
    const db = getDb();
    const rows = await db.query<{ total: number | string }>('SELECT COUNT(*) AS total FROM admins');
    return Number(rows[0]?.total ?? 0) > 0;
  },

  async findAdminByUsername(username: string): Promise<AdminRecord | null> {
    const db = getDb();
    const rows = await db.query<AdminRecord>(
      'SELECT id, username, password_hash, created_at FROM admins WHERE username = ? LIMIT 1',
      [username]
    );
    return rows[0] ?? null;
  },

  async createInitialAdmin(username: string, passwordHash: string): Promise<{ id: number; username: string }> {
    const db = getDb();
    // Atomic guard check inside repository
    const exists = await this.hasAnyAdmin();
    if (exists) {
      throw new Error('ADMIN_ALREADY_EXISTS');
    }

    const sql =
      db.dialect === 'postgres'
        ? 'INSERT INTO admins (username, password_hash) VALUES (?, ?) RETURNING id'
        : 'INSERT INTO admins (username, password_hash) VALUES (?, ?)';

    const result = await db.execute(sql, [username, passwordHash]);
    const created = await this.findAdminByUsername(username);
    return {
      id: result.lastInsertId ?? created?.id ?? 1,
      username,
    };
  },

  async logAudit(adminId: number | null, action: string, target: string): Promise<void> {
    const db = getDb();
    await db.execute('INSERT INTO audit_logs (admin_id, action, target) VALUES (?, ?, ?)', [
      adminId,
      action,
      target,
    ]);
  },

  async getRecentAuditLogs(limit = 15): Promise<AuditLogRecord[]> {
    const db = getDb();
    const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 50);
    return db.query<AuditLogRecord>(
      'SELECT id, admin_id, action, target, created_at FROM audit_logs ORDER BY id DESC LIMIT ?',
      [safeLimit]
    );
  },

  async getSettingsMap(): Promise<Record<string, string>> {
    const db = getDb();
    const rows = await db.query<{ key: string; value: string }>('SELECT key, value FROM settings');
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  },

  async getSetting(key: string): Promise<string | null> {
    const db = getDb();
    const rows = await db.query<{ value: string }>('SELECT value FROM settings WHERE key = ? LIMIT 1', [
      key,
    ]);
    return rows[0]?.value ?? null;
  },

  async upsertSetting(key: string, value: string): Promise<void> {
    const db = getDb();
    const existing = await this.getSetting(key);
    if (existing === null) {
      await db.execute('INSERT INTO settings (key, value) VALUES (?, ?)', [key, value]);
    } else {
      await db.execute('UPDATE settings SET value = ? WHERE key = ?', [value, key]);
    }
  },
};
