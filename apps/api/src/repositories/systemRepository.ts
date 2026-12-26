import { env } from '../config/env.js';
import { getDb } from '../db/connection.js';
import { serverCache } from '../utils/serverCache.js';

export interface AdminRecord {
  id: number;
  username: string;
  password_hash: string;
  created_at: string;
  is_locked?: boolean | number;
  locked_device_id?: string;
  locked_date?: string;
  locked_at?: string | null;
}

export interface AdminLockState {
  isLocked: boolean;
  lockedDeviceId: string;
  lockedDate: string;
  lockedAt: string | null;
  isOwnDevice: boolean;
  autoUnlockTime: string;
  isShift1Window: boolean;
}

function getAppClockParts(date = new Date()): {
  isoDate: string;
  minutesSinceMidnight: number;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: env.tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hourNum = Number(pick('hour')) % 24;
  const minNum = Number(pick('minute'));
  return {
    isoDate: `${pick('year')}-${pick('month')}-${pick('day')}`,
    minutesSinceMidnight: hourNum * 60 + minNum,
  };
}

const SHIFT1_AUTO_LOCK_START_MIN = 7 * 60; // 07:00 WIB (early arrival + Shift 1)
const SHIFT1_AUTO_LOCK_END_MIN = 9 * 60 + 30; // 09:30 WIB (end of Shift 1)
const AUTO_UNLOCK_MIN = 18 * 60; // 18:00 WIB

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
    const cached = serverCache.get<boolean>('has_any_admin');
    if (cached === true) return true;
    const db = getDb();
    const rows = await db.query<{ total: number | string }>('SELECT COUNT(*) AS total FROM admins');
    const exists = Number(rows[0]?.total ?? 0) > 0;
    if (exists) {
      serverCache.set('has_any_admin', true, 120_000);
    }
    return exists;
  },

  async findAdminByUsername(identifier: string): Promise<AdminRecord | null> {
    const db = getDb();
    const clean = identifier.trim();
    const rows = await db.query<AdminRecord>(
      `SELECT id, username, password_hash, created_at, is_locked, locked_device_id, locked_date, locked_at
       FROM admins WHERE LOWER(username) = LOWER(?) LIMIT 1`,
      [clean]
    );
    if (rows[0]) return rows[0];

    // Also allow promoted assistants to log in using their registered Nama
    const promoted = await db.query<AdminRecord>(
      `SELECT a.id, a.username, a.password_hash, a.created_at, a.is_locked, a.locked_device_id, a.locked_date, a.locked_at
       FROM admins a
       INNER JOIN member_accounts ma ON LOWER(ma.username) = LOWER(a.username)
       INNER JOIN members m ON m.id = ma.member_id
       WHERE LOWER(m.name) = LOWER(?)
       LIMIT 1`,
      [clean]
    );
    return promoted[0] ?? null;
  },

  async findAdminById(id: number): Promise<AdminRecord | null> {
    const db = getDb();
    const rows = await db.query<AdminRecord>(
      `SELECT id, username, password_hash, created_at, is_locked, locked_device_id, locked_date, locked_at
       FROM admins WHERE id = ? LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  },

  async getAdminLockState(
    adminId: number,
    currentDeviceId = '',
    prefetchedRow?: Pick<
      AdminRecord,
      'id' | 'is_locked' | 'locked_device_id' | 'locked_date' | 'locked_at'
    >
  ): Promise<AdminLockState> {
    const db = getDb();
    const cleanDeviceId = currentDeviceId.trim().slice(0, 128);
    const nowClock = getAppClockParts();
    const isShift1Window =
      nowClock.minutesSinceMidnight >= SHIFT1_AUTO_LOCK_START_MIN &&
      nowClock.minutesSinceMidnight < SHIFT1_AUTO_LOCK_END_MIN;

    const row =
      prefetchedRow ??
      (
        await db.query<{
          id: number;
          is_locked: boolean | number;
          locked_device_id: string;
          locked_date: string;
          locked_at: string | null;
        }>(
          'SELECT id, is_locked, locked_device_id, locked_date, locked_at FROM admins WHERE id = ? LIMIT 1',
          [adminId]
        )
      )[0];
    if (!row) {
      return {
        isLocked: false,
        lockedDeviceId: '',
        lockedDate: '',
        lockedAt: null,
        isOwnDevice: true,
        autoUnlockTime: '18:00',
        isShift1Window,
      };
    }

    let isLocked = Boolean(row.is_locked);
    let lockedDeviceId = String(row.locked_device_id || '');
    let lockedDate = String(row.locked_date || '');
    let lockedAt = row.locked_at ? String(row.locked_at) : null;

    if (isLocked) {
      let shouldAutoUnlock = false;
      if (lockedDate && lockedDate < nowClock.isoDate) {
        shouldAutoUnlock = true;
      } else if (nowClock.minutesSinceMidnight >= AUTO_UNLOCK_MIN) {
        if (!lockedAt) {
          shouldAutoUnlock = true;
        } else {
          const lockedDateObj = new Date(lockedAt);
          if (Number.isNaN(lockedDateObj.getTime())) {
            shouldAutoUnlock = true;
          } else {
            const lockedClock = getAppClockParts(lockedDateObj);
            if (
              lockedClock.isoDate < nowClock.isoDate ||
              lockedClock.minutesSinceMidnight < AUTO_UNLOCK_MIN
            ) {
              shouldAutoUnlock = true;
            }
          }
        }
      }

      if (shouldAutoUnlock) {
        const unlockVal = db.dialect === 'postgres' ? false : 0;
        await db.execute(
          "UPDATE admins SET is_locked = ?, locked_device_id = '', locked_date = '', locked_at = NULL WHERE id = ?",
          [unlockVal, adminId]
        );
        isLocked = false;
        lockedDeviceId = '';
        lockedDate = '';
        lockedAt = null;
      }
    }

    const isOwnDevice =
      !isLocked || !lockedDeviceId || (Boolean(cleanDeviceId) && lockedDeviceId === cleanDeviceId);

    return {
      isLocked,
      lockedDeviceId,
      lockedDate,
      lockedAt,
      isOwnDevice,
      autoUnlockTime: '18:00',
      isShift1Window,
    };
  },

  async setAdminLock(
    adminId: number,
    locked: boolean,
    deviceId: string
  ): Promise<AdminLockState> {
    const db = getDb();
    const cleanDeviceId = deviceId.trim().slice(0, 128);
    const now = new Date();
    const nowClock = getAppClockParts(now);
    const nowIso = now.toISOString();

    if (locked) {
      const lockVal = db.dialect === 'postgres' ? true : 1;
      await db.execute(
        'UPDATE admins SET is_locked = ?, locked_device_id = ?, locked_date = ?, locked_at = ? WHERE id = ?',
        [lockVal, cleanDeviceId, nowClock.isoDate, nowIso, adminId]
      );
    } else {
      const unlockVal = db.dialect === 'postgres' ? false : 0;
      await db.execute(
        "UPDATE admins SET is_locked = ?, locked_device_id = '', locked_date = '', locked_at = NULL WHERE id = ?",
        [unlockVal, adminId]
      );
    }

    return this.getAdminLockState(adminId, cleanDeviceId);
  },

  async applyShift1AutoLockIfEligible(
    adminId: number,
    deviceId: string
  ): Promise<AdminLockState> {
    const cleanDeviceId = deviceId.trim().slice(0, 128);
    const current = await this.getAdminLockState(adminId, cleanDeviceId);
    if (!current.isLocked && current.isShift1Window && cleanDeviceId) {
      return this.setAdminLock(adminId, true, cleanDeviceId);
    }
    return current;
  },

  async mustChangeInitialAdminCredentials(adminUsername: string): Promise<boolean> {
    const flag = await this.getSetting('admin_force_credential_update');
    if (flag !== 'true') return false;
    const defaultUser = (process.env.SEED_ADMIN_USER || 'admin').trim().toLowerCase();
    return adminUsername.trim().toLowerCase() === defaultUser;
  },

  async shouldShowDefaultAdminHint(): Promise<boolean> {
    const flag = await this.getSetting('admin_force_credential_update');
    return flag === 'true';
  },

  async updateAdminCredentials(
    adminId: number,
    newUsername: string,
    newPasswordHash: string
  ): Promise<{ id: number; username: string }> {
    const db = getDb();
    const cleanUsername = newUsername.trim();
    const existing = await db.query<{ id: number }>(
      'SELECT id FROM admins WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1',
      [cleanUsername, adminId]
    );
    if (existing.length > 0) {
      throw new Error('USERNAME_TAKEN');
    }

    await db.execute('UPDATE admins SET username = ?, password_hash = ? WHERE id = ?', [
      cleanUsername,
      newPasswordHash,
      adminId,
    ]);
    await this.upsertSetting('admin_force_credential_update', 'false');

    return {
      id: adminId,
      username: cleanUsername,
    };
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
    serverCache.set('has_any_admin', true, 120_000);
    await this.upsertSetting('admin_force_credential_update', 'false');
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

  async factoryResetAdminAndData(
    adminId: number,
    defaultPasswordHash: string
  ): Promise<{ backupCollectedAt: string }> {
    const db = getDb();
    const wipeTables = [
      'aslab_daily_archives',
      'aslab_at_late_confirmations',
      'aslab_at_late_events',
      'attendances',
      'announcements',
      'audit_logs',
      'member_requests',
      'member_notifications',
      'push_subscriptions',
      'credentials',
    ];
    for (const table of wipeTables) {
      try {
        await db.execute(`DELETE FROM ${table} WHERE 1 = 1`);
      } catch {
        // ignore if legacy deployment lacks optional table
      }
    }

    // Remove secondary admins if any so only the primary admin account remains as 'admin'
    try {
      await db.execute('DELETE FROM admins WHERE id != ?', [adminId]);
    } catch {
      // ignore if single admin
    }

    const unlockVal = db.dialect === 'postgres' ? false : 0;
    const updated = await db.execute(
      "UPDATE admins SET username = 'admin', password_hash = ?, is_locked = ?, locked_device_id = '', locked_date = '', locked_at = NULL WHERE id = ?",
      [defaultPasswordHash, unlockVal, adminId]
    );
    if (updated.rowCount === 0) {
      await db.execute(
        "INSERT INTO admins (username, password_hash, is_locked, locked_device_id, locked_date) VALUES ('admin', ?, ?, '', '')",
        [defaultPasswordHash, unlockVal]
      );
    }

    // Sync any remaining protected admin member_account back to admin / admin1234
    try {
      await db.execute(
        "UPDATE member_accounts SET username = 'admin', password_hash = ?, bound_device_id = '', bound_device_label = '', bound_at = NULL",
        [defaultPasswordHash]
      );
    } catch {
      // ignore if member_accounts absent or empty
    }

    await this.upsertSetting('admin_force_credential_update', 'false');
    await this.upsertSetting('aslab_import_locked', 'false');
    await this.upsertSetting('aslab_password_reset_requests', '[]');
    await this.upsertSetting('aslab_device_reset_logs', '[]');
    await this.upsertSetting('aslab_late_confirmation_requests', '[]');
    serverCache.clear();

    return { backupCollectedAt: new Date().toISOString() };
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
    const cached = serverCache.get<Record<string, string>>('settings_map');
    if (cached) return { ...cached };
    const db = getDb();
    const rows = await db.query<{ key: string; value: string }>('SELECT key, value FROM settings');
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    serverCache.set('settings_map', map, 30_000);
    return { ...map };
  },

  async getSetting(key: string): Promise<string | null> {
    const map = await this.getSettingsMap();
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  },

  async upsertSetting(key: string, value: string): Promise<void> {
    const db = getDb();
    await db.execute(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      [key, value]
    );
    const cached = serverCache.get<Record<string, string>>('settings_map');
    if (cached) {
      cached[key] = value;
      serverCache.set('settings_map', cached, 30_000);
    } else {
      serverCache.del('settings_map');
    }
  },
};
