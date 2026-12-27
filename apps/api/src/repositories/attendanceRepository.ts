import { env } from '../config/env.js';
import { isPinAlreadyUsed, pinAdapter } from '../credentials/pin.js';
import { isRfidAlreadyUsed, normalizeRfidUid, rfidAdapter } from '../credentials/rfid.js';
import type { IdentifiedMember } from '../credentials/types.js';
import { getDb } from '../db/connection.js';
import { SHIFT_DEFAULT_TIMES } from '../services/scheduleImportService.js';
import { systemRepository } from './systemRepository.js';

export interface MemberListRow {
  id: number;
  name: string;
  code: string;
  rfidUid: string;
  isActive: boolean;
  hasPin: boolean;
  createdAt: string;
}

export interface AttendanceLocation {
  lat: number;
  lng: number;
  accuracy?: number | null;
  capturedAt?: string | null;
}

export interface AttendanceListRow {
  id: number;
  memberId: number;
  memberName: string;
  memberCode: string;
  date: string;
  dayDateLabel: string;
  checkInAt: string;
  checkOutAt: string | null;
  checkInTime: string;
  checkOutTime: string;
  status: 'on_time' | 'late';
  source: string;
  note: string | null;
  locationLat: number | null;
  locationLng: number | null;
  locationAccuracy: number | null;
  locationCapturedAt: string | null;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  latestId: number;
}

export interface DashboardSnapshot {
  todayDate: string;
  todayLabel: string;
  presentToday: number;
  notYetPresent: number;
  lateToday: number;
  totalActiveMembers: number;
  presentNames: string[];
  notYetPresentNames: string[];
  lateNames: string[];
  latestAttendanceId: number;
  latestMemberId: number;
  recent: AttendanceListRow[];
}

export interface OperationalSettings {
  organizationName: string;
  organizationLogo: string;
  workStartTime: string;
  workEndTime: string;
  lateToleranceMinutes: number;
  allowMultipleShifts: boolean;
  enforceTimeWindow: boolean;
  checkInCutoffTime: string;
}

export interface MemberOption {
  id: number;
  name: string;
  code: string;
  isActive: boolean;
}

export interface ReportMemberRow {
  memberId: number;
  name: string;
  code: string;
  isActive: boolean;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  manualCount: number;
  workMinutes: number;
  lastCheckIn: string;
  lastCheckOut: string;
  lastStatus: 'on_time' | 'late' | 'absent';
}

export interface ReportSummary {
  period: 'daily' | 'monthly';
  targetKey: string;
  periodLabel: string;
  totals: {
    totalMembers: number;
    activeMembers: number;
    totalPresent: number;
    totalOnTime: number;
    totalLate: number;
    totalManual: number;
    totalWorkMinutes: number;
  };
  items: ReportMemberRow[];
}

export function buildIsoInTz(isoDate: string, hhmm: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const approxUtcMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: env.tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(approxUtcMs));
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const tzHour = pick('hour') % 24;
  const tzAsUtcMs = Date.UTC(
    pick('year'),
    pick('month') - 1,
    pick('day'),
    tzHour,
    pick('minute'),
    0
  );
  const offsetMs = tzAsUtcMs - approxUtcMs;
  return new Date(approxUtcMs - offsetMs).toISOString();
}

export function getNowInAppTz(date = new Date()): {
  isoDate: string;
  hhmm: string;
  minutesSinceMidnight: number;
  weekdayKey: 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
  dayDateLabel: string;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: env.tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(date);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const isoDate = `${pick('year')}-${pick('month')}-${pick('day')}`;
  const hourNum = Number(pick('hour')) % 24;
  const minNum = Number(pick('minute'));
  const hhmm = `${String(hourNum).padStart(2, '0')}:${String(minNum).padStart(2, '0')}`;

  const weekdayMap: Record<string, 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat'> = {
    Sun: 'sun',
    Mon: 'mon',
    Tue: 'tue',
    Wed: 'wed',
    Thu: 'thu',
    Fri: 'fri',
    Sat: 'sat',
  };
  const weekdayKey = weekdayMap[pick('weekday')] || 'mon';

  const dayDateLabel = formatDayDateFromIso(isoDate);

  return {
    isoDate,
    hhmm,
    minutesSinceMidnight: hourNum * 60 + minNum,
    weekdayKey,
    dayDateLabel,
  };
}

export function formatDayDateFromIso(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('id-ID', {
    timeZone: 'UTC',
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatTimeInTz(isoTimestamp: string | null): string {
  if (!isoTimestamp) return '—';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('id-ID', {
    timeZone: env.tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function parseMinutes(hhmm: string, fallbackMinutes: number): number {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return fallbackMinutes;
  return Number(m[1]) * 60 + Number(m[2]);
}

const AT_SHIFT_5_END_MINUTES = 17 * 60 + 30; // Shift 5 ends at 17:30
const AT_HOLDER_NOTE_PREFIX = 'Absen Asisten Tetap (AT) · Pemegang: ';

export function extractAtHolderNameFromNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const idx = note.indexOf(AT_HOLDER_NOTE_PREFIX);
  if (idx === -1) return null;
  const extracted = note.slice(idx + AT_HOLDER_NOTE_PREFIX.length).trim();
  return extracted.length >= 2 ? extracted : null;
}

const WEEKDAY_KEYS_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
type WeekdayShort = (typeof WEEKDAY_KEYS_SHORT)[number];

interface ScheduleLateLookup {
  lateLimitMinutes: number;
  firstShiftByMemberDay: Map<string, number>;
}

function getWeekdayKeyFromIsoDate(isoDate: string): WeekdayShort | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  if (Number.isNaN(d.getTime())) return null;
  return WEEKDAY_KEYS_SHORT[d.getUTCDay()] ?? null;
}

function getMinutesSinceMidnightInTz(isoTimestamp: string | null): number | null {
  if (!isoTimestamp) return null;
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: env.tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN) % 24;
  const min = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
  if (!Number.isFinite(hour) || !Number.isFinite(min)) return null;
  return hour * 60 + min;
}

async function loadScheduleLateLookup(): Promise<ScheduleLateLookup> {
  let lateLimitMinutes = 10;
  try {
    const raw = await systemRepository.getSetting('aslab_settings');
    if (raw) {
      const parsed = JSON.parse(raw) as {
        lateLimitMinutes?: unknown;
        atLateGraceMinutes?: unknown;
      };
      const candidate = Number(parsed?.lateLimitMinutes ?? parsed?.atLateGraceMinutes);
      if (Number.isFinite(candidate) && candidate >= 0 && candidate <= 120) {
        lateLimitMinutes = Math.floor(candidate);
      }
    }
  } catch {
    // keep default late limit
  }

  const firstShiftByMemberDay = new Map<string, number>();
  try {
    const db = getDb();
    const rows = await db.query<{
      member_id: number;
      day_key: string;
      first_shift: number | string;
    }>(
      'SELECT member_id, day_key, MIN(shift_number) AS first_shift FROM aslab_schedules GROUP BY member_id, day_key'
    );
    for (const r of rows) {
      const shiftNum = Number(r.first_shift);
      if (Number.isFinite(shiftNum) && shiftNum >= 1 && shiftNum <= 5) {
        firstShiftByMemberDay.set(`${Number(r.member_id)}:${String(r.day_key).trim()}`, shiftNum);
      }
    }
  } catch {
    // schedule table may be unavailable before migration
  }

  return { lateLimitMinutes, firstShiftByMemberDay };
}

function resolveScheduleAwareStatus(
  row: {
    member_id: number;
    date: string;
    check_in_at: string;
    status: string;
    note: string | null;
  },
  lookup: ScheduleLateLookup
): 'on_time' | 'late' {
  const noteText = row.note || '';
  if (
    noteText.includes('Toleransi AT Terlambat') ||
    noteText.includes('Toleransi Jaringan Lambat (Disetujui Admin)')
  ) {
    return 'on_time';
  }
  if (noteText.includes(AT_HOLDER_NOTE_PREFIX)) {
    return row.status === 'late' ? 'late' : 'on_time';
  }

  const dayKey = getWeekdayKeyFromIsoDate(row.date);
  if (!dayKey) return 'on_time';

  const firstShift = lookup.firstShiftByMemberDay.get(`${Number(row.member_id)}:${dayKey}`);
  if (!firstShift) {
    return 'on_time';
  }

  const shiftDef = SHIFT_DEFAULT_TIMES[firstShift];
  const checkInMin = getMinutesSinceMidnightInTz(row.check_in_at);
  if (!shiftDef || checkInMin === null) return 'on_time';

  return checkInMin > shiftDef.startMin + lookup.lateLimitMinutes ? 'late' : 'on_time';
}

function mapAttendanceRow(
  r: {
    id: number;
    member_id: number;
    member_name: string;
    member_code: string;
    date: string;
    check_in_at: string;
    check_out_at: string | null;
    status: string;
    source: string;
    note: string | null;
    location_lat?: number | string | null;
    location_lng?: number | string | null;
    location_accuracy?: number | string | null;
    location_captured_at?: string | null;
  },
  statusOverride?: 'on_time' | 'late'
): AttendanceListRow {
  const resolvedName = extractAtHolderNameFromNote(r.note) || r.member_name;
  const lat = r.location_lat !== null && r.location_lat !== undefined ? Number(r.location_lat) : null;
  const lng = r.location_lng !== null && r.location_lng !== undefined ? Number(r.location_lng) : null;
  const acc =
    r.location_accuracy !== null && r.location_accuracy !== undefined
      ? Number(r.location_accuracy)
      : null;
  return {
    id: Number(r.id),
    memberId: Number(r.member_id),
    memberName: resolvedName,
    memberCode: r.member_code,
    date: r.date,
    dayDateLabel: formatDayDateFromIso(r.date),
    checkInAt: r.check_in_at,
    checkOutAt: r.check_out_at,
    checkInTime: formatTimeInTz(r.check_in_at),
    checkOutTime: formatTimeInTz(r.check_out_at),
    status: statusOverride ?? (r.status === 'late' ? 'late' : 'on_time'),
    source: r.source,
    note: r.note,
    locationLat: lat !== null && Number.isFinite(lat) ? lat : null,
    locationLng: lng !== null && Number.isFinite(lng) ? lng : null,
    locationAccuracy: acc !== null && Number.isFinite(acc) ? acc : null,
    locationCapturedAt: r.location_captured_at ?? null,
  };
}

export const attendanceRepository = {

  async getMembersPaginated(opts: {
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResult<MemberListRow>> {
    const db = getDb();
    const page = Math.max(1, Math.floor(opts.page || 1));
    const pageSize = Math.min(50, Math.max(5, Math.floor(opts.pageSize || 10)));
    const search = (opts.search || '').trim();
    const offset = (page - 1) * pageSize;

    const whereClause = search
      ? 'WHERE LOWER(m.name) LIKE LOWER(?) OR LOWER(m.code) LIKE LOWER(?)'
      : '';
    const whereParams = search ? [`%${search}%`, `%${search}%`] : [];

    const countRows = await db.query<{ total: number | string; latest_id: number | string | null }>(
      `SELECT COUNT(*) AS total, MAX(m.id) AS latest_id FROM members m ${whereClause}`,
      whereParams
    );
    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const maxIdRows = await db.query<{ latest_id: number | string | null }>(
      'SELECT MAX(id) AS latest_id FROM members'
    );
    const latestId = Number(maxIdRows[0]?.latest_id ?? 0);

    const activeFlag = db.dialect === 'postgres' ? 'TRUE' : '1';
    const rows = await db.query<{
      id: number;
      name: string;
      code: string;
      rfid_uid: string;
      is_active: number | boolean;
      created_at: string;
      pin_count: number | string;
    }>(
      `SELECT m.id, m.name, m.code, m.rfid_uid, m.is_active, m.created_at,
              (SELECT COUNT(*) FROM credentials c WHERE c.member_id = m.id AND c.type = 'pin' AND c.is_active = ${activeFlag}) AS pin_count
       FROM members m
       ${whereClause}
       ORDER BY m.id DESC
       LIMIT ? OFFSET ?`,
      [...whereParams, pageSize, offset]
    );

    return {
      items: rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        code: r.code,
        rfidUid: r.rfid_uid || '',
        isActive: Boolean(r.is_active),
        hasPin: Number(r.pin_count) > 0,
        createdAt: r.created_at,
      })),
      total,
      page: Math.min(page, totalPages),
      pageSize,
      totalPages,
      latestId,
    };
  },

  async createMember(input: {
    name: string;
    code?: string;
    pin: string;
    rfidUid?: string;
  }): Promise<MemberListRow> {
    const db = getDb();

    let resolvedCode = (input.code || '').trim();
    if (!resolvedCode) {
      const existingRows = await db.query<{ code: string }>('SELECT code FROM members');
      let maxNumeric = 0;
      for (const row of existingRows) {
        const trimmed = String(row.code || '').trim();
        if (/^\d+$/.test(trimmed)) {
          const num = Number(trimmed);
          if (Number.isSafeInteger(num) && num > maxNumeric) {
            maxNumeric = num;
          }
        }
      }
      resolvedCode = String(maxNumeric + 1);
    }

    const existingCode = await db.query<{ id: number }>(
      'SELECT id FROM members WHERE LOWER(code) = LOWER(?) LIMIT 1',
      [resolvedCode]
    );
    if (existingCode.length > 0) {
      throw new Error('DUPLICATE_MEMBER_CODE');
    }

    if (await isPinAlreadyUsed(input.pin)) {
      throw new Error('DUPLICATE_PIN');
    }

    const cleanRfid = input.rfidUid ? normalizeRfidUid(input.rfidUid) : '';
    if (cleanRfid && (await isRfidAlreadyUsed(cleanRfid))) {
      throw new Error('DUPLICATE_RFID');
    }

    const activeVal = db.dialect === 'postgres' ? true : 1;
    const sql =
      db.dialect === 'postgres'
        ? 'INSERT INTO members (name, code, rfid_uid, is_active) VALUES (?, ?, ?, ?) RETURNING id'
        : 'INSERT INTO members (name, code, rfid_uid, is_active) VALUES (?, ?, ?, ?)';
    const result = await db.execute(sql, [input.name, resolvedCode, cleanRfid, activeVal]);

    const rows = await db.query<{
      id: number;
      name: string;
      code: string;
      rfid_uid: string;
      is_active: number | boolean;
      created_at: string;
    }>(
      result.lastInsertId
        ? 'SELECT id, name, code, rfid_uid, is_active, created_at FROM members WHERE id = ? LIMIT 1'
        : 'SELECT id, name, code, rfid_uid, is_active, created_at FROM members WHERE code = ? LIMIT 1',
      [result.lastInsertId || resolvedCode]
    );

    const member = rows[0];
    if (!member) {
      throw new Error('MEMBER_CREATE_FAILED');
    }

    await pinAdapter.enroll(Number(member.id), input.pin);
    if (cleanRfid) {
      await rfidAdapter.enroll(Number(member.id), cleanRfid);
    }

    return {
      id: Number(member.id),
      name: member.name,
      code: member.code,
      rfidUid: cleanRfid,
      isActive: Boolean(member.is_active),
      hasPin: true,
      createdAt: member.created_at,
    };
  },

  async resetMemberPin(memberId: number, pin: string): Promise<void> {
    const db = getDb();
    const existing = await db.query<{ id: number }>('SELECT id FROM members WHERE id = ? LIMIT 1', [
      memberId,
    ]);
    if (existing.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }
    if (await isPinAlreadyUsed(pin, memberId)) {
      throw new Error('DUPLICATE_PIN');
    }
    await pinAdapter.enroll(memberId, pin);
  },

  async setMemberActive(memberId: number, isActive: boolean): Promise<void> {
    const db = getDb();
    const existing = await db.query<{ id: number }>('SELECT id FROM members WHERE id = ? LIMIT 1', [
      memberId,
    ]);
    if (existing.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }
    const flag = db.dialect === 'postgres' ? isActive : isActive ? 1 : 0;
    await db.execute('UPDATE members SET is_active = ? WHERE id = ?', [flag, memberId]);
  },

  async updateMember(
    memberId: number,
    input: { name: string; code: string; pin?: string; rfidUid?: string | null }
  ): Promise<MemberListRow> {
    const db = getDb();
    const existing = await db.query<{ id: number }>(
      'SELECT id FROM members WHERE id = ? LIMIT 1',
      [memberId]
    );
    if (existing.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }

    const dupCode = await db.query<{ id: number }>(
      'SELECT id FROM members WHERE LOWER(code) = LOWER(?) AND id != ? LIMIT 1',
      [input.code, memberId]
    );
    if (dupCode.length > 0) {
      throw new Error('DUPLICATE_MEMBER_CODE');
    }

    if (input.pin) {
      if (await isPinAlreadyUsed(input.pin, memberId)) {
        throw new Error('DUPLICATE_PIN');
      }
      await pinAdapter.enroll(memberId, input.pin);
    }

    if (input.rfidUid !== undefined) {
      const cleanRfid = input.rfidUid ? normalizeRfidUid(input.rfidUid) : '';
      if (cleanRfid) {
        if (await isRfidAlreadyUsed(cleanRfid, memberId)) {
          throw new Error('DUPLICATE_RFID');
        }
        await rfidAdapter.enroll(memberId, cleanRfid);
      } else {
        await rfidAdapter.revoke(memberId);
      }
    }

    await db.execute('UPDATE members SET name = ?, code = ? WHERE id = ?', [
      input.name,
      input.code,
      memberId,
    ]);

    const activeFlag = db.dialect === 'postgres' ? 'TRUE' : '1';
    const rows = await db.query<{
      id: number;
      name: string;
      code: string;
      rfid_uid: string;
      is_active: number | boolean;
      created_at: string;
      pin_count: number | string;
    }>(
      `SELECT m.id, m.name, m.code, m.rfid_uid, m.is_active, m.created_at,
              (SELECT COUNT(*) FROM credentials c WHERE c.member_id = m.id AND c.type = 'pin' AND c.is_active = ${activeFlag}) AS pin_count
       FROM members m
       WHERE m.id = ? LIMIT 1`,
      [memberId]
    );

    const r = rows[0];
    return {
      id: Number(r.id),
      name: r.name,
      code: r.code,
      rfidUid: r.rfid_uid || '',
      isActive: Boolean(r.is_active),
      hasPin: Number(r.pin_count) > 0,
      createdAt: r.created_at,
    };
  },

  async deleteMember(memberId: number): Promise<{ name: string; code: string }> {
    const db = getDb();
    const existing = await db.query<{ id: number; name: string; code: string }>(
      'SELECT id, name, code FROM members WHERE id = ? LIMIT 1',
      [memberId]
    );
    if (existing.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }

    const dependentTables = [
      'aslab_schedules',
      'member_accounts',
      'member_requests',
      'member_notifications',
      'push_subscriptions',
      'credentials',
      'attendances',
    ];
    for (const table of dependentTables) {
      try {
        await db.execute(`DELETE FROM ${table} WHERE member_id = ?`, [memberId]);
      } catch {
        // ignore if optional table absent in legacy deployments
      }
    }
    await db.execute('DELETE FROM members WHERE id = ?', [memberId]);

    return {
      name: existing[0].name,
      code: existing[0].code,
    };
  },

  async listMemberOptions(): Promise<MemberOption[]> {
    const db = getDb();
    const rows = await db.query<{
      id: number;
      name: string;
      code: string;
      is_active: number | boolean;
    }>('SELECT id, name, code, is_active FROM members ORDER BY name ASC');
    return rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      code: r.code,
      isActive: Boolean(r.is_active),
    }));
  },

  async getAttendancesPaginated(opts: {
    search?: string;
    status?: 'all' | 'on_time' | 'late';
    date?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResult<AttendanceListRow>> {
    const db = getDb();
    const page = Math.max(1, Math.floor(opts.page || 1));
    const pageSize = Math.min(50, Math.max(5, Math.floor(opts.pageSize || 10)));
    const search = (opts.search || '').trim();
    const status = opts.status || 'all';
    const dateFilter = (opts.date || '').trim();
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (search) {
      conditions.push('(LOWER(m.name) LIKE LOWER(?) OR LOWER(m.code) LIKE LOWER(?))');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
      conditions.push('a.date = ?');
      params.push(dateFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const scheduleLookup = await loadScheduleLateLookup();

    const maxRows = await db.query<{ latest_id: number | string | null }>(
      'SELECT MAX(id) AS latest_id FROM attendances'
    );
    const latestId = Number(maxRows[0]?.latest_id ?? 0);

    if (status === 'on_time' || status === 'late') {
      const allRows = await db.query<{
        id: number;
        member_id: number;
        member_name: string;
        member_code: string;
        date: string;
        check_in_at: string;
        check_out_at: string | null;
        status: string;
        source: string;
        note: string | null;
        location_lat: number | string | null;
        location_lng: number | string | null;
        location_accuracy: number | string | null;
        location_captured_at: string | null;
      }>(
        `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
                a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note,
                a.location_lat, a.location_lng, a.location_accuracy, a.location_captured_at
         FROM attendances a
         INNER JOIN members m ON m.id = a.member_id
         ${whereClause}
         ORDER BY a.id DESC`,
        params
      );

      const filtered = allRows
        .map((r) => ({ row: r, resolvedStatus: resolveScheduleAwareStatus(r, scheduleLookup) }))
        .filter((item) => item.resolvedStatus === status);

      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.min(page, totalPages);
      const safeOffset = (safePage - 1) * pageSize;

      return {
        items: filtered
          .slice(safeOffset, safeOffset + pageSize)
          .map((item) => mapAttendanceRow(item.row, item.resolvedStatus)),
        total,
        page: safePage,
        pageSize,
        totalPages,
        latestId,
      };
    }

    const countRows = await db.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total
       FROM attendances a
       INNER JOIN members m ON m.id = a.member_id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const rows = await db.query<{
      id: number;
      member_id: number;
      member_name: string;
      member_code: string;
      date: string;
      check_in_at: string;
      check_out_at: string | null;
      status: string;
      source: string;
      note: string | null;
      location_lat: number | string | null;
      location_lng: number | string | null;
      location_accuracy: number | string | null;
      location_captured_at: string | null;
    }>(
      `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
              a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note,
              a.location_lat, a.location_lng, a.location_accuracy, a.location_captured_at
       FROM attendances a
       INNER JOIN members m ON m.id = a.member_id
       ${whereClause}
       ORDER BY a.id DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    return {
      items: rows.map((r) =>
        mapAttendanceRow(r, resolveScheduleAwareStatus(r, scheduleLookup))
      ),
      total,
      page: Math.min(page, totalPages),
      pageSize,
      totalPages,
      latestId,
    };
  },

  async getDashboardSnapshot(): Promise<DashboardSnapshot> {
    const db = getDb();
    const nowInfo = getNowInAppTz();
    const activeVal = db.dialect === 'postgres' ? true : 1;

    const [
      activeMembersRows,
      todayRows,
      maxAttendanceRows,
      maxMemberRows,
      recentRows,
      scheduleLookup,
    ] = await Promise.all([
      db.query<{ id: number; name: string }>(
        'SELECT id, name FROM members WHERE is_active = ? ORDER BY name ASC',
        [activeVal]
      ),
      db.query<{
        member_id: number;
        member_name: string;
        date: string;
        check_in_at: string;
        status: string;
        note: string | null;
      }>(
        `SELECT a.member_id, m.name AS member_name, a.date, a.check_in_at, a.status, a.note
         FROM attendances a
         INNER JOIN members m ON m.id = a.member_id
         WHERE a.date = ?`,
        [nowInfo.isoDate]
      ),
      db.query<{ latest_id: number | string | null }>(
        'SELECT MAX(id) AS latest_id FROM attendances'
      ),
      db.query<{ latest_id: number | string | null }>(
        'SELECT MAX(id) AS latest_id FROM members'
      ),
      db.query<{
        id: number;
        member_id: number;
        member_name: string;
        member_code: string;
        date: string;
        check_in_at: string;
        check_out_at: string | null;
        status: string;
        source: string;
        note: string | null;
      }>(
        `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
                a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note
         FROM attendances a
         INNER JOIN members m ON m.id = a.member_id
         WHERE a.date = ?
         ORDER BY a.id DESC
         LIMIT 50`,
        [nowInfo.isoDate]
      ),
      loadScheduleLateLookup(),
    ]);

    const activeMembers = activeMembersRows.map((m) => ({
      id: Number(m.id),
      name: String(m.name || '').trim(),
    }));
    const totalActiveMembers = activeMembers.length;
    const presentToday = todayRows.length;

    const presentMemberIds = new Set<number>();
    const presentNamesSet = new Set<string>();
    const presentNames: string[] = [];
    const lateNamesSet = new Set<string>();
    const lateNames: string[] = [];

    let lateToday = 0;
    for (const r of todayRows) {
      const mId = Number(r.member_id);
      const mName = String(r.member_name || '').trim();
      presentMemberIds.add(mId);
      if (mName) {
        const key = mName.toLowerCase();
        if (!presentNamesSet.has(key)) {
          presentNamesSet.add(key);
          presentNames.push(mName);
        }
      }
      if (resolveScheduleAwareStatus(r, scheduleLookup) === 'late') {
        lateToday += 1;
        if (mName) {
          const key = mName.toLowerCase();
          if (!lateNamesSet.has(key)) {
            lateNamesSet.add(key);
            lateNames.push(mName);
          }
        }
      }
    }

    presentNames.sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }));
    lateNames.sort((a, b) => a.localeCompare(b, 'id', { sensitivity: 'base' }));
    const notYetPresentNames = activeMembers
      .filter((m) => !presentMemberIds.has(m.id) && m.name.length > 0)
      .map((m) => m.name);

    return {
      todayDate: nowInfo.isoDate,
      todayLabel: nowInfo.dayDateLabel,
      presentToday,
      notYetPresent: Math.max(0, totalActiveMembers - presentToday),
      lateToday,
      totalActiveMembers,
      presentNames,
      notYetPresentNames,
      lateNames,
      latestAttendanceId: Number(maxAttendanceRows[0]?.latest_id ?? 0),
      latestMemberId: Number(maxMemberRows[0]?.latest_id ?? 0),
      recent: recentRows.map((r) =>
        mapAttendanceRow(r, resolveScheduleAwareStatus(r, scheduleLookup))
      ),
    };
  },

  async recordAttendanceForMember(
    identified: IdentifiedMember,
    source: 'kiosk' | 'rfid' | 'qr',
    note?: string,
    location?: AttendanceLocation | null
  ): Promise<{
    action: 'check_in' | 'check_out';
    attendanceId: number;
    member: { id: number; name: string; code: string };
    timeLabel: string;
    dateLabel: string;
    status: 'on_time' | 'late';
    source: 'kiosk' | 'rfid' | 'qr';
  }> {
    const now = new Date();
    const nowInfo = getNowInAppTz(now);

    const settingsMap = await systemRepository.getSettingsMap();
    const rawScheduleSop = settingsMap['schedule_sop_config'] || null;
    let workStartTime = settingsMap['work_start_time'] || '08:00';
    let lateTolerance = Number(settingsMap['late_tolerance_minutes'] || 15);
    const allowMultipleShifts = settingsMap['allow_multiple_shifts'] === 'true';
    const enforceTimeWindow = settingsMap['enforce_time_window'] === 'true';
    const checkInCutoffTime = settingsMap['check_in_cutoff_time'] || '12:00';

    const isAslabMode = settingsMap['aslab_mode'] !== 'false';
    if (isAslabMode && nowInfo.weekdayKey === 'sun') {
      const err = new Error('Hari Minggu adalah hari libur. Absensi tidak aktif.');
      (err as Error & { code?: string }).code = 'KIOSK_CLOSED';
      throw err;
    }

    if (rawScheduleSop) {
      try {
        const parsed = JSON.parse(rawScheduleSop) as {
          schedule?: {
            activeDays?: Record<string, boolean>;
            openTime?: string;
            closeTime?: string;
            workStartTime?: string;
            lateToleranceMinutes?: number;
            isHolidayOverride?: boolean;
            holidayNote?: string;
            enforceClosedState?: boolean;
          };
        };
        const sch = parsed.schedule;
        if (sch) {
          if (sch.workStartTime) workStartTime = sch.workStartTime;
          if (typeof sch.lateToleranceMinutes === 'number') {
            lateTolerance = sch.lateToleranceMinutes;
          }
          if (sch.enforceClosedState) {
            const isActiveDay = isAslabMode
              ? nowInfo.weekdayKey !== 'sun'
              : sch.activeDays
                ? Boolean(sch.activeDays[nowInfo.weekdayKey])
                : true;
            if (sch.isHolidayOverride || !isActiveDay) {
              const err = new Error(
                sch.isHolidayOverride
                  ? sch.holidayNote || 'Kiosk sedang tutup (Hari Libur).'
                  : 'Hari ini bukan hari operasional aktif.'
              );
              (err as Error & { code?: string }).code = 'KIOSK_CLOSED';
              throw err;
            }
          }
        }
      } catch (e) {
        if ((e as Error & { code?: string }).code === 'KIOSK_CLOSED') throw e;
      }
    }

    const db = getDb();
    const existingRows = await db.query<{
      id: number;
      check_in_at: string;
      check_out_at: string | null;
      status: string;
    }>(
      'SELECT id, check_in_at, check_out_at, status FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
      [identified.id, nowInfo.isoDate]
    );

    const existing = existingRows[0];
    const nowIso = now.toISOString();

    if (!existing || (existing.check_out_at && allowMultipleShifts)) {
      if (enforceTimeWindow) {
        const cutoffMin = parseMinutes(checkInCutoffTime, 12 * 60);
        if (nowInfo.minutesSinceMidnight > cutoffMin) {
          const err = new Error(`Batas jam absen masuk (${checkInCutoffTime}) sudah terlewat.`);
          (err as Error & { code?: string }).code = 'KIOSK_CLOSED';
          throw err;
        }
      }

      const workStartMin = parseMinutes(workStartTime, 8 * 60);
      const deadlineMin = workStartMin + Math.max(0, lateTolerance);
      const baseStatus: 'on_time' | 'late' =
        nowInfo.minutesSinceMidnight <= deadlineMin ? 'on_time' : 'late';

      // For regular assistants, evaluate status strictly against their earliest scheduled shift today
      // (unscheduled assistants default to 'on_time'). AT holder keeps the global AT check-in deadline.
      const isAtHolderNote = Boolean(note && note.includes(AT_HOLDER_NOTE_PREFIX));
      const isCompensationActive =
        settingsMap['at_control_mode'] === 'compensation' &&
        settingsMap['at_control_date'] === nowInfo.isoDate;
      const pendingAtMemberId = Number(settingsMap['at_control_pending_member_id'] || 0);
      const isScanningMemberAt =
        identified.code.toUpperCase() === 'AT' ||
        (pendingAtMemberId > 0 && pendingAtMemberId === identified.id);

      let effectiveNote = note || null;
      const shouldGrantAtCompensation =
        isCompensationActive && !isAtHolderNote && !isScanningMemberAt;

      if (shouldGrantAtCompensation) {
        const suffix = 'Toleransi AT Terlambat (Kompensasi)';
        effectiveNote = effectiveNote ? `${effectiveNote} · ${suffix}` : suffix;
      }

      const status: 'on_time' | 'late' = isAtHolderNote
        ? baseStatus
        : shouldGrantAtCompensation
          ? 'on_time'
          : resolveScheduleAwareStatus(
              {
                member_id: identified.id,
                date: nowInfo.isoDate,
                check_in_at: nowIso,
                status: baseStatus,
                note: effectiveNote,
              },
              await loadScheduleLateLookup()
            );

      const locLat = location && Number.isFinite(location.lat) ? location.lat : null;
      const locLng = location && Number.isFinite(location.lng) ? location.lng : null;
      const locAcc =
        location && location.accuracy !== null && location.accuracy !== undefined && Number.isFinite(location.accuracy)
          ? location.accuracy
          : null;
      const locAt = locLat !== null && locLng !== null ? location?.capturedAt || nowIso : null;

      const insertSql =
        db.dialect === 'postgres'
          ? `INSERT INTO attendances (member_id, date, check_in_at, status, source, note, location_lat, location_lng, location_accuracy, location_captured_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
          : `INSERT INTO attendances (member_id, date, check_in_at, status, source, note, location_lat, location_lng, location_accuracy, location_captured_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
      const result = await db.execute(insertSql, [
        identified.id,
        nowInfo.isoDate,
        nowIso,
        status,
        source,
        effectiveNote,
        locLat,
        locLng,
        locAcc,
        locAt,
      ]);
      const insertedId = result.lastInsertId
        ? Number(result.lastInsertId)
        : Number(
            (
              await db.query<{ id: number }>(
                'SELECT id FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
                [identified.id, nowInfo.isoDate]
              )
            )[0]?.id ?? 0
          );

      return {
        action: 'check_in',
        attendanceId: insertedId,
        member: {
          id: identified.id,
          name: identified.name,
          code: identified.code,
        },
        timeLabel: nowInfo.hhmm,
        dateLabel: nowInfo.dayDateLabel,
        status,
        source,
      };
    }

    if (existing && isAslabMode) {
      const err = new Error(
        `${identified.name} sudah absen hari ini. Anda baru bisa absen kembali besok.`
      );
      (err as Error & { code?: string }).code = 'ALREADY_COMPLETED';
      throw err;
    }

    if (!existing.check_out_at) {
      await db.execute('UPDATE attendances SET check_out_at = ? WHERE id = ?', [
        nowIso,
        existing.id,
      ]);

      return {
        action: 'check_out',
        attendanceId: Number(existing.id),
        member: {
          id: identified.id,
          name: identified.name,
          code: identified.code,
        },
        timeLabel: nowInfo.hhmm,
        dateLabel: nowInfo.dayDateLabel,
        status: existing.status === 'late' ? 'late' : 'on_time',
        source,
      };
    }

    const err = new Error(
      `${identified.name} sudah mencatat absen masuk dan pulang hari ini.`
    );
    (err as Error & { code?: string }).code = 'ALREADY_COMPLETED';
    throw err;
  },

  async recordKioskPinAttendance(rawPin: string) {
    const identified = await pinAdapter.identify(rawPin);
    if (!identified || !identified.isActive) {
      const err = new Error('PIN tidak valid atau anggota tidak aktif.');
      (err as Error & { code?: string }).code = 'INVALID_PIN';
      throw err;
    }
    return this.recordAttendanceForMember(identified, 'kiosk');
  },

  async recordKioskRfidAttendance(rawUid: string) {
    const identified = await rfidAdapter.identify(rawUid);
    if (!identified || !identified.isActive) {
      const err = new Error('Kartu RFID tidak dikenali atau anggota tidak aktif.');
      (err as Error & { code?: string }).code = 'INVALID_RFID';
      throw err;
    }
    return this.recordAttendanceForMember(identified, 'rfid');
  },

  async recordMemberQrAttendance(memberId: number, location?: AttendanceLocation | null) {
    const db = getDb();
    const rows = await db.query<{
      id: number;
      name: string;
      code: string;
      is_active: number | boolean;
    }>('SELECT id, name, code, is_active FROM members WHERE id = ? LIMIT 1', [memberId]);
    const m = rows[0];
    if (!m || !Boolean(m.is_active)) {
      const err = new Error('Anggota tidak ditemukan atau tidak aktif.');
      (err as Error & { code?: string }).code = 'MEMBER_INACTIVE';
      throw err;
    }
    return this.recordAttendanceForMember(
      {
        id: Number(m.id),
        name: m.name,
        code: m.code,
        isActive: true,
      },
      'qr',
      'Scan QR Dinamis (Perangkat Terverifikasi)',
      location
    );
  },

  async getMemberShiftDeadlineInfo(
    memberId: number,
    isoDate?: string
  ): Promise<{
    isoDate: string;
    shiftNumber: number;
    startMin: number;
    deadlineMin: number;
    lateLimitMinutes: number;
    shiftLabel: string;
    deadlineLabel: string;
  } | null> {
    const targetDate = isoDate || getNowInAppTz().isoDate;
    const dayKey = getWeekdayKeyFromIsoDate(targetDate);
    if (!dayKey) return null;

    const lookup = await loadScheduleLateLookup();
    const firstShift = lookup.firstShiftByMemberDay.get(`${Number(memberId)}:${dayKey}`);
    if (!firstShift) return null;

    const shiftDef = SHIFT_DEFAULT_TIMES[firstShift];
    if (!shiftDef) return null;

    const deadlineMin = shiftDef.startMin + lookup.lateLimitMinutes;
    const fmt = (mins: number) =>
      `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

    return {
      isoDate: targetDate,
      shiftNumber: firstShift,
      startMin: shiftDef.startMin,
      deadlineMin,
      lateLimitMinutes: lookup.lateLimitMinutes,
      shiftLabel: `Shift ${firstShift} (${fmt(shiftDef.startMin)})`,
      deadlineLabel: fmt(deadlineMin),
    };
  },

  async findLinkedMemberForAdmin(
    adminId: number,
    createIfMissing: boolean
  ): Promise<{
    adminUsername: string;
    member: { id: number; name: string; code: string; isActive: boolean } | null;
  }> {
    const db = getDb();
    const admin = await systemRepository.findAdminById(adminId);
    if (!admin) {
      const err = new Error('Akun admin tidak ditemukan.');
      (err as Error & { code?: string }).code = 'ADMIN_NOT_FOUND';
      throw err;
    }

    const cleanUsername = admin.username.trim();
    const atCode = admin.id === 1 ? 'AT' : `AT-${admin.id}`;

    // 1. Check linked member via member_accounts username
    const viaAccount = await db.query<{
      id: number;
      name: string;
      code: string;
      is_active: number | boolean;
    }>(
      `SELECT m.id, m.name, m.code, m.is_active
       FROM member_accounts ma
       INNER JOIN members m ON m.id = ma.member_id
       WHERE LOWER(ma.username) = LOWER(?)
       LIMIT 1`,
      [cleanUsername]
    );
    if (viaAccount[0]) {
      return {
        adminUsername: cleanUsername,
        member: {
          id: Number(viaAccount[0].id),
          name: viaAccount[0].name,
          code: viaAccount[0].code,
          isActive: Boolean(viaAccount[0].is_active),
        },
      };
    }

    // 2. Check existing member by AT code or exact name match
    const viaMember = await db.query<{
      id: number;
      name: string;
      code: string;
      is_active: number | boolean;
    }>(
      `SELECT id, name, code, is_active
       FROM members
       WHERE LOWER(code) = LOWER(?) OR LOWER(name) = LOWER(?)
       ORDER BY id ASC
       LIMIT 1`,
      [atCode, cleanUsername]
    );
    if (viaMember[0]) {
      return {
        adminUsername: cleanUsername,
        member: {
          id: Number(viaMember[0].id),
          name: viaMember[0].name,
          code: viaMember[0].code,
          isActive: Boolean(viaMember[0].is_active),
        },
      };
    }

    if (!createIfMissing) {
      return { adminUsername: cleanUsername, member: null };
    }

    // 3. Auto-create member profile for Admin (Asisten Tetap / AT)
    const activeVal = db.dialect === 'postgres' ? true : 1;
    let resolvedCode = atCode;
    const codeCollision = await db.query<{ id: number }>(
      'SELECT id FROM members WHERE LOWER(code) = LOWER(?) LIMIT 1',
      [resolvedCode]
    );
    if (codeCollision.length > 0) {
      resolvedCode = `AT-${admin.id}-${Date.now().toString(36).slice(-3).toUpperCase()}`;
    }

    const insertSql =
      db.dialect === 'postgres'
        ? 'INSERT INTO members (name, code, rfid_uid, is_active) VALUES (?, ?, ?, ?) RETURNING id'
        : 'INSERT INTO members (name, code, rfid_uid, is_active) VALUES (?, ?, ?, ?)';
    const inserted = await db.execute(insertSql, [cleanUsername, resolvedCode, '', activeVal]);
    const memberRows = await db.query<{
      id: number;
      name: string;
      code: string;
      is_active: number | boolean;
    }>(
      inserted.lastInsertId
        ? 'SELECT id, name, code, is_active FROM members WHERE id = ? LIMIT 1'
        : 'SELECT id, name, code, is_active FROM members WHERE code = ? LIMIT 1',
      [inserted.lastInsertId || resolvedCode]
    );
    const created = memberRows[0];
    if (!created) {
      throw new Error('MEMBER_CREATE_FAILED');
    }

    // Link in member_accounts if username is not already used
    const accExists = await db.query<{ id: number }>(
      'SELECT id FROM member_accounts WHERE LOWER(username) = LOWER(?) LIMIT 1',
      [cleanUsername]
    );
    if (accExists.length === 0) {
      await db.execute(
        `INSERT INTO member_accounts (member_id, username, password_hash, class_or_dept)
         VALUES (?, ?, ?, ?)`,
        [Number(created.id), cleanUsername, admin.password_hash, 'Asisten Tetap (AT)']
      );
    }

    return {
      adminUsername: cleanUsername,
      member: {
        id: Number(created.id),
        name: created.name,
        code: created.code,
        isActive: Boolean(created.is_active),
      },
    };
  },

  async syncDailyAtHolderState(adminId: number): Promise<{
    activeHolderName: string | null;
    isShift5Ended: boolean;
    adminUsername: string;
    member: { id: number; name: string; code: string; isActive: boolean } | null;
  }> {
    const db = getDb();
    const nowInfo = getNowInAppTz();
    const isShift5Ended = nowInfo.minutesSinceMidnight >= AT_SHIFT_5_END_MINUTES;

    const [settingsMap, linked] = await Promise.all([
      systemRepository.getSettingsMap(),
      this.findLinkedMemberForAdmin(adminId, false),
    ]);

    const storedName = (settingsMap['at_holder_name'] || '').trim();
    const storedDate = (settingsMap['at_holder_date'] || '').trim();
    const isCurrentDay = Boolean(storedDate && storedDate === nowInfo.isoDate);

    if (storedName && isCurrentDay && !isShift5Ended) {
      return {
        activeHolderName: storedName,
        isShift5Ended: false,
        adminUsername: linked.adminUsername,
        member: linked.member,
      };
    }

    // Automatically reset AT holder name & compensation flags once Shift 5 ends (17:30) or when day rolls over
    const storedControlDate = (settingsMap['at_control_date'] || '').trim();
    const shouldClearControl = Boolean(
      (storedControlDate && storedControlDate !== nowInfo.isoDate) || isShift5Ended
    );
    if (storedName || storedDate || shouldClearControl) {
      await Promise.all([
        systemRepository.upsertSetting('at_holder_name', ''),
        systemRepository.upsertSetting('at_holder_date', ''),
        ...(shouldClearControl
          ? [
              systemRepository.upsertSetting('at_control_mode', ''),
              systemRepository.upsertSetting('at_control_date', ''),
              systemRepository.upsertSetting('at_control_pending_member_id', ''),
              systemRepository.upsertSetting('at_self_scanned_date', ''),
            ]
          : []),
      ]);
    }

    if (linked.member && linked.member.name !== linked.adminUsername) {
      await db.execute('UPDATE members SET name = ? WHERE id = ?', [
        linked.adminUsername,
        linked.member.id,
      ]);
      linked.member.name = linked.adminUsername;
    }

    return {
      activeHolderName: null,
      isShift5Ended,
      adminUsername: linked.adminUsername,
      member: linked.member,
    };
  },

  async getTodayAtLateDeadline(): Promise<{
    deadlineMin: number;
    deadlineLabel: string;
    isPastLateThreshold: boolean;
    isHolidayOrClosed: boolean;
    isShift5Ended: boolean;
  }> {
    const nowInfo = getNowInAppTz();
    const isShift5Ended = nowInfo.minutesSinceMidnight >= AT_SHIFT_5_END_MINUTES;
    const settingsMap = await systemRepository.getSettingsMap();
    const isAslabMode = settingsMap['aslab_mode'] !== 'false';
    const isSunday = nowInfo.weekdayKey === 'sun';
    let isHolidayOverride = false;

    let startMin = isAslabMode
      ? (SHIFT_DEFAULT_TIMES[1]?.startMin ?? 7 * 60 + 30)
      : parseMinutes(settingsMap['work_start_time'] || '08:00', 8 * 60);
    let lateLimitMinutes = Number(settingsMap['late_tolerance_minutes'] || 15);

    if (isAslabMode) {
      lateLimitMinutes = 10;
      const rawAslab = settingsMap['aslab_settings'];
      if (rawAslab) {
        try {
          const parsed = JSON.parse(rawAslab) as {
            lateLimitMinutes?: unknown;
            atLateGraceMinutes?: unknown;
          };
          const candidate = Number(parsed?.lateLimitMinutes ?? parsed?.atLateGraceMinutes);
          if (Number.isFinite(candidate) && candidate >= 0 && candidate <= 120) {
            lateLimitMinutes = Math.floor(candidate);
          }
        } catch {
          // keep default
        }
      }
    }

    const rawSop = settingsMap['schedule_sop_config'];
    if (rawSop) {
      try {
        const parsed = JSON.parse(rawSop) as {
          schedule?: {
            workStartTime?: string;
            lateToleranceMinutes?: number;
            isHolidayOverride?: boolean;
          };
        };
        if (parsed?.schedule?.isHolidayOverride) isHolidayOverride = true;
        if (!isAslabMode && parsed?.schedule?.workStartTime) {
          startMin = parseMinutes(parsed.schedule.workStartTime, startMin);
        }
        if (!isAslabMode && typeof parsed?.schedule?.lateToleranceMinutes === 'number') {
          lateLimitMinutes = parsed.schedule.lateToleranceMinutes;
        }
      } catch {
        // ignore
      }
    }

    const deadlineMin = startMin + Math.max(0, lateLimitMinutes);
    const h = Math.floor(deadlineMin / 60) % 24;
    const m = deadlineMin % 60;
    const deadlineLabel = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const isHolidayOrClosed = isSunday || isHolidayOverride;
    const isPastLateThreshold =
      !isHolidayOrClosed && !isShift5Ended && nowInfo.minutesSinceMidnight > deadlineMin;

    return {
      deadlineMin,
      deadlineLabel,
      isPastLateThreshold,
      isHolidayOrClosed,
      isShift5Ended,
    };
  },

  async getAdminSelfAttendanceStatus(adminId: number): Promise<{
    adminUsername: string;
    activeHolderName: string | null;
    memberId: number | null;
    memberName: string;
    memberCode: string;
    todayDate: string;
    todayLabel: string;
    checkedIn: boolean;
    checkInTime: string | null;
    status: 'on_time' | 'late' | null;
    shift5EndTime: string;
    isShift5Ended: boolean;
    isPastLateThreshold: boolean;
    atLateDeadlineLabel: string;
    isCompensationMode: boolean;
    atSelfScannedToday: boolean;
  }> {
    const db = getDb();
    const nowInfo = getNowInAppTz();
    const [{ activeHolderName, isShift5Ended, adminUsername, member }, deadline, settingsMap] =
      await Promise.all([
        this.syncDailyAtHolderState(adminId),
        this.getTodayAtLateDeadline(),
        systemRepository.getSettingsMap(),
      ]);

    const atSelfScannedToday = settingsMap['at_self_scanned_date'] === nowInfo.isoDate;
    const isCompensationMode =
      !atSelfScannedToday &&
      settingsMap['at_control_mode'] === 'compensation' &&
      settingsMap['at_control_date'] === nowInfo.isoDate;

    if (!member) {
      return {
        adminUsername,
        activeHolderName,
        memberId: null,
        memberName: activeHolderName || adminUsername,
        memberCode: 'AT',
        todayDate: nowInfo.isoDate,
        todayLabel: nowInfo.dayDateLabel,
        checkedIn: false,
        checkInTime: null,
        status: null,
        shift5EndTime: '17:30',
        isShift5Ended,
        isPastLateThreshold: deadline.isPastLateThreshold,
        atLateDeadlineLabel: deadline.deadlineLabel,
        isCompensationMode,
        atSelfScannedToday,
      };
    }

    const attRows = await db.query<{
      id: number;
      check_in_at: string;
      status: string;
      note: string | null;
    }>(
      'SELECT id, check_in_at, status, note FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
      [member.id, nowInfo.isoDate]
    );
    const att = attRows[0];

    return {
      adminUsername,
      activeHolderName,
      memberId: member.id,
      memberName: activeHolderName || member.name,
      memberCode: member.code,
      todayDate: nowInfo.isoDate,
      todayLabel: nowInfo.dayDateLabel,
      checkedIn: Boolean(att),
      checkInTime: att ? formatTimeInTz(att.check_in_at) : null,
      status: att ? (att.status === 'late' ? 'late' : 'on_time') : null,
      shift5EndTime: '17:30',
      isShift5Ended,
      isPastLateThreshold: deadline.isPastLateThreshold,
      atLateDeadlineLabel: deadline.deadlineLabel,
      isCompensationMode,
      atSelfScannedToday,
    };
  },

  async recordAdminSelfAttendance(
    adminId: number,
    holderName: string,
    location?: AttendanceLocation | null
  ) {
    const db = getDb();
    const cleanHolderName = holderName.trim().replace(/\s+/g, ' ').slice(0, 80);
    const nowInfo = getNowInAppTz();
    const isShift5Ended = nowInfo.minutesSinceMidnight >= AT_SHIFT_5_END_MINUTES;

    const { adminUsername, member } = await this.findLinkedMemberForAdmin(adminId, true);
    if (!member) {
      throw new Error('MEMBER_CREATE_FAILED');
    }
    if (!member.isActive) {
      await this.setMemberActive(member.id, true);
    }

    // Update linked AT member name for active display while before Shift 5 end
    const activeMemberName = isShift5Ended ? adminUsername : cleanHolderName;
    if (member.name !== activeMemberName) {
      await db.execute('UPDATE members SET name = ? WHERE id = ?', [activeMemberName, member.id]);
    }

    const result = await this.recordAttendanceForMember(
      {
        id: member.id,
        name: cleanHolderName,
        code: member.code,
        isActive: true,
      },
      'qr',
      `${AT_HOLDER_NOTE_PREFIX}${cleanHolderName}`,
      location
    );

    if (!isShift5Ended) {
      await Promise.all([
        systemRepository.upsertSetting('at_holder_name', cleanHolderName),
        systemRepository.upsertSetting('at_holder_date', nowInfo.isoDate),
      ]);
    } else {
      await Promise.all([
        systemRepository.upsertSetting('at_holder_name', ''),
        systemRepository.upsertSetting('at_holder_date', ''),
      ]);
    }

    return result;
  },

  /**
   * Checks daily AT login state WITHOUT auto-marking AT as present.
   * When past the late threshold (and AT has not self-scanned QR yet), activates
   * compensation mode so regular assistants can open Layar QR and receive tolerance
   * while the AT remains marked absent until they personally scan QR via the assistant app.
   */
  async ensureAutoAdminSelfAttendance(adminId: number): Promise<{
    autoCheckedIn: boolean;
    status: {
      adminUsername: string;
      activeHolderName: string | null;
      memberId: number | null;
      memberName: string;
      memberCode: string;
      todayDate: string;
      todayLabel: string;
      checkedIn: boolean;
      checkInTime: string | null;
      status: 'on_time' | 'late' | null;
      shift5EndTime: string;
      isShift5Ended: boolean;
      isPastLateThreshold: boolean;
      atLateDeadlineLabel: string;
      isCompensationMode: boolean;
      atSelfScannedToday: boolean;
    };
    atLateTriggered: boolean;
  }> {
    const nowInfo = getNowInAppTz();
    const deadline = await this.getTodayAtLateDeadline();
    const current = await this.getAdminSelfAttendanceStatus(adminId);

    if (deadline.isHolidayOrClosed || deadline.isShift5Ended || current.atSelfScannedToday) {
      return {
        autoCheckedIn: false,
        status: current,
        atLateTriggered: false,
      };
    }

    if (deadline.isPastLateThreshold) {
      await Promise.all([
        systemRepository.upsertSetting('at_control_mode', 'compensation'),
        systemRepository.upsertSetting('at_control_date', nowInfo.isoDate),
      ]);
      const { aslabScheduleRepository } = await import('./aslabScheduleRepository.js');
      await aslabScheduleRepository.createOrSyncAtLateEvent({
        date: nowInfo.isoDate,
        atHolderName: current.activeHolderName || 'AT Belum Hadir',
        checkInMinutes: nowInfo.minutesSinceMidnight,
        atMemberId: current.memberId,
      });
      const updated = await this.getAdminSelfAttendanceStatus(adminId);
      return {
        autoCheckedIn: false,
        status: updated,
        atLateTriggered: true,
      };
    }

    return {
      autoCheckedIn: false,
      status: current,
      atLateTriggered: false,
    };
  },

  /**
   * Called right after a member successfully scans the dynamic QR code via the assistant app.
   * If the scanning member is an AT while compensation mode is active (or past the late threshold
   * before AT has self-scanned), they reclaim admin control and clear compensation mode.
   */
  async reclaimAtControlOnQrScan(member: {
    id: number;
    name: string;
    code: string;
  }): Promise<boolean> {
    const db = getDb();
    const nowInfo = getNowInAppTz();
    const [settingsMap, deadline] = await Promise.all([
      systemRepository.getSettingsMap(),
      this.getTodayAtLateDeadline(),
    ]);

    const isCompensationActive =
      settingsMap['at_control_mode'] === 'compensation' &&
      settingsMap['at_control_date'] === nowInfo.isoDate;
    const pendingAtMemberId = Number(settingsMap['at_control_pending_member_id'] || 0);
    const alreadySelfScanned = settingsMap['at_self_scanned_date'] === nowInfo.isoDate;

    if (alreadySelfScanned && !isCompensationActive) {
      return false;
    }

    // Check whether this scanning member is an AT (by code, pending AT ID, or today's schedule role)
    let isAtMember =
      member.code.toUpperCase() === 'AT' ||
      (pendingAtMemberId > 0 && pendingAtMemberId === member.id);

    if (!isAtMember) {
      const schedRows = await db.query<{ id: number }>(
        `SELECT id FROM aslab_schedules
         WHERE member_id = ? AND day_key = ? AND UPPER(COALESCE(default_role, '')) = 'AT'
         LIMIT 1`,
        [member.id, nowInfo.weekdayKey]
      );
      if (schedRows.length > 0) isAtMember = true;
    }

    if (!isAtMember) {
      return false;
    }

    if (!isCompensationActive && !deadline.isPastLateThreshold) {
      // On-time AT self-scan still records that AT personally checked in via QR
      await systemRepository.upsertSetting('at_self_scanned_date', nowInfo.isoDate);
      return false;
    }

    await Promise.all([
      systemRepository.upsertSetting('at_control_mode', 'active'),
      systemRepository.upsertSetting('at_control_date', nowInfo.isoDate),
      systemRepository.upsertSetting('at_control_pending_member_id', ''),
      systemRepository.upsertSetting('at_self_scanned_date', nowInfo.isoDate),
      systemRepository.upsertSetting('at_holder_name', member.name),
      systemRepository.upsertSetting('at_holder_date', nowInfo.isoDate),
    ]);

    const { aslabScheduleRepository } = await import('./aslabScheduleRepository.js');
    await aslabScheduleRepository.updateEventHolderName(nowInfo.isoDate, member.name);
    return true;
  },

  /**
   * Renames today's active AT holder without altering the already-recorded check-in timestamp or status.
   */
  async updateAtHolderName(adminId: number, holderName: string) {
    const db = getDb();
    const cleanHolderName = holderName.trim().replace(/\s+/g, ' ').slice(0, 80);
    const nowInfo = getNowInAppTz();
    const isShift5Ended = nowInfo.minutesSinceMidnight >= AT_SHIFT_5_END_MINUTES;

    const { adminUsername, member } = await this.findLinkedMemberForAdmin(adminId, true);
    if (member) {
      const displayTarget = isShift5Ended ? adminUsername : cleanHolderName;
      await db.execute('UPDATE members SET name = ? WHERE id = ?', [displayTarget, member.id]);
      // Update today's attendance note with the actual AT holder name
      const attRows = await db.query<{ id: number }>(
        'SELECT id FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
        [member.id, nowInfo.isoDate]
      );
      if (attRows.length > 0) {
        await db.execute('UPDATE attendances SET note = ? WHERE id = ?', [
          `${AT_HOLDER_NOTE_PREFIX}${cleanHolderName}`,
          attRows[0].id,
        ]);
      }
    }

    if (!isShift5Ended) {
      await Promise.all([
        systemRepository.upsertSetting('at_holder_name', cleanHolderName),
        systemRepository.upsertSetting('at_holder_date', nowInfo.isoDate),
      ]);
    }

    const { aslabScheduleRepository } = await import('./aslabScheduleRepository.js');
    await aslabScheduleRepository.updateEventHolderName(nowInfo.isoDate, cleanHolderName);

    return this.getAdminSelfAttendanceStatus(adminId);
  },

  async createManualAttendance(input: {
    memberId: number;
    date: string;
    checkInTime: string;
    checkOutTime: string | null;
    status: 'on_time' | 'late';
    note: string;
  }): Promise<AttendanceListRow> {
    const db = getDb();
    const memberRows = await db.query<{ id: number; name: string; code: string }>(
      'SELECT id, name, code FROM members WHERE id = ? LIMIT 1',
      [input.memberId]
    );
    if (memberRows.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }

    const inMin = parseMinutes(input.checkInTime, 0);
    if (input.checkOutTime) {
      const outMin = parseMinutes(input.checkOutTime, 0);
      if (outMin < inMin) {
        throw new Error('INVALID_TIME_RANGE');
      }
    }

    const existing = await db.query<{ id: number }>(
      'SELECT id FROM attendances WHERE member_id = ? AND date = ? LIMIT 1',
      [input.memberId, input.date]
    );
    if (existing.length > 0) {
      throw new Error('ATTENDANCE_ALREADY_EXISTS');
    }

    const checkInAt = buildIsoInTz(input.date, input.checkInTime);
    const checkOutAt = input.checkOutTime ? buildIsoInTz(input.date, input.checkOutTime) : null;

    const sql =
      db.dialect === 'postgres'
        ? `INSERT INTO attendances (member_id, date, check_in_at, check_out_at, status, source, note)
           VALUES (?, ?, ?, ?, ?, 'manual', ?) RETURNING id`
        : `INSERT INTO attendances (member_id, date, check_in_at, check_out_at, status, source, note)
           VALUES (?, ?, ?, ?, ?, 'manual', ?)`;
    const res = await db.execute(sql, [
      input.memberId,
      input.date,
      checkInAt,
      checkOutAt,
      input.status,
      input.note,
    ]);

    const insertedId = res.lastInsertId
      ? Number(res.lastInsertId)
      : Number(
          (
            await db.query<{ id: number }>(
              'SELECT id FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
              [input.memberId, input.date]
            )
          )[0]?.id ?? 0
        );

    const rows = await db.query<{
      id: number;
      member_id: number;
      member_name: string;
      member_code: string;
      date: string;
      check_in_at: string;
      check_out_at: string | null;
      status: string;
      source: string;
      note: string | null;
      location_lat: number | string | null;
      location_lng: number | string | null;
      location_accuracy: number | string | null;
      location_captured_at: string | null;
    }>(
      `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
              a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note,
              a.location_lat, a.location_lng, a.location_accuracy, a.location_captured_at
       FROM attendances a
       INNER JOIN members m ON m.id = a.member_id
       WHERE a.id = ? LIMIT 1`,
      [insertedId]
    );

    return mapAttendanceRow(rows[0]);
  },

  async updateAttendanceCorrection(
    attendanceId: number,
    input: {
      checkInTime: string;
      checkOutTime: string | null;
      status: 'on_time' | 'late';
      note: string;
    }
  ): Promise<AttendanceListRow> {
    const db = getDb();
    const existingRows = await db.query<{ id: number; date: string }>(
      'SELECT id, date FROM attendances WHERE id = ? LIMIT 1',
      [attendanceId]
    );
    if (existingRows.length === 0) {
      throw new Error('ATTENDANCE_NOT_FOUND');
    }

    const inMin = parseMinutes(input.checkInTime, 0);
    if (input.checkOutTime) {
      const outMin = parseMinutes(input.checkOutTime, 0);
      if (outMin < inMin) {
        throw new Error('INVALID_TIME_RANGE');
      }
    }

    const rowDate = existingRows[0].date;
    const checkInAt = buildIsoInTz(rowDate, input.checkInTime);
    const checkOutAt = input.checkOutTime ? buildIsoInTz(rowDate, input.checkOutTime) : null;

    await db.execute(
      `UPDATE attendances
       SET check_in_at = ?, check_out_at = ?, status = ?, source = 'manual', note = ?
       WHERE id = ?`,
      [checkInAt, checkOutAt, input.status, input.note, attendanceId]
    );

    const rows = await db.query<{
      id: number;
      member_id: number;
      member_name: string;
      member_code: string;
      date: string;
      check_in_at: string;
      check_out_at: string | null;
      status: string;
      source: string;
      note: string | null;
      location_lat: number | string | null;
      location_lng: number | string | null;
      location_accuracy: number | string | null;
      location_captured_at: string | null;
    }>(
      `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
              a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note,
              a.location_lat, a.location_lng, a.location_accuracy, a.location_captured_at
       FROM attendances a
       INNER JOIN members m ON m.id = a.member_id
       WHERE a.id = ? LIMIT 1`,
      [attendanceId]
    );

    return mapAttendanceRow(rows[0]);
  },

  async deleteAttendance(attendanceId: number): Promise<void> {
    const db = getDb();
    const existing = await db.query<{ id: number }>(
      'SELECT id FROM attendances WHERE id = ? LIMIT 1',
      [attendanceId]
    );
    if (existing.length === 0) {
      throw new Error('ATTENDANCE_NOT_FOUND');
    }
    await db.execute('DELETE FROM attendances WHERE id = ?', [attendanceId]);
  },

  async getOperationalSettings(): Promise<OperationalSettings> {
    const map = await systemRepository.getSettingsMap();
    return {
      organizationName: map['organization_name'] || 'Open Attendance',
      organizationLogo: map['organization_logo'] || '',
      workStartTime: map['work_start_time'] || '08:00',
      workEndTime: map['work_end_time'] || '17:00',
      lateToleranceMinutes: Math.max(0, Number(map['late_tolerance_minutes'] ?? 15) || 0),
      allowMultipleShifts: map['allow_multiple_shifts'] === 'true',
      enforceTimeWindow: map['enforce_time_window'] === 'true',
      checkInCutoffTime: map['check_in_cutoff_time'] || '12:00',
    };
  },

  async updateOperationalSettings(input: OperationalSettings): Promise<OperationalSettings> {
    await Promise.all([
      systemRepository.upsertSetting('organization_name', input.organizationName),
      systemRepository.upsertSetting('organization_logo', input.organizationLogo),
      systemRepository.upsertSetting('work_start_time', input.workStartTime),
      systemRepository.upsertSetting('work_end_time', input.workEndTime),
      systemRepository.upsertSetting(
        'late_tolerance_minutes',
        String(Math.round(input.lateToleranceMinutes))
      ),
      systemRepository.upsertSetting(
        'allow_multiple_shifts',
        input.allowMultipleShifts ? 'true' : 'false'
      ),
      systemRepository.upsertSetting(
        'enforce_time_window',
        input.enforceTimeWindow ? 'true' : 'false'
      ),
      systemRepository.upsertSetting('check_in_cutoff_time', input.checkInCutoffTime),
    ]);

    // Sync shared fields with schedule_sop_config if already saved
    const rawSop = await systemRepository.getSetting('schedule_sop_config');
    if (rawSop) {
      try {
        const parsed = JSON.parse(rawSop) as {
          schedule?: Record<string, unknown>;
          sopRules?: unknown[];
        };
        if (parsed && typeof parsed === 'object') {
          parsed.schedule = {
            ...(parsed.schedule || {}),
            workStartTime: input.workStartTime,
            closeTime: input.workEndTime,
            lateToleranceMinutes: Math.round(input.lateToleranceMinutes),
          };
          await systemRepository.upsertSetting('schedule_sop_config', JSON.stringify(parsed));
        }
      } catch {
        // Ignore malformed schedule_sop_config
      }
    }

    return input;
  },

  async getReportSummary(opts: {
    period: 'daily' | 'monthly';
    date?: string;
    month?: string;
  }): Promise<ReportSummary> {
    const db = getDb();
    const nowInfo = getNowInAppTz();
    const period = opts.period === 'monthly' ? 'monthly' : 'daily';

    const targetKey =
      period === 'daily'
        ? /^\d{4}-\d{2}-\d{2}$/.test(opts.date || '')
          ? (opts.date as string)
          : nowInfo.isoDate
        : /^\d{4}-\d{2}$/.test(opts.month || '')
          ? (opts.month as string)
          : nowInfo.isoDate.slice(0, 7);

    const periodLabel =
      period === 'daily'
        ? formatDayDateFromIso(targetKey)
        : new Date(`${targetKey}-01T12:00:00Z`).toLocaleDateString('id-ID', {
            timeZone: 'UTC',
            month: 'long',
            year: 'numeric',
          });

    const members = await db.query<{
      id: number;
      name: string;
      code: string;
      is_active: number | boolean;
    }>('SELECT id, name, code, is_active FROM members ORDER BY name ASC');

    const attendances =
      period === 'daily'
        ? await db.query<{
            member_id: number;
            date: string;
            check_in_at: string;
            check_out_at: string | null;
            status: string;
            source: string;
          }>(
            'SELECT member_id, date, check_in_at, check_out_at, status, source FROM attendances WHERE date = ? ORDER BY id ASC',
            [targetKey]
          )
        : await db.query<{
            member_id: number;
            date: string;
            check_in_at: string;
            check_out_at: string | null;
            status: string;
            source: string;
          }>(
            'SELECT member_id, date, check_in_at, check_out_at, status, source FROM attendances WHERE date LIKE ? ORDER BY id ASC',
            [`${targetKey}-%`]
          );

    const byMember = new Map<
      number,
      {
        dates: Set<string>;
        onTimeDays: number;
        lateDays: number;
        manualCount: number;
        workMinutes: number;
        lastCheckIn: string;
        lastCheckOut: string;
        lastStatus: 'on_time' | 'late' | 'absent';
      }
    >();

    for (const row of attendances) {
      const mid = Number(row.member_id);
      let entry = byMember.get(mid);
      if (!entry) {
        entry = {
          dates: new Set<string>(),
          onTimeDays: 0,
          lateDays: 0,
          manualCount: 0,
          workMinutes: 0,
          lastCheckIn: '—',
          lastCheckOut: '—',
          lastStatus: 'absent',
        };
        byMember.set(mid, entry);
      }

      entry.dates.add(row.date);
      if (row.status === 'late') {
        entry.lateDays += 1;
        entry.lastStatus = 'late';
      } else {
        entry.onTimeDays += 1;
        entry.lastStatus = 'on_time';
      }
      if (row.source === 'manual') {
        entry.manualCount += 1;
      }
      entry.lastCheckIn = formatTimeInTz(row.check_in_at);
      entry.lastCheckOut = formatTimeInTz(row.check_out_at);

      if (row.check_in_at && row.check_out_at) {
        const diffMin = Math.round(
          (new Date(row.check_out_at).getTime() - new Date(row.check_in_at).getTime()) / 60000
        );
        if (Number.isFinite(diffMin) && diffMin > 0) {
          entry.workMinutes += diffMin;
        }
      }
    }

    let totalPresent = 0;
    let totalOnTime = 0;
    let totalLate = 0;
    let totalManual = 0;
    let totalWorkMinutes = 0;
    let activeMembers = 0;

    const items: ReportMemberRow[] = members.map((m) => {
      const isActive = Boolean(m.is_active);
      if (isActive) activeMembers += 1;
      const stats = byMember.get(Number(m.id));
      const presentDays = stats ? stats.dates.size : 0;
      const onTimeDays = stats ? stats.onTimeDays : 0;
      const lateDays = stats ? stats.lateDays : 0;
      const manualCount = stats ? stats.manualCount : 0;
      const workMinutes = stats ? stats.workMinutes : 0;

      totalPresent += presentDays;
      totalOnTime += onTimeDays;
      totalLate += lateDays;
      totalManual += manualCount;
      totalWorkMinutes += workMinutes;

      return {
        memberId: Number(m.id),
        name: m.name,
        code: m.code,
        isActive,
        presentDays,
        onTimeDays,
        lateDays,
        manualCount,
        workMinutes,
        lastCheckIn: stats?.lastCheckIn || '—',
        lastCheckOut: stats?.lastCheckOut || '—',
        lastStatus: stats?.lastStatus || 'absent',
      };
    });

    return {
      period,
      targetKey,
      periodLabel,
      totals: {
        totalMembers: members.length,
        activeMembers,
        totalPresent,
        totalOnTime,
        totalLate,
        totalManual,
        totalWorkMinutes,
      },
      items,
    };
  },
};
