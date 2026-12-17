import { env } from '../config/env.js';
import { isPinAlreadyUsed, pinAdapter } from '../credentials/pin.js';
import { isRfidAlreadyUsed, normalizeRfidUid, rfidAdapter } from '../credentials/rfid.js';
import type { IdentifiedMember } from '../credentials/types.js';
import { getDb } from '../db/connection.js';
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

function mapAttendanceRow(r: {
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
}): AttendanceListRow {
  return {
    id: Number(r.id),
    memberId: Number(r.member_id),
    memberName: r.member_name,
    memberCode: r.member_code,
    date: r.date,
    dayDateLabel: formatDayDateFromIso(r.date),
    checkInAt: r.check_in_at,
    checkOutAt: r.check_out_at,
    checkInTime: formatTimeInTz(r.check_in_at),
    checkOutTime: formatTimeInTz(r.check_out_at),
    status: r.status === 'late' ? 'late' : 'on_time',
    source: r.source,
    note: r.note,
  };
}

export const attendanceRepository = {
  async seedInitialDemoDataIfEmpty(): Promise<void> {
    const db = getDb();
    const countRows = await db.query<{ total: number | string }>(
      'SELECT COUNT(*) AS total FROM members'
    );
    if (Number(countRows[0]?.total ?? 0) > 0) return;

    const demoMembers: Array<[string, string, string]> = [
      ['Budi Santoso', 'EMP-001', '1111'],
      ['Siti Rahmawati', 'EMP-002', '2222'],
      ['Andi Wijaya', 'EMP-003', '3333'],
      ['Dewi Lestari', 'EMP-004', '4444'],
      ['Raka Pratama', 'EMP-005', '1005'],
      ['Nadia Putri', 'EMP-006', '1006'],
      ['Fajar Nugroho', 'EMP-007', '1007'],
      ['Rina Kusuma', 'EMP-008', '1008'],
      ['Dimas Saputra', 'EMP-009', '1009'],
      ['Tari Melati', 'EMP-010', '1010'],
      ['Ilham Hakim', 'EMP-011', '1011'],
      ['Maya Anggraini', 'EMP-012', '1012'],
      ['Bagas Permana', 'EMP-013', '1013'],
      ['Citra Kirana', 'EMP-014', '1014'],
    ];

    const activeFlag = db.dialect === 'postgres' ? true : 1;
    const insertedIds: number[] = [];

    for (const [name, code, pin] of demoMembers) {
      const insertSql =
        db.dialect === 'postgres'
          ? 'INSERT INTO members (name, code, is_active) VALUES (?, ?, ?) RETURNING id'
          : 'INSERT INTO members (name, code, is_active) VALUES (?, ?, ?)';
      const res = await db.execute(insertSql, [name, code, activeFlag]);
      const idRow = res.lastInsertId
        ? res.lastInsertId
        : (await db.query<{ id: number }>('SELECT id FROM members WHERE code = ? LIMIT 1', [code]))[0]?.id;
      if (idRow) {
        insertedIds.push(Number(idRow));
        await pinAdapter.enroll(Number(idRow), pin);
      }
    }

    // Seed 12 attendance history rows across recent days so pagination (>10) works immediately
    const now = new Date();
    const todayInfo = getNowInAppTz(now);
    const yesterdayInfo = getNowInAppTz(new Date(now.getTime() - 86_400_000));
    const twoDaysAgoInfo = getNowInAppTz(new Date(now.getTime() - 2 * 86_400_000));

    const sampleLogs: Array<{
      idx: number;
      isoDate: string;
      inUtc: string;
      outUtc: string | null;
      status: 'on_time' | 'late';
    }> = [
      { idx: 4, isoDate: twoDaysAgoInfo.isoDate, inUtc: `${twoDaysAgoInfo.isoDate}T00:52:00.000Z`, outUtc: `${twoDaysAgoInfo.isoDate}T10:03:00.000Z`, status: 'on_time' },
      { idx: 5, isoDate: twoDaysAgoInfo.isoDate, inUtc: `${twoDaysAgoInfo.isoDate}T01:21:00.000Z`, outUtc: `${twoDaysAgoInfo.isoDate}T10:15:00.000Z`, status: 'late' },
      { idx: 6, isoDate: twoDaysAgoInfo.isoDate, inUtc: `${twoDaysAgoInfo.isoDate}T00:48:00.000Z`, outUtc: `${twoDaysAgoInfo.isoDate}T10:01:00.000Z`, status: 'on_time' },
      { idx: 7, isoDate: twoDaysAgoInfo.isoDate, inUtc: `${twoDaysAgoInfo.isoDate}T00:58:00.000Z`, outUtc: `${twoDaysAgoInfo.isoDate}T10:05:00.000Z`, status: 'on_time' },
      { idx: 8, isoDate: yesterdayInfo.isoDate, inUtc: `${yesterdayInfo.isoDate}T00:50:00.000Z`, outUtc: `${yesterdayInfo.isoDate}T10:00:00.000Z`, status: 'on_time' },
      { idx: 9, isoDate: yesterdayInfo.isoDate, inUtc: `${yesterdayInfo.isoDate}T01:25:00.000Z`, outUtc: `${yesterdayInfo.isoDate}T10:12:00.000Z`, status: 'late' },
      { idx: 10, isoDate: yesterdayInfo.isoDate, inUtc: `${yesterdayInfo.isoDate}T00:55:00.000Z`, outUtc: `${yesterdayInfo.isoDate}T10:04:00.000Z`, status: 'on_time' },
      { idx: 11, isoDate: yesterdayInfo.isoDate, inUtc: `${yesterdayInfo.isoDate}T00:59:00.000Z`, outUtc: `${yesterdayInfo.isoDate}T10:08:00.000Z`, status: 'on_time' },
      { idx: 3, isoDate: todayInfo.isoDate, inUtc: `${todayInfo.isoDate}T00:51:00.000Z`, outUtc: null, status: 'on_time' },
      { idx: 2, isoDate: todayInfo.isoDate, inUtc: `${todayInfo.isoDate}T01:27:00.000Z`, outUtc: null, status: 'late' },
      { idx: 1, isoDate: todayInfo.isoDate, inUtc: `${todayInfo.isoDate}T01:02:00.000Z`, outUtc: null, status: 'on_time' },
      { idx: 12, isoDate: todayInfo.isoDate, inUtc: `${todayInfo.isoDate}T00:56:00.000Z`, outUtc: null, status: 'on_time' },
    ];

    for (const log of sampleLogs) {
      const memberId = insertedIds[log.idx];
      if (!memberId) continue;
      await db.execute(
        `INSERT INTO attendances (member_id, date, check_in_at, check_out_at, status, source)
         VALUES (?, ?, ?, ?, ?, 'kiosk')`,
        [memberId, log.isoDate, log.inUtc, log.outUtc, log.status]
      );
    }
  },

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
    code: string;
    pin: string;
    rfidUid?: string;
  }): Promise<MemberListRow> {
    const db = getDb();
    const existingCode = await db.query<{ id: number }>(
      'SELECT id FROM members WHERE LOWER(code) = LOWER(?) LIMIT 1',
      [input.code]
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
    const result = await db.execute(sql, [input.name, input.code, cleanRfid, activeVal]);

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
      [result.lastInsertId || input.code]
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

    await db.execute('DELETE FROM credentials WHERE member_id = ?', [memberId]);
    await db.execute('DELETE FROM attendances WHERE member_id = ?', [memberId]);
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
    if (status === 'on_time' || status === 'late') {
      conditions.push('a.status = ?');
      params.push(status);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
      conditions.push('a.date = ?');
      params.push(dateFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRows = await db.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total
       FROM attendances a
       INNER JOIN members m ON m.id = a.member_id
       ${whereClause}`,
      params
    );
    const total = Number(countRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const maxRows = await db.query<{ latest_id: number | string | null }>(
      'SELECT MAX(id) AS latest_id FROM attendances'
    );
    const latestId = Number(maxRows[0]?.latest_id ?? 0);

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
    }>(
      `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
              a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note
       FROM attendances a
       INNER JOIN members m ON m.id = a.member_id
       ${whereClause}
       ORDER BY a.id DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    return {
      items: rows.map(mapAttendanceRow),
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

    const [activeMembersRows, todayRows, maxAttendanceRows, maxMemberRows, recentRows] =
      await Promise.all([
        db.query<{ total: number | string }>(
          'SELECT COUNT(*) AS total FROM members WHERE is_active = ?',
          [activeVal]
        ),
        db.query<{ status: string }>(
          'SELECT status FROM attendances WHERE date = ?',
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
           ORDER BY a.id DESC
           LIMIT 5`
        ),
      ]);

    const totalActiveMembers = Number(activeMembersRows[0]?.total ?? 0);
    const presentToday = todayRows.length;
    const lateToday = todayRows.filter((r) => r.status === 'late').length;

    return {
      todayDate: nowInfo.isoDate,
      todayLabel: nowInfo.dayDateLabel,
      presentToday,
      notYetPresent: Math.max(0, totalActiveMembers - presentToday),
      lateToday,
      totalActiveMembers,
      latestAttendanceId: Number(maxAttendanceRows[0]?.latest_id ?? 0),
      latestMemberId: Number(maxMemberRows[0]?.latest_id ?? 0),
      recent: recentRows.map(mapAttendanceRow),
    };
  },

  async recordAttendanceForMember(
    identified: IdentifiedMember,
    source: 'kiosk' | 'rfid' | 'qr',
    note?: string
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
            const isActiveDay = sch.activeDays ? Boolean(sch.activeDays[nowInfo.weekdayKey]) : true;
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
      const status: 'on_time' | 'late' =
        nowInfo.minutesSinceMidnight <= deadlineMin ? 'on_time' : 'late';

      const insertSql =
        db.dialect === 'postgres'
          ? `INSERT INTO attendances (member_id, date, check_in_at, status, source, note)
             VALUES (?, ?, ?, ?, ?, ?) RETURNING id`
          : `INSERT INTO attendances (member_id, date, check_in_at, status, source, note)
             VALUES (?, ?, ?, ?, ?, ?)`;
      const result = await db.execute(insertSql, [
        identified.id,
        nowInfo.isoDate,
        nowIso,
        status,
        source,
        note || null,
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

  async recordMemberQrAttendance(memberId: number) {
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
      'Scan QR Dinamis (Perangkat Terverifikasi)'
    );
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
    }>(
      `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
              a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note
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
    }>(
      `SELECT a.id, a.member_id, m.name AS member_name, m.code AS member_code,
              a.date, a.check_in_at, a.check_out_at, a.status, a.source, a.note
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
