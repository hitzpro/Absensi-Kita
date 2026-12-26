import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { getDb } from '../db/connection.js';
import { hashPassword, verifyPassword } from '../utils/crypto.js';
import { extractAtHolderNameFromNote } from './attendanceRepository.js';
import { systemRepository } from './systemRepository.js';

export type AslabRole = 'PJ' | 'PJL' | 'PENILAI';

export interface AslabSettings {
  lateLimitMinutes: number;
  defaultRowsCount: number;
  maxAssignPerShift: number;
  atLateGraceMinutes: number;
  completedShifts: Record<string, boolean>;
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

export type ResetRequestType = 'password' | 'device';

export interface PasswordResetRequestItem {
  id: string;
  type: ResetRequestType;
  name: string;
  phone: string;
  previousDeviceLabel: string | null;
  status: 'pending' | 'resolved';
  matchedMemberId: number | null;
  matchedMemberName: string | null;
  matchedUsername: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface DeviceResetLogEntry {
  id: string;
  memberId: number;
  memberName: string;
  username: string;
  previousDeviceLabel: string;
  resetType: 'auto' | 'admin';
  createdAt: string;
  dateLabel: string;
  timeLabel: string;
}

interface DeviceResetState {
  autoCounts: Record<string, number>;
  logs: DeviceResetLogEntry[];
}

export interface DeviceResetCheckResult {
  memberId: number;
  memberName: string;
  username: string;
  code: string;
  isLocked: boolean;
  boundDeviceLabel: string;
  boundAt: string | null;
  boundAtLabel: string | null;
  autoResetUsed: number;
  autoResetRemaining: number;
  autoResetQuota: number;
}

export type LateConfirmationStatus = 'pending' | 'approved' | 'rejected';

export interface LateConfirmationRequestItem {
  id: string;
  attendanceId: number;
  memberId: number;
  memberName: string;
  memberCode: string;
  username: string;
  date: string;
  shiftNumber: number;
  shiftLabel: string;
  deadlineLabel: string;
  loginTimeLabel: string;
  submitTimeLabel: string;
  delayMinutes: number;
  reason: string;
  status: LateConfirmationStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export const DEVICE_RESET_AUTO_QUOTA = 3;
const PASSWORD_RESET_SETTINGS_KEY = 'aslab_password_reset_requests';
const DEVICE_RESET_STATE_KEY = 'aslab_device_reset_state';
const LATE_CONFIRMATION_SETTINGS_KEY = 'aslab_late_confirmation_requests';
const MAX_STORED_RESET_REQUESTS = 50;
const MAX_STORED_DEVICE_RESET_LOGS = 100;
const MAX_STORED_LATE_CONFIRMATIONS = 80;

function formatDateTimeLabelsInTz(now = new Date()): { dateLabel: string; timeLabel: string } {
  const dateLabel = now.toLocaleDateString('id-ID', {
    timeZone: env.tz,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeLabel = now.toLocaleTimeString('id-ID', {
    timeZone: env.tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return { dateLabel, timeLabel };
}

function formatIsoDateTimeLabel(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const { dateLabel, timeLabel } = formatDateTimeLabelsInTz(d);
  return `${dateLabel} · ${timeLabel}`;
}

async function readPasswordResetRequests(): Promise<PasswordResetRequestItem[]> {
  const raw = await systemRepository.getSetting(PASSWORD_RESET_SETTINGS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: typeof item.id === 'string' && item.id ? item.id : randomUUID(),
        type: (item.type === 'device' ? 'device' : 'password') as ResetRequestType,
        name: typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '',
        phone: typeof item.phone === 'string' ? item.phone.trim().slice(0, 32) : '',
        previousDeviceLabel:
          typeof item.previousDeviceLabel === 'string' && item.previousDeviceLabel.trim()
            ? item.previousDeviceLabel.trim().slice(0, 140)
            : null,
        status: (item.status === 'resolved' ? 'resolved' : 'pending') as 'pending' | 'resolved',
        matchedMemberId:
          typeof item.matchedMemberId === 'number' && Number.isSafeInteger(item.matchedMemberId)
            ? item.matchedMemberId
            : null,
        matchedMemberName: typeof item.matchedMemberName === 'string' ? item.matchedMemberName : null,
        matchedUsername: typeof item.matchedUsername === 'string' ? item.matchedUsername : null,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
        resolvedAt: typeof item.resolvedAt === 'string' ? item.resolvedAt : null,
      }))
      .filter((item) => Boolean(item.name && item.phone));
  } catch {
    return [];
  }
}

async function writePasswordResetRequests(items: PasswordResetRequestItem[]): Promise<void> {
  const trimmed = items.slice(0, MAX_STORED_RESET_REQUESTS);
  await systemRepository.upsertSetting(PASSWORD_RESET_SETTINGS_KEY, JSON.stringify(trimmed));
}

async function readDeviceResetState(): Promise<DeviceResetState> {
  const raw = await systemRepository.getSetting(DEVICE_RESET_STATE_KEY);
  if (!raw) return { autoCounts: {}, logs: [] };
  try {
    const parsed = JSON.parse(raw) as { autoCounts?: Record<string, unknown>; logs?: unknown };
    const autoCounts: Record<string, number> = {};
    if (parsed.autoCounts && typeof parsed.autoCounts === 'object') {
      for (const [k, v] of Object.entries(parsed.autoCounts)) {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) {
          autoCounts[k] = Math.floor(n);
        }
      }
    }
    const logs: DeviceResetLogEntry[] = Array.isArray(parsed.logs)
      ? parsed.logs
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => {
            const createdAt =
              typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString();
            const fallbackLabels = formatDateTimeLabelsInTz(new Date(createdAt));
            return {
              id: typeof item.id === 'string' && item.id ? item.id : randomUUID(),
              memberId: Number(item.memberId) || 0,
              memberName: typeof item.memberName === 'string' ? item.memberName.slice(0, 100) : '',
              username: typeof item.username === 'string' ? item.username.slice(0, 80) : '',
              previousDeviceLabel:
                typeof item.previousDeviceLabel === 'string' && item.previousDeviceLabel.trim()
                  ? item.previousDeviceLabel.trim().slice(0, 140)
                  : 'Tidak ada perangkat terkunci',
              resetType: (item.resetType === 'admin' ? 'admin' : 'auto') as 'auto' | 'admin',
              createdAt,
              dateLabel:
                typeof item.dateLabel === 'string' && item.dateLabel
                  ? item.dateLabel
                  : fallbackLabels.dateLabel,
              timeLabel:
                typeof item.timeLabel === 'string' && item.timeLabel
                  ? item.timeLabel
                  : fallbackLabels.timeLabel,
            };
          })
          .filter((item) => Boolean(item.memberName))
      : [];
    return { autoCounts, logs };
  } catch {
    return { autoCounts: {}, logs: [] };
  }
}

async function writeDeviceResetState(state: DeviceResetState): Promise<void> {
  const safeState: DeviceResetState = {
    autoCounts: state.autoCounts,
    logs: state.logs.slice(0, MAX_STORED_DEVICE_RESET_LOGS),
  };
  await systemRepository.upsertSetting(DEVICE_RESET_STATE_KEY, JSON.stringify(safeState));
}

async function readLateConfirmations(): Promise<LateConfirmationRequestItem[]> {
  const raw = await systemRepository.getSetting(LATE_CONFIRMATION_SETTINGS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => {
        const status: LateConfirmationStatus =
          item.status === 'approved'
            ? 'approved'
            : item.status === 'rejected'
              ? 'rejected'
              : 'pending';
        return {
          id: typeof item.id === 'string' && item.id ? item.id : randomUUID(),
          attendanceId: Number(item.attendanceId) || 0,
          memberId: Number(item.memberId) || 0,
          memberName: typeof item.memberName === 'string' ? item.memberName.slice(0, 100) : '',
          memberCode: typeof item.memberCode === 'string' ? item.memberCode.slice(0, 40) : '',
          username: typeof item.username === 'string' ? item.username.slice(0, 80) : '',
          date: typeof item.date === 'string' ? item.date.slice(0, 16) : '',
          shiftNumber: Number(item.shiftNumber) || 1,
          shiftLabel: typeof item.shiftLabel === 'string' ? item.shiftLabel.slice(0, 60) : '',
          deadlineLabel: typeof item.deadlineLabel === 'string' ? item.deadlineLabel.slice(0, 16) : '',
          loginTimeLabel: typeof item.loginTimeLabel === 'string' ? item.loginTimeLabel.slice(0, 16) : '',
          submitTimeLabel: typeof item.submitTimeLabel === 'string' ? item.submitTimeLabel.slice(0, 16) : '',
          delayMinutes: Math.max(0, Math.floor(Number(item.delayMinutes) || 0)),
          reason: typeof item.reason === 'string' ? item.reason.slice(0, 240) : '',
          status,
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
          resolvedAt: typeof item.resolvedAt === 'string' ? item.resolvedAt : null,
        };
      })
      .filter((item) => item.attendanceId > 0 && Boolean(item.memberName));
  } catch {
    return [];
  }
}

async function writeLateConfirmations(items: LateConfirmationRequestItem[]): Promise<void> {
  const trimmed = items.slice(0, MAX_STORED_LATE_CONFIRMATIONS);
  await systemRepository.upsertSetting(LATE_CONFIRMATION_SETTINGS_KEY, JSON.stringify(trimmed));
}

async function verifyMemberForDeviceReset(
  identifier: string,
  password: string
): Promise<{
  memberId: number;
  memberName: string;
  username: string;
  code: string;
  boundDeviceId: string;
  boundDeviceLabel: string;
  boundAt: string | null;
} | null> {
  const cleanId = identifier.trim().slice(0, 100);
  if (!cleanId || !password) return null;

  const db = getDb();
  const activeVal = db.dialect === 'postgres' ? true : 1;
  const rows = await db.query<{
    member_id: number;
    username: string;
    password_hash: string;
    name: string;
    code: string;
    bound_device_id: string | null;
    bound_device_label: string | null;
    bound_at: string | null;
  }>(
    `SELECT ma.member_id, ma.username, ma.password_hash, m.name, m.code,
            ma.bound_device_id, ma.bound_device_label, ma.bound_at
     FROM member_accounts ma
     INNER JOIN members m ON m.id = ma.member_id
     WHERE m.is_active = ?
       AND (LOWER(m.name) = LOWER(?) OR LOWER(ma.username) = LOWER(?) OR LOWER(m.code) = LOWER(?))`,
    [activeVal, cleanId, cleanId, cleanId]
  );

  for (const row of rows) {
    const ok = await verifyPassword(password, row.password_hash);
    if (ok) {
      return {
        memberId: Number(row.member_id),
        memberName: row.name,
        username: row.username,
        code: row.code,
        boundDeviceId: row.bound_device_id || '',
        boundDeviceLabel: row.bound_device_label || '',
        boundAt: row.bound_at || null,
      };
    }
  }
  return null;
}

const DEFAULT_ASLAB_SETTINGS: AslabSettings = {
  lateLimitMinutes: 10,
  defaultRowsCount: 5,
  maxAssignPerShift: 6,
  atLateGraceMinutes: 10,
  completedShifts: {},
};

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const COMPLETED_SHIFT_KEY_RE = /^(mon|tue|wed|thu|fri|sat):[1-5]$/;

function getWeekdayKeyFromIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return 'mon';
  const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  return WEEKDAY_KEYS[dow] || 'mon';
}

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
  currentShiftNumber: number | null;
  isOutsideShiftHours: boolean;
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
  const weekdayKey = getWeekdayKeyFromIso(isoDate);

  // Active shift hours: 07:30 (450) to 17:30 (1050), Monday–Saturday.
  // Outside these hours (or on Sunday), no shift is active (currentShiftNumber = null).
  let currentShiftNumber: number | null = null;
  if (weekdayKey !== 'sun' && nowMinutes >= 7 * 60 + 30 && nowMinutes < 17 * 60 + 30) {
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
  }

  return {
    isoDate,
    timeLabel: `${hh}:${mm}`,
    nowMinutes,
    currentShiftNumber,
    isOutsideShiftHours: currentShiftNumber === null,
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
  const grace = Number(raw?.atLateGraceMinutes);
  const completedShifts: Record<string, boolean> = {};
  if (raw?.completedShifts && typeof raw.completedShifts === 'object' && !Array.isArray(raw.completedShifts)) {
    for (const [k, v] of Object.entries(raw.completedShifts)) {
      if (COMPLETED_SHIFT_KEY_RE.test(k) && Boolean(v)) {
        completedShifts[k] = true;
      }
    }
  }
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
    atLateGraceMinutes:
      Number.isFinite(grace) && grace >= 1 && grace <= 60
        ? Math.floor(grace)
        : DEFAULT_ASLAB_SETTINGS.atLateGraceMinutes,
    completedShifts,
  };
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
    note: string | null;
  }>(
    `SELECT a.member_id, m.name AS member_name, m.code AS member_code,
            a.check_in_at, a.check_out_at, a.status, a.note
     FROM attendances a
     INNER JOIN members m ON m.id = a.member_id
     WHERE a.date = ?
     ORDER BY a.check_in_at ASC`,
    [isoDate]
  );

  return rows.map((r) => ({
    memberId: Number(r.member_id),
    name: extractAtHolderNameFromNote(r.note) || r.member_name,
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
    const val = await systemRepository.getSetting('aslab_mode');
    if (val === null) return true;
    return val !== 'false';
  },

  async setAslabMode(enabled: boolean): Promise<boolean> {
    await systemRepository.upsertSetting('aslab_mode', enabled ? 'true' : 'false');
    return enabled;
  },

  async getSettings(): Promise<AslabSettings> {
    const raw = await systemRepository.getSetting('aslab_settings');
    if (!raw) return { ...DEFAULT_ASLAB_SETTINGS };
    try {
      const parsed = JSON.parse(raw) as Partial<AslabSettings>;
      return sanitizeSettings(parsed);
    } catch {
      return { ...DEFAULT_ASLAB_SETTINGS };
    }
  },

  async saveSettings(input: Partial<AslabSettings>): Promise<AslabSettings> {
    const current = await this.getSettings();
    const merged = sanitizeSettings({ ...current, ...input });
    await systemRepository.upsertSetting('aslab_settings', JSON.stringify(merged));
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
    currentServerShiftNumber: number | null;
    isOutsideShiftHours: boolean;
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
      isOutsideShiftHours: clock.isOutsideShiftHours,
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
    const weekdayKey = getWeekdayKeyFromIso(input.date);
    if (
      (weekdayKey === 'fri' && input.shiftNumber === 3) ||
      Boolean(settings.completedShifts?.[`${weekdayKey}:${input.shiftNumber}`])
    ) {
      throw new Error('SHIFT_IS_JAM_KOS');
    }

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

  async listPasswordResetRequests(): Promise<{
    items: PasswordResetRequestItem[];
    pendingCount: number;
    pendingResetCount: number;
    pendingLateCount: number;
    deviceResetLogs: DeviceResetLogEntry[];
    lateConfirmations: LateConfirmationRequestItem[];
    assistants: Array<{ id: number; name: string; code: string; username: string }>;
  }> {
    const db = getDb();
    const activeVal = db.dialect === 'postgres' ? true : 1;
    const [items, deviceState, lateItems, memberRows] = await Promise.all([
      readPasswordResetRequests(),
      readDeviceResetState(),
      readLateConfirmations(),
      db.query<{ id: number; name: string; code: string; username: string | null }>(
        `SELECT m.id, m.name, m.code, ma.username
         FROM members m
         LEFT JOIN member_accounts ma ON ma.member_id = m.id
         WHERE m.is_active = ?
         ORDER BY m.name ASC`,
        [activeVal]
      ),
    ]);

    const sorted = [...items].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

    const sortedLate = [...lateItems].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    });

    const pendingResetCount = sorted.filter((i) => i.status === 'pending').length;
    const pendingLateCount = sortedLate.filter((i) => i.status === 'pending').length;

    return {
      items: sorted,
      pendingCount: pendingResetCount + pendingLateCount,
      pendingResetCount,
      pendingLateCount,
      deviceResetLogs: deviceState.logs,
      lateConfirmations: sortedLate,
      assistants: memberRows.map((m) => ({
        id: Number(m.id),
        name: m.name,
        code: m.code,
        username: m.username || '',
      })),
    };
  },

  async updateAssistantName(
    memberId: number,
    newName: string
  ): Promise<{ id: number; name: string; code: string }> {
    const db = getDb();
    const cleanName = newName.trim().replace(/\s+/g, ' ').slice(0, 100);
    if (cleanName.length < 2) {
      throw new Error('INVALID_NAME');
    }
    const existing = await db.query<{ id: number; code: string }>(
      'SELECT id, code FROM members WHERE id = ? LIMIT 1',
      [memberId]
    );
    if (existing.length === 0) {
      throw new Error('ASSISTANT_NOT_FOUND');
    }
    await db.execute('UPDATE members SET name = ? WHERE id = ?', [cleanName, memberId]);
    try {
      await db.execute('UPDATE aslab_schedules SET assistant_name = ? WHERE member_id = ?', [
        cleanName,
        memberId,
      ]);
    } catch {
      // ignore if table not present
    }
    return { id: Number(existing[0].id), name: cleanName, code: existing[0].code };
  },

  async createPasswordResetRequest(input: {
    name: string;
    phone: string;
    type?: ResetRequestType;
    previousDeviceLabel?: string | null;
  }): Promise<{ id: string; createdAt: string; matchedMemberName: string | null }> {
    const db = getDb();
    const cleanName = input.name.trim().replace(/\s+/g, ' ').slice(0, 100);
    const cleanPhone = input.phone.trim().replace(/[^0-9+\-\s()]/g, '').slice(0, 24);
    const reqType: ResetRequestType = input.type === 'device' ? 'device' : 'password';
    const activeVal = db.dialect === 'postgres' ? true : 1;

    const memberRows = await db.query<{
      id: number;
      name: string;
      username: string | null;
      bound_device_label: string | null;
    }>(
      `SELECT m.id, m.name, ma.username, ma.bound_device_label
       FROM members m
       LEFT JOIN member_accounts ma ON ma.member_id = m.id
       WHERE m.is_active = ?`,
      [activeVal]
    );

    const needle = cleanName.toLowerCase();
    let matched =
      memberRows.find(
        (m) =>
          m.name.trim().toLowerCase() === needle ||
          (m.username && m.username.trim().toLowerCase() === needle)
      ) || null;

    if (!matched && needle.length >= 3) {
      const partialMatches = memberRows.filter(
        (m) =>
          m.name.trim().toLowerCase().includes(needle) ||
          (m.username && m.username.trim().toLowerCase().includes(needle))
      );
      if (partialMatches.length === 1) {
        matched = partialMatches[0];
      }
    }

    const nowIso = new Date().toISOString();
    const deviceLabel =
      reqType === 'device'
        ? (input.previousDeviceLabel || matched?.bound_device_label || '').trim().slice(0, 140) ||
          null
        : null;

    const newItem: PasswordResetRequestItem = {
      id: randomUUID(),
      type: reqType,
      name: cleanName,
      phone: cleanPhone,
      previousDeviceLabel: deviceLabel,
      status: 'pending',
      matchedMemberId: matched ? Number(matched.id) : null,
      matchedMemberName: matched ? matched.name : null,
      matchedUsername: matched?.username || null,
      createdAt: nowIso,
      resolvedAt: null,
    };

    const existing = await readPasswordResetRequests();
    await writePasswordResetRequests([newItem, ...existing]);

    return { id: newItem.id, createdAt: nowIso, matchedMemberName: matched ? matched.name : null };
  },

  async checkMemberDeviceReset(input: {
    name: string;
    password: string;
  }): Promise<DeviceResetCheckResult> {
    const verified = await verifyMemberForDeviceReset(input.name, input.password);
    if (!verified) {
      throw new Error('INVALID_CREDENTIALS');
    }

    const state = await readDeviceResetState();
    const used = state.autoCounts[String(verified.memberId)] ?? 0;
    const remaining = Math.max(0, DEVICE_RESET_AUTO_QUOTA - used);

    return {
      memberId: verified.memberId,
      memberName: verified.memberName,
      username: verified.username,
      code: verified.code,
      isLocked: Boolean(verified.boundDeviceId),
      boundDeviceLabel: verified.boundDeviceLabel || (verified.boundDeviceId ? 'Perangkat Terdaftar' : ''),
      boundAt: verified.boundAt,
      boundAtLabel: formatIsoDateTimeLabel(verified.boundAt),
      autoResetUsed: used,
      autoResetRemaining: remaining,
      autoResetQuota: DEVICE_RESET_AUTO_QUOTA,
    };
  },

  async autoResetMemberDevice(input: {
    name: string;
    password: string;
  }): Promise<{
    memberName: string;
    username: string;
    previousDeviceLabel: string;
    autoResetUsed: number;
    autoResetRemaining: number;
    autoResetQuota: number;
    log: DeviceResetLogEntry;
  }> {
    const verified = await verifyMemberForDeviceReset(input.name, input.password);
    if (!verified) {
      throw new Error('INVALID_CREDENTIALS');
    }

    const state = await readDeviceResetState();
    const key = String(verified.memberId);
    const used = state.autoCounts[key] ?? 0;
    if (used >= DEVICE_RESET_AUTO_QUOTA) {
      throw new Error('QUOTA_EXCEEDED');
    }

    const db = getDb();
    await db.execute(
      `UPDATE member_accounts
       SET bound_device_id = '', bound_device_label = '', bound_at = NULL
       WHERE member_id = ?`,
      [verified.memberId]
    );

    const now = new Date();
    const { dateLabel, timeLabel } = formatDateTimeLabelsInTz(now);
    const previousDeviceLabel = verified.boundDeviceLabel
      ? verified.boundDeviceLabel
      : verified.boundDeviceId
        ? 'Perangkat Terdaftar'
        : 'Tidak ada perangkat terkunci';

    const log: DeviceResetLogEntry = {
      id: randomUUID(),
      memberId: verified.memberId,
      memberName: verified.memberName,
      username: verified.username,
      previousDeviceLabel,
      resetType: 'auto',
      createdAt: now.toISOString(),
      dateLabel,
      timeLabel,
    };

    const nextUsed = used + 1;
    state.autoCounts[key] = nextUsed;
    state.logs = [log, ...state.logs];
    await writeDeviceResetState(state);

    await systemRepository
      .logAudit(
        null,
        'ASLAB_DEVICE_AUTO_RESET',
        `${verified.code}:${verified.memberName} (${previousDeviceLabel}) [${nextUsed}/${DEVICE_RESET_AUTO_QUOTA}]`
      )
      .catch(() => {});

    return {
      memberName: verified.memberName,
      username: verified.username,
      previousDeviceLabel,
      autoResetUsed: nextUsed,
      autoResetRemaining: Math.max(0, DEVICE_RESET_AUTO_QUOTA - nextUsed),
      autoResetQuota: DEVICE_RESET_AUTO_QUOTA,
      log,
    };
  },

  async resolveDeviceResetRequest(input: {
    requestId: string;
    memberId: number;
  }): Promise<{
    request: PasswordResetRequestItem;
    member: { id: number; name: string; code: string; username: string };
    log: DeviceResetLogEntry;
  }> {
    const existing = await readPasswordResetRequests();
    const idx = existing.findIndex((item) => item.id === input.requestId);
    if (idx === -1) {
      throw new Error('RESET_REQUEST_NOT_FOUND');
    }

    const db = getDb();
    const memberRows = await db.query<{
      id: number;
      name: string;
      code: string;
      username: string | null;
      bound_device_label: string | null;
      bound_device_id: string | null;
    }>(
      `SELECT m.id, m.name, m.code, ma.username, ma.bound_device_label, ma.bound_device_id
       FROM members m
       LEFT JOIN member_accounts ma ON ma.member_id = m.id
       WHERE m.id = ? LIMIT 1`,
      [input.memberId]
    );
    const memberRow = memberRows[0];
    if (!memberRow) {
      throw new Error('ASSISTANT_NOT_FOUND');
    }

    await db.execute(
      `UPDATE member_accounts
       SET bound_device_id = '', bound_device_label = '', bound_at = NULL
       WHERE member_id = ?`,
      [input.memberId]
    );

    const now = new Date();
    const { dateLabel, timeLabel } = formatDateTimeLabelsInTz(now);
    const previousDeviceLabel =
      memberRow.bound_device_label ||
      existing[idx].previousDeviceLabel ||
      (memberRow.bound_device_id ? 'Perangkat Terdaftar' : 'Tidak ada perangkat terkunci');

    const log: DeviceResetLogEntry = {
      id: randomUUID(),
      memberId: Number(memberRow.id),
      memberName: memberRow.name,
      username: memberRow.username || memberRow.code,
      previousDeviceLabel,
      resetType: 'admin',
      createdAt: now.toISOString(),
      dateLabel,
      timeLabel,
    };

    const state = await readDeviceResetState();
    state.logs = [log, ...state.logs];
    await writeDeviceResetState(state);

    const resolvedItem: PasswordResetRequestItem = {
      ...existing[idx],
      status: 'resolved',
      matchedMemberId: Number(memberRow.id),
      matchedMemberName: memberRow.name,
      matchedUsername: memberRow.username || memberRow.code,
      previousDeviceLabel,
      resolvedAt: now.toISOString(),
    };
    const nextItems = [...existing];
    nextItems[idx] = resolvedItem;
    await writePasswordResetRequests(nextItems);

    return {
      request: resolvedItem,
      member: {
        id: Number(memberRow.id),
        name: memberRow.name,
        code: memberRow.code,
        username: memberRow.username || memberRow.code,
      },
      log,
    };
  },

  async resolvePasswordResetRequest(input: {
    requestId: string;
    memberId: number;
    newPassword: string;
  }): Promise<{
    request: PasswordResetRequestItem;
    member: { id: number; name: string; code: string; username: string };
  }> {
    const existing = await readPasswordResetRequests();
    const idx = existing.findIndex((item) => item.id === input.requestId);
    if (idx === -1) {
      throw new Error('RESET_REQUEST_NOT_FOUND');
    }

    const updatedMember = await this.updateAssistantPassword(input.memberId, input.newPassword);
    const db = getDb();
    const accRows = await db.query<{ username: string }>(
      'SELECT username FROM member_accounts WHERE member_id = ? LIMIT 1',
      [updatedMember.id]
    );
    const username = accRows[0]?.username || updatedMember.code;

    const resolvedItem: PasswordResetRequestItem = {
      ...existing[idx],
      status: 'resolved',
      matchedMemberId: updatedMember.id,
      matchedMemberName: updatedMember.name,
      matchedUsername: username,
      resolvedAt: new Date().toISOString(),
    };

    const nextItems = [...existing];
    nextItems[idx] = resolvedItem;
    await writePasswordResetRequests(nextItems);

    return {
      request: resolvedItem,
      member: {
        id: updatedMember.id,
        name: updatedMember.name,
        code: updatedMember.code,
        username,
      },
    };
  },

  async createLateConfirmationRequest(input: {
    attendanceId: number;
    memberId: number;
    memberName: string;
    memberCode: string;
    username: string;
    date: string;
    shiftNumber: number;
    shiftLabel: string;
    deadlineLabel: string;
    loginTimeLabel: string;
    submitTimeLabel: string;
    delayMinutes: number;
    reason?: string;
  }): Promise<LateConfirmationRequestItem> {
    const existing = await readLateConfirmations();
    // Avoid duplicates for the same attendance record
    const dup = existing.find((item) => item.attendanceId === input.attendanceId);
    if (dup) return dup;

    const created: LateConfirmationRequestItem = {
      id: randomUUID(),
      attendanceId: input.attendanceId,
      memberId: input.memberId,
      memberName: input.memberName.trim().slice(0, 100),
      memberCode: input.memberCode.trim().slice(0, 40),
      username: input.username.trim().slice(0, 80),
      date: input.date,
      shiftNumber: input.shiftNumber,
      shiftLabel: input.shiftLabel,
      deadlineLabel: input.deadlineLabel,
      loginTimeLabel: input.loginTimeLabel,
      submitTimeLabel: input.submitTimeLabel,
      delayMinutes: Math.max(1, Math.floor(input.delayMinutes)),
      reason:
        input.reason?.trim().slice(0, 240) ||
        `Login/mulai scan pukul ${input.loginTimeLabel} (sebelum batas ${input.deadlineLabel}), namun tercatat masuk pukul ${input.submitTimeLabel} (indikasi jaringan lambat).`,
      status: 'pending',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };

    await writeLateConfirmations([created, ...existing]);
    return created;
  },

  async resolveLateConfirmationRequest(input: {
    requestId: string;
    decision: 'approve' | 'reject';
  }): Promise<LateConfirmationRequestItem> {
    const existing = await readLateConfirmations();
    const idx = existing.findIndex((item) => item.id === input.requestId);
    if (idx === -1) {
      throw new Error('LATE_REQUEST_NOT_FOUND');
    }

    const target = existing[idx];
    const db = getDb();

    if (input.decision === 'approve') {
      const rows = await db.query<{ id: number; note: string | null }>(
        'SELECT id, note FROM attendances WHERE id = ? LIMIT 1',
        [target.attendanceId]
      );
      if (rows[0]) {
        const marker = 'Toleransi Jaringan Lambat (Disetujui Admin)';
        const currentNote = rows[0].note || '';
        const nextNote = currentNote.includes(marker)
          ? currentNote
          : currentNote
            ? `${currentNote} · ${marker}`
            : marker;
        await db.execute(
          "UPDATE attendances SET status = 'on_time', note = ? WHERE id = ?",
          [nextNote, target.attendanceId]
        );
      }
    }

    const updated: LateConfirmationRequestItem = {
      ...target,
      status: input.decision === 'approve' ? 'approved' : 'rejected',
      resolvedAt: new Date().toISOString(),
    };
    const nextList = [...existing];
    nextList[idx] = updated;
    await writeLateConfirmations(nextList);
    return updated;
  },
};
