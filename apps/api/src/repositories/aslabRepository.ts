import { env } from '../config/env.js';
import { getDb } from '../db/connection.js';
import { hashPassword } from '../utils/crypto.js';

export type AslabRole = 'PJ' | 'PJL' | 'PENILAI';

export interface AslabSettings {
  lateLimitMinutes: number;
  defaultRowsCount: number;
  maxAssignPerShift: number;
}

export interface AslabShiftMember {
  memberId: number;
  name: string;
  code: string;
  role: AslabRole;
  rowLabel: string;
  isBackup: boolean;
  note: string;
  checkInTime?: string;
}

export interface AslabShiftRecord {
  shiftNumber: number;
  rowsCount: number;
  members: AslabShiftMember[];
  savedAt: string;
}

export interface AslabAttendanceEntry {
  memberId: number;
  name: string;
  code: string;
  checkInTime: string;
  checkOutTime: string;
  status: string;
}

export interface AslabDailyArchive {
  date: string;
  dayLabel: string;
  lateLimitMinutes: number;
  shifts: Record<string, AslabShiftRecord>;
  standbyMemberIds?: number[];
  attendancesSnapshot: AslabAttendanceEntry[];
  updatedAt: string;
}

export interface AslabArchiveSummary {
  date: string;
  dayLabel: string;
  shiftCount: number;
  assignedCount: number;
  updatedAt: string;
}

const DEFAULT_ASLAB_SETTINGS: AslabSettings = {
  lateLimitMinutes: 10,
  defaultRowsCount: 5,
  maxAssignPerShift: 6,
};

function getTodayIsoInAppTz(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function getServerClockInfo(now = new Date()): {
  isoDate: string;
  timeLabel: string;
  nowMinutes: number;
  currentShiftNumber: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const isoDate = `${get('year')}-${get('month')}-${get('day')}`;
  const hourNum = Number(get('hour')) % 24;
  const minNum = Number(get('minute'));
  const hh = String(hourNum).padStart(2, '0');
  const mm = String(minNum).padStart(2, '0');
  const nowMinutes = hourNum * 60 + minNum;

  // Keep Shift 3 (11:30–13:30) active as the current slot even on Friday so the UI displays "Jam Kos / Istirahat" instead of jumping to Shift 4
  let currentShiftNumber = 1;
  if (nowMinutes < 9 * 60 + 30) {
    currentShiftNumber = 1;
  } else if (nowMinutes < 11 * 60 + 30) {
    currentShiftNumber = 2;
  } else if (nowMinutes < 13 * 60 + 30) {
    currentShiftNumber = 3;
  } else if (nowMinutes < 15 * 60 + 30) {
    currentShiftNumber = 4;
  } else {
    currentShiftNumber = 5;
  }

  return {
    isoDate,
    timeLabel: `${hh}:${mm}`,
    nowMinutes,
    currentShiftNumber,
  };
}

function formatIsoDateIndo(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dateObj = new Date(Date.UTC(y, m - 1, d, 5, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: env.tz,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dateObj);
}

function formatTimeInAppTz(iso: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: env.tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hh}:${mm}`;
}

function sanitizeSettings(raw: Partial<AslabSettings> | null | undefined): AslabSettings {
  const late = Number(raw?.lateLimitMinutes);
  const rows = Number(raw?.defaultRowsCount);
  const maxAssign = Number(raw?.maxAssignPerShift);
  return {
    lateLimitMinutes:
      Number.isFinite(late) && late >= 0 && late <= 120
        ? Math.floor(late)
        : DEFAULT_ASLAB_SETTINGS.lateLimitMinutes,
    defaultRowsCount:
      Number.isFinite(rows) && rows >= 1 && rows <= 6
        ? Math.floor(rows)
        : DEFAULT_ASLAB_SETTINGS.defaultRowsCount,
    maxAssignPerShift:
      Number.isFinite(maxAssign) && maxAssign >= 1 && maxAssign <= 10
        ? Math.floor(maxAssign)
        : DEFAULT_ASLAB_SETTINGS.maxAssignPerShift,
  };
}

async function upsertSetting(key: string, value: string): Promise<void> {
  const db = getDb();
  const existing = await db.query<{ key: string }>('SELECT key FROM settings WHERE key = ?', [key]);
  if (existing.length === 0) {
    await db.execute('INSERT INTO settings (key, value) VALUES (?, ?)', [key, value]);
  } else {
    await db.execute('UPDATE settings SET value = ? WHERE key = ?', [value, key]);
  }
}

async function getAttendancesForDate(isoDate: string): Promise<AslabAttendanceEntry[]> {
  const db = getDb();
  const rows = await db.query<{
    member_id: number;
    member_name: string;
    member_code: string;
    check_in_at: string;
    check_out_at: string | null;
    status: string;
  }>(
    `SELECT a.member_id, m.name AS member_name, m.code AS member_code,
            a.check_in_at, a.check_out_at, a.status
     FROM attendances a
     INNER JOIN members m ON m.id = a.member_id
     WHERE a.date = ?
     ORDER BY a.check_in_at ASC`,
    [isoDate]
  );

  return rows.map((r) => ({
    memberId: Number(r.member_id),
    name: r.member_name,
    code: r.member_code,
    checkInTime: formatTimeInAppTz(r.check_in_at),
    checkOutTime: formatTimeInAppTz(r.check_out_at),
    status: r.status,
  }));
}

async function upsertArchiveRecord(archive: AslabDailyArchive): Promise<void> {
  const db = getDb();
  const payload = JSON.stringify(archive);
  const nowIso = new Date().toISOString();
  const existing = await db.query<{ date: string }>(
    'SELECT date FROM aslab_daily_archives WHERE date = ?',
    [archive.date]
  );
  if (existing.length === 0) {
    await db.execute(
      'INSERT INTO aslab_daily_archives (date, payload, updated_at) VALUES (?, ?, ?)',
      [archive.date, payload, nowIso]
    );
  } else {
    await db.execute(
      'UPDATE aslab_daily_archives SET payload = ?, updated_at = ? WHERE date = ?',
      [payload, nowIso, archive.date]
    );
  }
}

export const aslabRepository = {
  getTodayDate(): string {
    return getTodayIsoInAppTz();
  },

  async getAslabMode(): Promise<boolean> {
    const db = getDb();
    const rows = await db.query<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'aslab_mode' LIMIT 1"
    );
    if (!rows[0]) return true;
    return rows[0].value !== 'false';
  },

  async setAslabMode(enabled: boolean): Promise<boolean> {
    await upsertSetting('aslab_mode', enabled ? 'true' : 'false');
    return enabled;
  },

  async getSettings(): Promise<AslabSettings> {
    const db = getDb();
    const rows = await db.query<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'aslab_settings' LIMIT 1"
    );
    if (!rows[0]) return { ...DEFAULT_ASLAB_SETTINGS };
    try {
      const parsed = JSON.parse(rows[0].value) as Partial<AslabSettings>;
      return sanitizeSettings(parsed);
    } catch {
      return { ...DEFAULT_ASLAB_SETTINGS };
    }
  },

  async saveSettings(input: Partial<AslabSettings>): Promise<AslabSettings> {
    const current = await this.getSettings();
    const merged = sanitizeSettings({ ...current, ...input });
    await upsertSetting('aslab_settings', JSON.stringify(merged));
    return merged;
  },

  async getArchive(date: string): Promise<AslabDailyArchive | null> {
    const db = getDb();
    const rows = await db.query<{ payload: string }>(
      'SELECT payload FROM aslab_daily_archives WHERE date = ? LIMIT 1',
      [date]
    );
    if (!rows[0]) return null;
    try {
      return JSON.parse(rows[0].payload) as AslabDailyArchive;
    } catch {
      return null;
    }
  },

  async listArchives(): Promise<AslabArchiveSummary[]> {
    const db = getDb();
    const rows = await db.query<{ date: string; payload: string; updated_at: string }>(
      'SELECT date, payload, updated_at FROM aslab_daily_archives ORDER BY date DESC LIMIT 90'
    );
    return rows.map((r) => {
      try {
        const parsed = JSON.parse(r.payload) as AslabDailyArchive;
        const shiftList = Object.values(parsed.shifts || {});
        const assignedCount = shiftList.reduce((acc, s) => acc + (s.members?.length || 0), 0);
        return {
          date: r.date,
          dayLabel: parsed.dayLabel || formatIsoDateIndo(r.date),
          shiftCount: shiftList.length,
          assignedCount,
          updatedAt: parsed.updatedAt || r.updated_at,
        };
      } catch {
        return {
          date: r.date,
          dayLabel: formatIsoDateIndo(r.date),
          shiftCount: 0,
          assignedCount: 0,
          updatedAt: r.updated_at,
        };
      }
    });
  },

  async getDayState(requestedDate?: string): Promise<{
    todayDate: string;
    date: string;
    dayLabel: string;
    isToday: boolean;
    serverTimeLabel: string;
    serverNowMinutes: number;
    currentServerShiftNumber: number;
    settings: AslabSettings;
    allMembers: Array<{
      id: number;
      name: string;
      code: string;
      username: string;
      isAdmin: boolean;
      isActive: boolean;
    }>;
    attendances: AslabAttendanceEntry[];
    archive: AslabDailyArchive;
  }> {
    const db = getDb();
    const clock = getServerClockInfo();
    const todayDate = clock.isoDate;
    const date =
      requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : todayDate;
    const isToday = date === todayDate;
    const activeVal = db.dialect === 'postgres' ? true : 1;

    const [settings, memberRows, adminRows, dbAttendances, existingArchive] = await Promise.all([
      this.getSettings(),
      db.query<{
        id: number;
        name: string;
        code: string;
        username: string | null;
        is_active: number | boolean;
      }>(
        `SELECT m.id, m.name, m.code, ma.username, m.is_active
         FROM members m
         LEFT JOIN member_accounts ma ON ma.member_id = m.id
         WHERE m.is_active = ?
         ORDER BY m.id ASC`,
        [activeVal]
      ),
      db.query<{ username: string }>('SELECT username FROM admins'),
      getAttendancesForDate(date),
      this.getArchive(date),
    ]);

    const adminUsernameSet = new Set(
      adminRows.map((a) => String(a.username || '').trim().toLowerCase())
    );

    const dayLabel = existingArchive?.dayLabel || formatIsoDateIndo(date);
    const attendances =
      dbAttendances.length > 0 ? dbAttendances : existingArchive?.attendancesSnapshot || [];

    const archive: AslabDailyArchive = existingArchive
      ? {
          ...existingArchive,
          dayLabel,
          attendancesSnapshot: attendances,
        }
      : {
          date,
          dayLabel,
          lateLimitMinutes: settings.lateLimitMinutes,
          shifts: {},
          attendancesSnapshot: attendances,
          updatedAt: new Date().toISOString(),
        };

    return {
      todayDate,
      date,
      dayLabel,
      isToday,
      serverTimeLabel: clock.timeLabel,
      serverNowMinutes: clock.nowMinutes,
      currentServerShiftNumber: clock.currentShiftNumber,
      settings,
      allMembers: memberRows.map((m) => {
        const uname = m.username || '';
        return {
          id: Number(m.id),
          name: m.name,
          code: m.code,
          username: uname,
          isAdmin: Boolean(uname && adminUsernameSet.has(uname.trim().toLowerCase())),
          isActive: Boolean(m.is_active),
        };
      }),
      attendances,
      archive,
    };
  },

  async createSimpleAssistant(input: {
    name: string;
    password: string;
  }): Promise<{ id: number; name: string; code: string; username: string }> {
    const db = getDb();
    const cleanName = input.name.trim().slice(0, 120);
    const cleanPassword = input.password;

    // Auto-generate sequential numeric code: 1, 2, 3, ...
    const existingCodeRows = await db.query<{ code: string }>('SELECT code FROM members');
    let maxNumeric = 0;
    for (const row of existingCodeRows) {
      const trimmed = String(row.code || '').trim();
      if (/^\d+$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isSafeInteger(num) && num > maxNumeric) maxNumeric = num;
      }
    }
    const nextCode = String(maxNumeric + 1);

    // Derive clean unique username from name
    const baseSlug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 24);
    let candidateUsername = baseSlug.length >= 3 ? baseSlug : `aslab${nextCode}`;
    const existingUser = await db.query<{ id: number }>(
      'SELECT id FROM member_accounts WHERE LOWER(username) = LOWER(?) LIMIT 1',
      [candidateUsername]
    );
    if (existingUser.length > 0) {
      candidateUsername = `${candidateUsername}${nextCode}`;
    }

    const activeVal = db.dialect === 'postgres' ? true : 1;
    const insertSql =
      db.dialect === 'postgres'
        ? 'INSERT INTO members (name, code, rfid_uid, is_active) VALUES (?, ?, ?, ?) RETURNING id'
        : 'INSERT INTO members (name, code, rfid_uid, is_active) VALUES (?, ?, ?, ?)';
    const res = await db.execute(insertSql, [cleanName, nextCode, '', activeVal]);
    const memberId =
      res.lastInsertId ||
      (await db.query<{ id: number }>('SELECT id FROM members WHERE code = ? LIMIT 1', [nextCode]))[0]
        ?.id;

    if (!memberId) {
      throw new Error('ASSISTANT_CREATE_FAILED');
    }

    const passwordHash = await hashPassword(cleanPassword);
    await db.execute(
      `INSERT INTO member_accounts (member_id, username, password_hash, leave_quota, class_or_dept, advisor_or_supervisor)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [Number(memberId), candidateUsername, passwordHash, 12, 'Asisten Lab', 'Koordinator Lab']
    );

    return {
      id: Number(memberId),
      name: cleanName,
      code: nextCode,
      username: candidateUsername,
    };
  },

  async updateAssistantPassword(
    memberId: number,
    newPassword: string
  ): Promise<{ id: number; name: string; code: string }> {
    const db = getDb();
    const members = await db.query<{ id: number; name: string; code: string }>(
      'SELECT id, name, code FROM members WHERE id = ? LIMIT 1',
      [memberId]
    );
    const member = members[0];
    if (!member) {
      throw new Error('ASSISTANT_NOT_FOUND');
    }

    const passwordHash = await hashPassword(newPassword);
    const existingAcc = await db.query<{ id: number; username: string }>(
      'SELECT id, username FROM member_accounts WHERE member_id = ? LIMIT 1',
      [memberId]
    );

    if (existingAcc.length > 0) {
      await db.execute('UPDATE member_accounts SET password_hash = ? WHERE member_id = ?', [
        passwordHash,
        memberId,
      ]);
      // Keep synced if this assistant also holds Admin role
      await db.execute(
        'UPDATE admins SET password_hash = ? WHERE LOWER(username) = LOWER(?)',
        [passwordHash, existingAcc[0].username]
      );
    } else {
      const baseSlug = member.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
        .slice(0, 24);
      let candidateUsername = baseSlug.length >= 3 ? baseSlug : `aslab${member.code}`;
      const existingUser = await db.query<{ id: number }>(
        'SELECT id FROM member_accounts WHERE LOWER(username) = LOWER(?) LIMIT 1',
        [candidateUsername]
      );
      if (existingUser.length > 0) {
        candidateUsername = `${candidateUsername}${member.code}`;
      }
      await db.execute(
        `INSERT INTO member_accounts (member_id, username, password_hash, leave_quota, class_or_dept, advisor_or_supervisor)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [Number(member.id), candidateUsername, passwordHash, 12, 'Asisten Lab', 'Koordinator Lab']
      );
    }

    return {
      id: Number(member.id),
      name: member.name,
      code: member.code,
    };
  },

  async setAssistantAdminRole(
    memberId: number,
    makeAdmin: boolean,
    actingAdminUsername: string
  ): Promise<{ id: number; name: string; code: string; username: string; isAdmin: boolean }> {
    const db = getDb();
    const rows = await db.query<{
      id: number;
      name: string;
      code: string;
      username: string | null;
      password_hash: string | null;
    }>(
      `SELECT m.id, m.name, m.code, ma.username, ma.password_hash
       FROM members m
       LEFT JOIN member_accounts ma ON ma.member_id = m.id
       WHERE m.id = ?
       LIMIT 1`,
      [memberId]
    );
    const target = rows[0];
    if (!target) {
      throw new Error('ASSISTANT_NOT_FOUND');
    }
    if (!target.username || !target.password_hash) {
      throw new Error('ASSISTANT_NO_ACCOUNT');
    }

    if (makeAdmin) {
      const existingAdmin = await db.query<{ id: number }>(
        'SELECT id FROM admins WHERE LOWER(username) = LOWER(?) LIMIT 1',
        [target.username]
      );
      if (existingAdmin.length > 0) {
        await db.execute('UPDATE admins SET password_hash = ? WHERE id = ?', [
          target.password_hash,
          existingAdmin[0].id,
        ]);
      } else {
        await db.execute('INSERT INTO admins (username, password_hash) VALUES (?, ?)', [
          target.username,
          target.password_hash,
        ]);
      }
    } else {
      if (target.username.trim().toLowerCase() === actingAdminUsername.trim().toLowerCase()) {
        throw new Error('CANNOT_REVOKE_SELF');
      }
      await db.execute('DELETE FROM admins WHERE LOWER(username) = LOWER(?)', [target.username]);
    }

    return {
      id: Number(target.id),
      name: target.name,
      code: target.code,
      username: target.username,
      isAdmin: makeAdmin,
    };
  },

  async saveShift(input: {
    date: string;
    shiftNumber: number;
    rowsCount: number;
    members: AslabShiftMember[];
    standbyMemberIds?: number[];
  }): Promise<AslabDailyArchive> {
    const settings = await this.getSettings();
    const existing = await this.getArchive(input.date);
    const attendances = await getAttendancesForDate(input.date);

    const shifts: Record<string, AslabShiftRecord> = { ...(existing?.shifts || {}) };
    const shiftKey = String(input.shiftNumber);

    // Validate max 1 PJ and max 1 PJL in this shift
    const pjList = input.members.filter((m) => m.role === 'PJ');
    if (pjList.length > 1) {
      throw new Error('MAX_ONE_PJ');
    }
    const pjlList = input.members.filter((m) => m.role === 'PJL');
    if (pjlList.length > 1) {
      throw new Error('MAX_ONE_PJL');
    }

    // Validate PJL cannot repeat in another shift on the same day
    if (pjlList.length === 1) {
      const candidatePjlId = pjlList[0].memberId;
      for (const [otherKey, otherShift] of Object.entries(shifts)) {
        if (otherKey === shiftKey) continue;
        if (otherShift.members.some((m) => m.role === 'PJL' && m.memberId === candidatePjlId)) {
          throw new Error('DUPLICATE_DAILY_PJL');
        }
      }
    }

    const nowIso = new Date().toISOString();
    const sanitizedMembers = input.members.map((m) => ({
      memberId: Number(m.memberId),
      name: String(m.name || '').trim().slice(0, 120),
      code: String(m.code || '').trim().slice(0, 40),
      role: (m.role === 'PJ' || m.role === 'PJL' ? m.role : 'PENILAI') as AslabRole,
      rowLabel: m.role === 'PENILAI' ? String(m.rowLabel || '').trim().slice(0, 32) : '',
      isBackup: Boolean(m.isBackup),
      note: String(m.note || '').trim().slice(0, 180),
      checkInTime: m.checkInTime || undefined,
    }));

    shifts[shiftKey] = {
      shiftNumber: input.shiftNumber,
      rowsCount: Math.min(6, Math.max(1, Math.floor(input.rowsCount || settings.defaultRowsCount))),
      members: sanitizedMembers,
      savedAt: nowIso,
    };

    const assignedIdSet = new Set(sanitizedMembers.map((m) => m.memberId));
    const mergedStandby = Array.isArray(input.standbyMemberIds)
      ? Array.from(
          new Set(
            input.standbyMemberIds
              .map(Number)
              .filter((id) => Number.isSafeInteger(id) && id > 0 && !assignedIdSet.has(id))
          )
        )
      : (existing?.standbyMemberIds || []).filter((id) => !assignedIdSet.has(id));

    const archive: AslabDailyArchive = {
      date: input.date,
      dayLabel: existing?.dayLabel || formatIsoDateIndo(input.date),
      lateLimitMinutes: settings.lateLimitMinutes,
      shifts,
      standbyMemberIds: mergedStandby,
      attendancesSnapshot: attendances.length > 0 ? attendances : existing?.attendancesSnapshot || [],
      updatedAt: nowIso,
    };

    await upsertArchiveRecord(archive);
    return archive;
  },

  async deleteShift(date: string, shiftNumber: number): Promise<AslabDailyArchive | null> {
    const existing = await this.getArchive(date);
    if (!existing) return null;
    const nextShifts = { ...existing.shifts };
    delete nextShifts[String(shiftNumber)];
    const updated: AslabDailyArchive = {
      ...existing,
      shifts: nextShifts,
      updatedAt: new Date().toISOString(),
    };
    await upsertArchiveRecord(updated);
    return updated;
  },

  async importArchive(raw: Partial<AslabDailyArchive>): Promise<AslabDailyArchive> {
    const date = typeof raw?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : '';
    if (!date) {
      throw new Error('INVALID_ARCHIVE_DATE');
    }
    const shiftsObj: Record<string, AslabShiftRecord> = {};
    if (raw.shifts && typeof raw.shifts === 'object') {
      for (const [k, s] of Object.entries(raw.shifts)) {
        const shiftNum = Number(s?.shiftNumber ?? k);
        if (![1, 2, 3, 4, 5].includes(shiftNum)) continue;
        const members = Array.isArray(s?.members)
          ? s.members.map((m) => ({
              memberId: Number(m.memberId) || 0,
              name: String(m.name || '').trim().slice(0, 120),
              code: String(m.code || '').trim().slice(0, 40),
              role: (m.role === 'PJ' || m.role === 'PJL' ? m.role : 'PENILAI') as AslabRole,
              rowLabel: m.role === 'PENILAI' ? String(m.rowLabel || '').trim().slice(0, 24) : '',
              isBackup: Boolean(m.isBackup),
              note: String(m.note || '').trim().slice(0, 180),
              checkInTime: m.checkInTime ? String(m.checkInTime) : undefined,
            }))
          : [];
        shiftsObj[String(shiftNum)] = {
          shiftNumber: shiftNum,
          rowsCount: Math.min(6, Math.max(1, Number(s?.rowsCount) || 5)),
          members,
          savedAt: typeof s?.savedAt === 'string' ? s.savedAt : new Date().toISOString(),
        };
      }
    }

    const archive: AslabDailyArchive = {
      date,
      dayLabel: typeof raw.dayLabel === 'string' && raw.dayLabel.trim() ? raw.dayLabel.trim() : formatIsoDateIndo(date),
      lateLimitMinutes: Number.isFinite(Number(raw.lateLimitMinutes)) ? Number(raw.lateLimitMinutes) : 10,
      shifts: shiftsObj,
      standbyMemberIds: Array.isArray(raw.standbyMemberIds)
        ? raw.standbyMemberIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0)
        : [],
      attendancesSnapshot: Array.isArray(raw.attendancesSnapshot) ? raw.attendancesSnapshot : [],
      updatedAt: new Date().toISOString(),
    };

    await upsertArchiveRecord(archive);
    return archive;
  },
};
