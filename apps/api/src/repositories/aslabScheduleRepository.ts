import { env } from '../config/env.js';
import { getDb } from '../db/connection.js';
import { pushService } from '../services/pushService.js';
import {
  DAY_LABEL_MAP,
  SHIFT_DEFAULT_TIMES,
  type DayKey,
  type ParsedScheduleSlot,
  type ScheduleRole,
} from '../services/scheduleImportService.js';
import { aslabRepository } from './aslabRepository.js';
import { systemRepository } from './systemRepository.js';

export const AT_LATE_NOTE_PREFIX = 'Toleransi AT Terlambat';

function normalizeScheduleRole(raw: unknown): ScheduleRole {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'PJ' || upper === 'PJL' || upper === 'PENILAI') return upper;
  return 'PENILAI';
}

export interface StoredScheduleSlot {
  id: number;
  memberId: number;
  memberName: string;
  username: string;
  dayKey: DayKey;
  dayLabel: string;
  shiftNumber: number;
  timeRange: string;
  labName: string;
  courseInfo: string;
  assistantName: string;
  defaultRole: ScheduleRole;
}

export interface AtLateConfirmationItem {
  memberId: number;
  memberName: string;
  username: string;
  status: 'pending' | 'confirmed' | 'expired' | 'revoked';
  shiftNumbers: number[];
  confirmedAt: string | null;
  confirmedTimeLabel: string | null;
}

export interface AtLateTodayOverview {
  hasEvent: boolean;
  date: string;
  triggeredAt: string | null;
  triggeredTimeLabel: string | null;
  expiresAt: string | null;
  expiresTimeLabel: string | null;
  graceMinutes: number;
  isExpired: boolean;
  remainingSeconds: number;
  atHolderName: string;
  affectedShifts: number[];
  items: AtLateConfirmationItem[];
  counts: {
    total: number;
    pending: number;
    confirmed: number;
    expired: number;
    revoked: number;
  };
}

export interface AtLateUserStatus {
  applicable: boolean;
  date: string;
  status: 'none' | 'pending' | 'confirmed' | 'expired' | 'revoked';
  triggeredAt: string | null;
  triggeredTimeLabel: string | null;
  expiresAt: string | null;
  expiresTimeLabel: string | null;
  remainingSeconds: number;
  graceMinutes: number;
  shiftNumbers: number[];
  confirmedTimeLabel: string | null;
  atHolderName: string;
  label: string | null;
}

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

function getTzNowInfo(now = new Date()): {
  isoDate: string;
  weekdayKey: string;
  timeLabel: string;
  minutesSinceMidnight: number;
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
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  const [y, m, d] = isoDate.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
  return {
    isoDate,
    weekdayKey: WEEKDAY_KEYS[dow] || 'mon',
    timeLabel: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

function formatTimeTz(iso: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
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

function parseShiftArray(raw: string | null | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5)
      .sort((a, b) => a - b);
  } catch {
    return [];
  }
}

const IMPORT_LOCK_SETTING_KEY = 'schedules_imported_from_excel';

async function loadProtectedAdminIdentifiers(): Promise<{
  adminUsernamesLower: Set<string>;
  protectedMemberIds: Set<number>;
}> {
  const db = getDb();
  const adminUsernamesLower = new Set<string>();
  const protectedMemberIds = new Set<number>();

  try {
    const adminRows = await db.query<{ id: number; username: string }>(
      'SELECT id, username FROM admins'
    );
    for (const a of adminRows) {
      const uname = String(a.username || '').trim().toLowerCase();
      if (uname) adminUsernamesLower.add(uname);
    }
  } catch {
    // ignore
  }

  try {
    const holderName = ((await systemRepository.getSetting('at_holder_name')) || '')
      .trim()
      .toLowerCase();
    if (holderName) adminUsernamesLower.add(holderName);
  } catch {
    // ignore
  }

  const memberRows = await db.query<{
    id: number;
    name: string;
    code: string;
    username: string | null;
    class_or_dept: string | null;
  }>(
    `SELECT m.id, m.name, m.code, ma.username, ma.class_or_dept
     FROM members m
     LEFT JOIN member_accounts ma ON ma.member_id = m.id`
  );
  for (const m of memberRows) {
    const codeUpper = String(m.code || '').trim().toUpperCase();
    const dept = String(m.class_or_dept || '').trim().toLowerCase();
    const uname = String(m.username || '').trim().toLowerCase();
    const mName = String(m.name || '').trim().toLowerCase();
    if (
      codeUpper === 'AT' ||
      codeUpper.startsWith('AT-') ||
      dept === 'asisten tetap (at)' ||
      (uname && adminUsernamesLower.has(uname)) ||
      (mName && adminUsernamesLower.has(mName))
    ) {
      protectedMemberIds.add(Number(m.id));
    }
  }

  return { adminUsernamesLower, protectedMemberIds };
}

async function getGraceMinutesSetting(): Promise<number> {
  const raw = await systemRepository.getSetting('aslab_settings');
  if (!raw) return 10;
  try {
    const parsed = JSON.parse(raw) as { lateLimitMinutes?: unknown; atLateGraceMinutes?: unknown };
    const candidate = parsed?.lateLimitMinutes ?? parsed?.atLateGraceMinutes;
    const n = Number(candidate);
    if (Number.isFinite(n) && n >= 1 && n <= 120) return Math.floor(n);
    return 10;
  } catch {
    return 10;
  }
}

export const aslabScheduleRepository = {
  async getAllSchedules(): Promise<{
    slots: StoredScheduleSlot[];
    assistants: Array<{ memberId: number; name: string; username: string; slotCount: number; days: DayKey[] }>;
    todayDayKey: string;
    todayScheduledCount: number;
    importLocked: boolean;
  }> {
    const db = getDb();
    const rows = await db.query<{
      id: number;
      member_id: number;
      member_name: string;
      username: string | null;
      day_key: string;
      shift_number: number;
      time_range: string;
      lab_name: string;
      course_info: string;
      assistant_name: string;
      default_role: string | null;
    }>(
      `SELECT s.id, s.member_id, m.name AS member_name, ma.username,
              s.day_key, s.shift_number, s.time_range, s.lab_name, s.course_info, s.assistant_name,
              s.default_role
       FROM aslab_schedules s
       INNER JOIN members m ON m.id = s.member_id
       LEFT JOIN member_accounts ma ON ma.member_id = m.id
       ORDER BY s.shift_number ASC, s.assistant_name ASC`
    );

    const dayOrder: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const slots: StoredScheduleSlot[] = rows
      .filter((r): r is typeof r & { day_key: DayKey } => dayOrder.includes(r.day_key as DayKey))
      .map((r) => ({
        id: Number(r.id),
        memberId: Number(r.member_id),
        memberName: r.member_name,
        username: r.username || '',
        dayKey: r.day_key as DayKey,
        dayLabel: DAY_LABEL_MAP[r.day_key as DayKey] || r.day_key,
        shiftNumber: Number(r.shift_number),
        timeRange: r.time_range || SHIFT_DEFAULT_TIMES[Number(r.shift_number)]?.timeRange || '',
        labName: r.lab_name || '',
        courseInfo: r.course_info || '',
        assistantName: r.assistant_name || r.member_name,
        defaultRole: normalizeScheduleRole(r.default_role),
      }))
      .sort((a, b) => {
        const dDiff = dayOrder.indexOf(a.dayKey) - dayOrder.indexOf(b.dayKey);
        if (dDiff !== 0) return dDiff;
        if (a.shiftNumber !== b.shiftNumber) return a.shiftNumber - b.shiftNumber;
        return a.memberName.localeCompare(b.memberName, 'id');
      });

    const map = new Map<
      number,
      { memberId: number; name: string; username: string; slotCount: number; days: DayKey[] }
    >();
    for (const s of slots) {
      let item = map.get(s.memberId);
      if (!item) {
        item = {
          memberId: s.memberId,
          name: s.memberName,
          username: s.username,
          slotCount: 0,
          days: [],
        };
        map.set(s.memberId, item);
      }
      item.slotCount += 1;
      if (!item.days.includes(s.dayKey)) {
        item.days.push(s.dayKey);
      }
    }

    const assistants = Array.from(map.values())
      .map((a) => ({
        ...a,
        days: a.days.sort((x, y) => dayOrder.indexOf(x) - dayOrder.indexOf(y)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));

    const todayKey = getTzNowInfo().weekdayKey;
    const todayUniqueMembers = new Set(
      slots.filter((s) => s.dayKey === todayKey).map((s) => s.memberId)
    );

    const importLocked =
      (await systemRepository.getSetting(IMPORT_LOCK_SETTING_KEY)) === 'true';

    return {
      slots,
      assistants,
      todayDayKey: todayKey,
      todayScheduledCount: todayUniqueMembers.size,
      importLocked,
    };
  },

  async applyImportedSchedule(params: {
    slots: ParsedScheduleSlot[];
    defaultPassword: string;
    resetExistingPasswords?: boolean;
    replaceExisting?: boolean;
  }): Promise<{
    createdUsers: Array<{ id: number; name: string; username: string }>;
    existingUsers: Array<{ id: number; name: string; username: string }>;
    skippedAdmins: string[];
    totalSlotsSaved: number;
  }> {
    const db = getDb();
    const isLocked = (await systemRepository.getSetting(IMPORT_LOCK_SETTING_KEY)) === 'true';
    if (isLocked) {
      throw new Error('IMPORT_LOCKED');
    }

    const defaultPwd = params.defaultPassword.trim();
    if (defaultPwd.length < 4) {
      throw new Error('PASSWORD_TOO_SHORT');
    }

    const { adminUsernamesLower, protectedMemberIds } = await loadProtectedAdminIdentifiers();

    // Load all existing members to avoid duplicates (case-insensitive name matching)
    const existingRows = await db.query<{
      id: number;
      name: string;
      code: string;
      username: string | null;
      is_active: number | boolean;
    }>(
      `SELECT m.id, m.name, m.code, m.is_active, ma.username
       FROM members m
       LEFT JOIN member_accounts ma ON ma.member_id = m.id`
    );

    const byName = new Map<string, { id: number; name: string; username: string }>();
    for (const r of existingRows) {
      const key = r.name.trim().replace(/\s+/g, ' ').toLowerCase();
      if (key && !byName.has(key)) {
        byName.set(key, {
          id: Number(r.id),
          name: r.name,
          username: r.username || r.code,
        });
      }
    }

    // Deduplicate unique assistants from incoming slots BEFORE creating users
    const uniqueAssistants = new Map<string, string>();
    const skippedAdmins: string[] = [];
    for (const slot of params.slots) {
      const cleanName = slot.assistantName.trim().replace(/\s+/g, ' ');
      const key = cleanName.toLowerCase();
      const suggestedLower = String(slot.suggestedUsername || '').trim().toLowerCase();
      if (!cleanName) continue;
      // Skip any name that matches an existing admin account (do not recreate as regular assistant)
      if (
        adminUsernamesLower.has(key) ||
        (suggestedLower && adminUsernamesLower.has(suggestedLower))
      ) {
        if (!skippedAdmins.includes(cleanName)) skippedAdmins.push(cleanName);
        continue;
      }
      if (!uniqueAssistants.has(key)) {
        uniqueAssistants.set(key, cleanName);
      }
    }

    const createdUsers: Array<{ id: number; name: string; username: string }> = [];
    const existingUsers: Array<{ id: number; name: string; username: string }> = [];
    const resolvedMemberMap = new Map<string, { id: number; name: string; username: string }>();

    for (const [key, displayName] of uniqueAssistants.entries()) {
      const existing = byName.get(key);
      if (existing) {
        if (protectedMemberIds.has(existing.id)) {
          if (!skippedAdmins.includes(displayName)) skippedAdmins.push(displayName);
          continue;
        }
        if (params.resetExistingPasswords) {
          await aslabRepository.updateAssistantPassword(existing.id, defaultPwd);
        }
        resolvedMemberMap.set(key, existing);
        existingUsers.push(existing);
      } else {
        const created = await aslabRepository.createSimpleAssistant({
          name: displayName,
          password: defaultPwd,
        });
        const entry = { id: created.id, name: created.name, username: created.username };
        byName.set(key, entry);
        resolvedMemberMap.set(key, entry);
        createdUsers.push(entry);
      }
    }

    if (params.replaceExisting !== false) {
      await db.execute('DELETE FROM aslab_schedules WHERE id > 0');
    }

    const validDays = new Set<string>(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
    const seenKeys = new Set<string>();
    let totalSlotsSaved = 0;

    for (const slot of params.slots) {
      const cleanName = slot.assistantName.trim().replace(/\s+/g, ' ');
      const member = resolvedMemberMap.get(cleanName.toLowerCase());
      if (!member) continue;
      if (!validDays.has(slot.dayKey)) continue;
      const shiftNum = Number(slot.shiftNumber);
      if (!Number.isInteger(shiftNum) || shiftNum < 1 || shiftNum > 5) continue;

      const dedupeKey = `${member.id}:${slot.dayKey}:${shiftNum}:${slot.labName.trim().toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      await db.execute(
        `INSERT INTO aslab_schedules (member_id, day_key, shift_number, time_range, lab_name, course_info, assistant_name, default_role)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          member.id,
          slot.dayKey,
          shiftNum,
          slot.timeRange || SHIFT_DEFAULT_TIMES[shiftNum]?.timeRange || '',
          slot.labName.slice(0, 120),
          slot.courseInfo.slice(0, 500),
          member.name.slice(0, 120),
          normalizeScheduleRole(slot.defaultRole),
        ]
      );
      totalSlotsSaved += 1;
    }

    await systemRepository.upsertSetting(IMPORT_LOCK_SETTING_KEY, 'true');

    return {
      createdUsers,
      existingUsers,
      skippedAdmins,
      totalSlotsSaved,
    };
  },

  async replaceDaySchedule(params: {
    dayKey: DayKey;
    labName?: string;
    defaultPassword?: string;
    resetExistingPasswords?: boolean;
    shifts: Array<{
      shiftNumber: number;
      labName?: string;
      members: Array<{ name: string; role?: ScheduleRole }>;
    }>;
  }): Promise<{
    createdUsers: Array<{ id: number; name: string; username: string }>;
    existingUsers: Array<{ id: number; name: string; username: string }>;
    totalSlotsSaved: number;
  }> {
    const db = getDb();
    const defaultPwd = (params.defaultPassword || 'asisten').trim();
    if (defaultPwd.length < 4) {
      throw new Error('PASSWORD_TOO_SHORT');
    }

    const validDays = new Set<string>(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']);
    if (!validDays.has(params.dayKey)) {
      throw new Error('INVALID_DAY');
    }

    // Load all existing members for deduplication
    const existingRows = await db.query<{
      id: number;
      name: string;
      code: string;
      username: string | null;
    }>(
      `SELECT m.id, m.name, m.code, ma.username
       FROM members m
       LEFT JOIN member_accounts ma ON ma.member_id = m.id`
    );

    const byName = new Map<string, { id: number; name: string; username: string }>();
    for (const r of existingRows) {
      const key = r.name.trim().replace(/\s+/g, ' ').toLowerCase();
      if (key && !byName.has(key)) {
        byName.set(key, {
          id: Number(r.id),
          name: r.name,
          username: r.username || r.code,
        });
      }
    }

    const { adminUsernamesLower, protectedMemberIds } = await loadProtectedAdminIdentifiers();

    // Deduplicate unique assistant names across all shifts in this day
    const uniqueAssistants = new Map<string, string>();
    for (const shift of params.shifts) {
      const sn = Number(shift.shiftNumber);
      if (!Number.isInteger(sn) || sn < 1 || sn > 5) continue;
      for (const m of shift.members || []) {
        const cleanName = String(m.name || '').trim().replace(/\s+/g, ' ');
        const key = cleanName.toLowerCase();
        if (cleanName.length >= 2 && !adminUsernamesLower.has(key) && !uniqueAssistants.has(key)) {
          uniqueAssistants.set(key, cleanName);
        }
      }
    }

    const createdUsers: Array<{ id: number; name: string; username: string }> = [];
    const existingUsers: Array<{ id: number; name: string; username: string }> = [];
    const resolvedMemberMap = new Map<string, { id: number; name: string; username: string }>();

    for (const [key, displayName] of uniqueAssistants.entries()) {
      const existing = byName.get(key);
      if (existing) {
        if (protectedMemberIds.has(existing.id)) continue;
        if (params.resetExistingPasswords) {
          await aslabRepository.updateAssistantPassword(existing.id, defaultPwd);
        }
        resolvedMemberMap.set(key, existing);
        existingUsers.push(existing);
      } else {
        const created = await aslabRepository.createSimpleAssistant({
          name: displayName,
          password: defaultPwd,
        });
        const entry = { id: created.id, name: created.name, username: created.username };
        byName.set(key, entry);
        resolvedMemberMap.set(key, entry);
        createdUsers.push(entry);
      }
    }

    // Replace ONLY this dayKey's schedule rows
    await db.execute('DELETE FROM aslab_schedules WHERE day_key = ?', [params.dayKey]);

    const seenKeys = new Set<string>();
    const defaultLab = (params.labName || 'LAB J322 (OFFLINE)').trim().slice(0, 120);
    let totalSlotsSaved = 0;

    for (const shift of params.shifts) {
      const sn = Number(shift.shiftNumber);
      if (!Number.isInteger(sn) || sn < 1 || sn > 5) continue;
      const labName = (shift.labName || defaultLab).trim().slice(0, 120) || 'LAB J322 (OFFLINE)';
      const timeRange = SHIFT_DEFAULT_TIMES[sn]?.timeRange || '';

      for (const m of shift.members || []) {
        const cleanName = String(m.name || '').trim().replace(/\s+/g, ' ');
        const member = resolvedMemberMap.get(cleanName.toLowerCase());
        if (!member) continue;
        const dedupeKey = `${member.id}:${sn}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        await db.execute(
          `INSERT INTO aslab_schedules (member_id, day_key, shift_number, time_range, lab_name, course_info, assistant_name, default_role)
           VALUES (?, ?, ?, ?, ?, '', ?, ?)`,
          [
            member.id,
            params.dayKey,
            sn,
            timeRange,
            labName,
            member.name.slice(0, 120),
            normalizeScheduleRole(m.role),
          ]
        );
        totalSlotsSaved += 1;
      }
    }

    return { createdUsers, existingUsers, totalSlotsSaved };
  },

  async addScheduleSlot(input: {
    memberId: number;
    dayKey: DayKey;
    shiftNumber: number;
    labName?: string;
    courseInfo?: string;
    defaultRole?: ScheduleRole;
  }): Promise<StoredScheduleSlot> {
    const db = getDb();
    const mRows = await db.query<{ id: number; name: string; username: string | null }>(
      `SELECT m.id, m.name, ma.username
       FROM members m
       LEFT JOIN member_accounts ma ON ma.member_id = m.id
       WHERE m.id = ? LIMIT 1`,
      [input.memberId]
    );
    if (mRows.length === 0) throw new Error('MEMBER_NOT_FOUND');
    const member = mRows[0];
    const timeRange = SHIFT_DEFAULT_TIMES[input.shiftNumber]?.timeRange || '';
    const labName = (input.labName || 'LAB (OFFLINE)').trim().slice(0, 120);
    const courseInfo = (input.courseInfo || '').trim().slice(0, 500);
    const defaultRole = normalizeScheduleRole(input.defaultRole);

    const insertSql =
      db.dialect === 'postgres'
        ? `INSERT INTO aslab_schedules (member_id, day_key, shift_number, time_range, lab_name, course_info, assistant_name, default_role)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
        : `INSERT INTO aslab_schedules (member_id, day_key, shift_number, time_range, lab_name, course_info, assistant_name, default_role)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
    const res = await db.execute(insertSql, [
      Number(member.id),
      input.dayKey,
      input.shiftNumber,
      timeRange,
      labName,
      courseInfo,
      member.name,
      defaultRole,
    ]);

    return {
      id: Number(res.lastInsertId || 0),
      memberId: Number(member.id),
      memberName: member.name,
      username: member.username || '',
      dayKey: input.dayKey,
      dayLabel: DAY_LABEL_MAP[input.dayKey],
      shiftNumber: input.shiftNumber,
      timeRange,
      labName,
      courseInfo,
      assistantName: member.name,
      defaultRole,
    };
  },

  async moveScheduleSlot(slotId: number, targetShiftNumber: number): Promise<boolean> {
    const db = getDb();
    if (!Number.isInteger(targetShiftNumber) || targetShiftNumber < 1 || targetShiftNumber > 5) {
      throw new Error('INVALID_SHIFT');
    }
    const timeRange = SHIFT_DEFAULT_TIMES[targetShiftNumber]?.timeRange || '';
    const res = await db.execute(
      'UPDATE aslab_schedules SET shift_number = ?, time_range = ? WHERE id = ?',
      [targetShiftNumber, timeRange, slotId]
    );
    return res.rowCount > 0;
  },

  async deleteScheduleSlot(slotId: number): Promise<boolean> {
    const db = getDb();
    const res = await db.execute('DELETE FROM aslab_schedules WHERE id = ?', [slotId]);
    return res.rowCount > 0;
  },

  async deleteAllSchedulesOnly(): Promise<{
    deletedSchedules: number;
    deletedAssistants: number;
  }> {
    const db = getDb();
    const scheduleRes = await db.execute('DELETE FROM aslab_schedules WHERE id > 0');
    await systemRepository.upsertSetting(IMPORT_LOCK_SETTING_KEY, 'false');
    return {
      deletedSchedules: scheduleRes.rowCount,
      deletedAssistants: 0,
    };
  },

  async deleteAllAssistantsAndSchedules(): Promise<{
    deletedSchedules: number;
    deletedAssistants: number;
  }> {
    const db = getDb();
    const { protectedMemberIds } = await loadProtectedAdminIdentifiers();
    const protectedIds = Array.from(protectedMemberIds);

    const scheduleRes = await db.execute('DELETE FROM aslab_schedules WHERE id > 0');
    const deletedSchedules = scheduleRes.rowCount;

    // Clear dependent late confirmation events safely
    try {
      await db.execute('DELETE FROM aslab_at_late_confirmations WHERE 1 = 1');
    } catch {
      // ignore if table absent
    }

    const memberCondition =
      protectedIds.length > 0
        ? `WHERE member_id NOT IN (${protectedIds.map(() => '?').join(', ')})`
        : 'WHERE 1 = 1';
    const memberDeleteCondition =
      protectedIds.length > 0
        ? `WHERE id NOT IN (${protectedIds.map(() => '?').join(', ')})`
        : 'WHERE 1 = 1';

    const dependentTables = [
      'push_subscriptions',
      'member_notifications',
      'member_requests',
      'member_accounts',
      'credentials',
      'attendances',
    ];
    for (const table of dependentTables) {
      try {
        await db.execute(`DELETE FROM ${table} ${memberCondition}`, protectedIds);
      } catch {
        // ignore missing table in legacy deployments
      }
    }

    const deletedMembersRes = await db.execute(
      `DELETE FROM members ${memberDeleteCondition}`,
      protectedIds
    );
    await systemRepository.upsertSetting(IMPORT_LOCK_SETTING_KEY, 'false');

    return {
      deletedSchedules,
      deletedAssistants: deletedMembersRes.rowCount,
    };
  },

  /**
   * Called automatically when Admin (AT) is recorded as LATE on first login of the day.
   * Targets ONLY assistants scheduled OFFLINE today whose shift has already begun
   * (<= AT check-in time) and who have not checked in on time yet.
   */
  async createOrSyncAtLateEvent(params: {
    date: string;
    atHolderName: string;
    checkInMinutes: number;
    atMemberId?: number | null;
  }): Promise<AtLateTodayOverview> {
    const db = getDb();
    const existingEvents = await db.query<{
      id: number;
      date: string;
      triggered_at: string;
      expires_at: string;
      grace_minutes: number;
      at_holder_name: string;
      affected_shifts_json: string;
    }>('SELECT * FROM aslab_at_late_events WHERE date = ? LIMIT 1', [params.date]);

    if (existingEvents.length > 0) {
      // Update holder name if admin just entered it
      if (params.atHolderName && existingEvents[0].at_holder_name !== params.atHolderName) {
        await db.execute('UPDATE aslab_at_late_events SET at_holder_name = ? WHERE id = ?', [
          params.atHolderName,
          existingEvents[0].id,
        ]);
      }
      return this.getTodayAtLateOverview(params.date);
    }

    const graceMinutes = await getGraceMinutesSetting();
    const now = new Date();
    const triggeredAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + graceMinutes * 60 * 1000).toISOString();

    const [y, m, d] = params.date.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
    const dayKey = WEEKDAY_KEYS[dow] || 'mon';

    if (dayKey === 'sun') {
      return this.getTodayAtLateOverview(params.date);
    }

    // Determine shifts that have already started by the time AT arrived
    const affectedShifts = [1, 2, 3, 4, 5].filter((s) => {
      const def = SHIFT_DEFAULT_TIMES[s];
      return def && def.startMin <= params.checkInMinutes;
    });
    const targetShifts = affectedShifts.length > 0 ? affectedShifts : [1];

    const placeholders = targetShifts.map(() => '?').join(', ');
    const scheduleRows = await db.query<{ member_id: number; shift_number: number }>(
      `SELECT member_id, shift_number FROM aslab_schedules
       WHERE day_key = ? AND shift_number IN (${placeholders})`,
      [dayKey, ...targetShifts]
    );

    // Group shifts per scheduled member (excluding the AT admin member itself)
    const memberShiftsMap = new Map<number, number[]>();
    for (const row of scheduleRows) {
      const mid = Number(row.member_id);
      if (params.atMemberId && mid === params.atMemberId) continue;
      const list = memberShiftsMap.get(mid) || [];
      const sn = Number(row.shift_number);
      if (!list.includes(sn)) list.push(sn);
      memberShiftsMap.set(mid, list);
    }

    // Skip members who already checked in ON TIME today
    const alreadyPresentRows = await db.query<{ member_id: number; status: string }>(
      'SELECT member_id, status FROM attendances WHERE date = ?',
      [params.date]
    );
    const alreadyOnTimeSet = new Set(
      alreadyPresentRows
        .filter((r) => r.status === 'on_time' || r.status === 'present')
        .map((r) => Number(r.member_id))
    );

    const targetMemberIds: number[] = [];
    for (const mid of memberShiftsMap.keys()) {
      if (!alreadyOnTimeSet.has(mid)) {
        targetMemberIds.push(mid);
      }
    }

    const insertEventSql =
      db.dialect === 'postgres'
        ? `INSERT INTO aslab_at_late_events (date, triggered_at, expires_at, grace_minutes, at_holder_name, affected_shifts_json)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING id`
        : `INSERT INTO aslab_at_late_events (date, triggered_at, expires_at, grace_minutes, at_holder_name, affected_shifts_json)
           VALUES (?, ?, ?, ?, ?, ?)`;
    const eventRes = await db.execute(insertEventSql, [
      params.date,
      triggeredAt,
      expiresAt,
      graceMinutes,
      params.atHolderName || 'AT',
      JSON.stringify(targetShifts),
    ]);

    const eventId =
      eventRes.lastInsertId ||
      (
        await db.query<{ id: number }>(
          'SELECT id FROM aslab_at_late_events WHERE date = ? LIMIT 1',
          [params.date]
        )
      )[0]?.id;

    if (eventId && targetMemberIds.length > 0) {
      for (const mid of targetMemberIds) {
        const shifts = (memberShiftsMap.get(mid) || []).sort((a, b) => a - b);
        await db.execute(
          `INSERT INTO aslab_at_late_confirmations (event_id, date, member_id, status, shift_numbers_json)
           VALUES (?, ?, ?, 'pending', ?)
           ON CONFLICT (date, member_id) DO NOTHING`,
          [Number(eventId), params.date, mid, JSON.stringify(shifts)]
        );
      }

      const expLabel = formatTimeTz(expiresAt) || '';
      void pushService
        .sendPushToMembers(targetMemberIds, {
          title: 'Asisten Tetap (AT) Terlambat',
          body: `Segera konfirmasi kehadiranmu sebelum pukul ${expLabel} agar tidak terkena label terlambat.`,
          url: '/portal?atLateConfirm=1',
          data: {
            type: 'at_late_confirm',
            date: params.date,
            expiresAt,
          },
        })
        .catch(() => {});
    }

    return this.getTodayAtLateOverview(params.date);
  },

  async updateEventHolderName(date: string, holderName: string): Promise<void> {
    const db = getDb();
    await db.execute('UPDATE aslab_at_late_events SET at_holder_name = ? WHERE date = ?', [
      holderName.slice(0, 120),
      date,
    ]);
  },

  async getTodayAtLateOverview(dateOverride?: string): Promise<AtLateTodayOverview> {
    const db = getDb();
    const date = dateOverride || getTzNowInfo().isoDate;
    const events = await db.query<{
      id: number;
      date: string;
      triggered_at: string;
      expires_at: string;
      grace_minutes: number;
      at_holder_name: string;
      affected_shifts_json: string;
    }>('SELECT * FROM aslab_at_late_events WHERE date = ? LIMIT 1', [date]);

    if (events.length === 0) {
      return {
        hasEvent: false,
        date,
        triggeredAt: null,
        triggeredTimeLabel: null,
        expiresAt: null,
        expiresTimeLabel: null,
        graceMinutes: await getGraceMinutesSetting(),
        isExpired: false,
        remainingSeconds: 0,
        atHolderName: '',
        affectedShifts: [],
        items: [],
        counts: { total: 0, pending: 0, confirmed: 0, expired: 0, revoked: 0 },
      };
    }

    const ev = events[0];
    const nowMs = Date.now();
    const expiresMs = new Date(ev.expires_at).getTime();
    const isExpired = Number.isFinite(expiresMs) ? nowMs > expiresMs : true;
    const remainingSeconds = Number.isFinite(expiresMs)
      ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000))
      : 0;

    // Auto-expire overdue pending rows
    if (isExpired) {
      await db.execute(
        "UPDATE aslab_at_late_confirmations SET status = 'expired' WHERE event_id = ? AND status = 'pending'",
        [ev.id]
      );
    }

    const rows = await db.query<{
      member_id: number;
      member_name: string;
      username: string | null;
      status: string;
      shift_numbers_json: string;
      confirmed_at: string | null;
    }>(
      `SELECT c.member_id, m.name AS member_name, ma.username, c.status, c.shift_numbers_json, c.confirmed_at
       FROM aslab_at_late_confirmations c
       INNER JOIN members m ON m.id = c.member_id
       LEFT JOIN member_accounts ma ON ma.member_id = m.id
       WHERE c.event_id = ?
       ORDER BY m.name ASC`,
      [ev.id]
    );

    const items: AtLateConfirmationItem[] = rows.map((r) => ({
      memberId: Number(r.member_id),
      memberName: r.member_name,
      username: r.username || '',
      status:
        r.status === 'confirmed' || r.status === 'expired' || r.status === 'revoked'
          ? r.status
          : isExpired
            ? 'expired'
            : 'pending',
      shiftNumbers: parseShiftArray(r.shift_numbers_json),
      confirmedAt: r.confirmed_at,
      confirmedTimeLabel: formatTimeTz(r.confirmed_at),
    }));

    return {
      hasEvent: true,
      date: ev.date,
      triggeredAt: ev.triggered_at,
      triggeredTimeLabel: formatTimeTz(ev.triggered_at),
      expiresAt: ev.expires_at,
      expiresTimeLabel: formatTimeTz(ev.expires_at),
      graceMinutes: Number(ev.grace_minutes || 10),
      isExpired,
      remainingSeconds,
      atHolderName: ev.at_holder_name || '',
      affectedShifts: parseShiftArray(ev.affected_shifts_json),
      items,
      counts: {
        total: items.length,
        pending: items.filter((i) => i.status === 'pending').length,
        confirmed: items.filter((i) => i.status === 'confirmed').length,
        expired: items.filter((i) => i.status === 'expired').length,
        revoked: items.filter((i) => i.status === 'revoked').length,
      },
    };
  },

  async getAtLateStatusForMember(memberId: number): Promise<AtLateUserStatus> {
    const db = getDb();
    const { isoDate } = getTzNowInfo();

    const rows = await db.query<{
      conf_id: number;
      status: string;
      shift_numbers_json: string;
      confirmed_at: string | null;
      triggered_at: string;
      expires_at: string;
      grace_minutes: number;
      at_holder_name: string;
    }>(
      `SELECT c.id AS conf_id, c.status, c.shift_numbers_json, c.confirmed_at,
              e.triggered_at, e.expires_at, e.grace_minutes, e.at_holder_name
       FROM aslab_at_late_confirmations c
       INNER JOIN aslab_at_late_events e ON e.id = c.event_id
       WHERE c.date = ? AND c.member_id = ?
       LIMIT 1`,
      [isoDate, memberId]
    );

    if (rows.length === 0) {
      return {
        applicable: false,
        date: isoDate,
        status: 'none',
        triggeredAt: null,
        triggeredTimeLabel: null,
        expiresAt: null,
        expiresTimeLabel: null,
        remainingSeconds: 0,
        graceMinutes: 10,
        shiftNumbers: [],
        confirmedTimeLabel: null,
        atHolderName: '',
        label: null,
      };
    }

    const r = rows[0];
    const nowMs = Date.now();
    const expiresMs = new Date(r.expires_at).getTime();
    const isExpired = Number.isFinite(expiresMs) ? nowMs > expiresMs : true;
    const remainingSeconds = Number.isFinite(expiresMs)
      ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000))
      : 0;

    let status: AtLateUserStatus['status'] =
      r.status === 'confirmed' || r.status === 'expired' || r.status === 'revoked'
        ? r.status
        : 'pending';

    if (status === 'pending' && isExpired) {
      status = 'expired';
      await db.execute(
        "UPDATE aslab_at_late_confirmations SET status = 'expired' WHERE id = ?",
        [r.conf_id]
      );
    }

    return {
      applicable: true,
      date: isoDate,
      status,
      triggeredAt: r.triggered_at,
      triggeredTimeLabel: formatTimeTz(r.triggered_at),
      expiresAt: r.expires_at,
      expiresTimeLabel: formatTimeTz(r.expires_at),
      remainingSeconds,
      graceMinutes: Number(r.grace_minutes || 10),
      shiftNumbers: parseShiftArray(r.shift_numbers_json),
      confirmedTimeLabel: formatTimeTz(r.confirmed_at),
      atHolderName: r.at_holder_name || '',
      label: status === 'confirmed' ? AT_LATE_NOTE_PREFIX : null,
    };
  },

  async confirmAtLateForMember(memberId: number): Promise<AtLateUserStatus> {
    const db = getDb();
    const { isoDate, timeLabel } = getTzNowInfo();

    const status = await this.getAtLateStatusForMember(memberId);
    if (!status.applicable) {
      const err = new Error('Kamu tidak termasuk dalam daftar asisten yang terdampak keterlambatan AT hari ini.');
      (err as Error & { code?: string }).code = 'NOT_ELIGIBLE';
      throw err;
    }
    if (status.status === 'confirmed') {
      return status;
    }
    if (status.status === 'revoked') {
      const err = new Error('Dispensasi kehadiranmu dibatalkan oleh Admin.');
      (err as Error & { code?: string }).code = 'REVOKED';
      throw err;
    }
    if (status.status === 'expired') {
      const err = new Error('Batas waktu konfirmasi sudah habis. Kehadiran akan dihitung sesuai jam absen sebenarnya.');
      (err as Error & { code?: string }).code = 'EXPIRED';
      throw err;
    }

    const nowIso = new Date().toISOString();
    const note = `${AT_LATE_NOTE_PREFIX} (Konfirmasi ${timeLabel})`;

    await db.execute(
      "UPDATE aslab_at_late_confirmations SET status = 'confirmed', confirmed_at = ? WHERE date = ? AND member_id = ?",
      [nowIso, isoDate, memberId]
    );

    // Ensure attendance record for today is marked on_time / present with compensation label
    const existingAtt = await db.query<{ id: number }>(
      'SELECT id FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
      [memberId, isoDate]
    );

    if (existingAtt.length > 0) {
      await db.execute("UPDATE attendances SET status = 'on_time', note = ? WHERE id = ?", [
        note,
        existingAtt[0].id,
      ]);
    } else {
      await db.execute(
        `INSERT INTO attendances (member_id, date, check_in_at, status, method, note)
         VALUES (?, ?, ?, 'on_time', 'qr', ?)`,
        [memberId, isoDate, nowIso, note]
      );
    }

    return this.getAtLateStatusForMember(memberId);
  },

  async revokeAtLateConfirmation(memberId: number): Promise<AtLateTodayOverview> {
    const db = getDb();
    const { isoDate } = getTzNowInfo();

    await db.execute(
      "UPDATE aslab_at_late_confirmations SET status = 'revoked' WHERE date = ? AND member_id = ?",
      [isoDate, memberId]
    );

    // Revert attendance note if it was granted via AT-late compensation
    const attRows = await db.query<{ id: number; note: string | null }>(
      'SELECT id, note FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
      [memberId, isoDate]
    );
    if (attRows.length > 0 && (attRows[0].note || '').includes(AT_LATE_NOTE_PREFIX)) {
      await db.execute("UPDATE attendances SET status = 'late', note = ? WHERE id = ?", [
        'Dispensasi AT Terlambat dibatalkan Admin',
        attRows[0].id,
      ]);
    }

    return this.getTodayAtLateOverview(isoDate);
  },
};
