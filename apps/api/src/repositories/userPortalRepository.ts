import ExcelJS from 'exceljs';
import { env } from '../config/env.js';
import { isPinAlreadyUsed, pinAdapter } from '../credentials/pin.js';
import { getDb } from '../db/connection.js';
import { hashPassword, verifyPassword } from '../utils/crypto.js';
import {
  attendanceRepository,
  buildIsoInTz,
  formatDayDateFromIso,
  getNowInAppTz,
} from './attendanceRepository.js';

export type RequestCategory =
  | 'leave'
  | 'sick'
  | 'annual_leave'
  | 'correction'
  | 'overtime'
  | 'session_leave'
  | 'rfid_issue';

export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface MemberPortalAccountRow {
  memberId: number;
  username: string;
  leaveQuota: number;
  classOrDept: string;
  advisorOrSupervisor: string;
  boundDeviceId: string;
  boundDeviceLabel: string;
  boundAt: string | null;
}

export interface MemberNotificationRow {
  id: number;
  memberId: number;
  memberName?: string;
  memberCode?: string;
  title: string;
  body: string;
  category: 'message' | 'request_update';
  isRead: boolean;
  createdAt: string;
}

export interface UserRequestRow {
  id: number;
  memberId: number;
  memberName?: string;
  memberCode?: string;
  category: RequestCategory;
  title: string;
  targetDate: string;
  dayDateLabel: string;
  requestedTime: string;
  courseName: string;
  reason: string;
  attachmentName: string;
  status: RequestStatus;
  adminNote: string;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AnnouncementRow {
  id: number;
  title: string;
  body: string;
  isActive: boolean;
  createdAt: string;
}

export interface UserPortalSnapshot {
  profile: {
    memberId: number;
    name: string;
    code: string;
    rfidUid: string;
    username: string;
    hasPin: boolean;
    leaveQuota: number;
    classOrDept: string;
    advisorOrSupervisor: string;
    boundDeviceId: string;
    boundDeviceLabel: string;
    boundAt: string | null;
  };
  today: {
    isoDate: string;
    dayDateLabel: string;
    state: 'not_checked_in' | 'checked_in' | 'completed';
    checkInTime: string;
    checkOutTime: string;
    attendanceStatus: 'on_time' | 'late' | null;
    workMinutes: number;
  };
  month: string;
  monthlySummary: {
    presentDays: number;
    onTimeDays: number;
    lateDays: number;
    approvedLeaveDays: number;
    totalWorkMinutes: number;
    overtimeMinutes: number;
  };
  history: Array<{
    id: number;
    date: string;
    dayDateLabel: string;
    checkInTime: string;
    checkOutTime: string;
    status: 'on_time' | 'late';
    source: string;
    note: string | null;
  }>;
  requests: UserRequestRow[];
  announcements: AnnouncementRow[];
  notifications: MemberNotificationRow[];
  unreadNotificationCount: number;
}

function formatTimeTz(isoTimestamp: string | null): string {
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

function escapeCsvCell(raw: string | number | null | undefined): string {
  const s = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function mapRequestRow(r: {
  id: number;
  member_id: number;
  member_name?: string;
  member_code?: string;
  category: string;
  title: string;
  target_date: string;
  requested_time: string;
  course_name: string;
  reason: string;
  attachment_name: string;
  status: string;
  admin_note: string;
  reviewed_at: string | null;
  created_at: string;
}): UserRequestRow {
  return {
    id: Number(r.id),
    memberId: Number(r.member_id),
    memberName: r.member_name,
    memberCode: r.member_code,
    category: (r.category as RequestCategory) || 'leave',
    title: r.title,
    targetDate: r.target_date,
    dayDateLabel: formatDayDateFromIso(r.target_date),
    requestedTime: r.requested_time || '',
    courseName: r.course_name || '',
    reason: r.reason,
    attachmentName: r.attachment_name || '',
    status:
      r.status === 'approved' ? 'approved' : r.status === 'rejected' ? 'rejected' : 'pending',
    adminNote: r.admin_note || '',
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
  };
}

export const userPortalRepository = {
  async authenticatePortalUser(
    identifier: string,
    secret: string,
    deviceId?: string,
    deviceLabel?: string
  ): Promise<{
    memberId: number;
    username: string;
    name: string;
    code: string;
    boundDeviceId: string;
    boundDeviceLabel: string;
  } | null> {
    const db = getDb();
    const cleanIdentifier = identifier.trim();

    let matchedMember: {
      memberId: number;
      username: string;
      name: string;
      code: string;
      boundDeviceId: string;
      boundDeviceLabel: string;
    } | null = null;

    // 1. Try username / member name / member ID + password against member_accounts
    const rows = await db.query<{
      member_id: number;
      username: string;
      password_hash: string;
      name: string;
      code: string;
      is_active: number | boolean;
      bound_device_id: string;
      bound_device_label: string;
    }>(
      `SELECT ma.member_id, ma.username, ma.password_hash, m.name, m.code, m.is_active,
              ma.bound_device_id, ma.bound_device_label
       FROM member_accounts ma
       INNER JOIN members m ON m.id = ma.member_id
       WHERE LOWER(ma.username) = LOWER(?) OR LOWER(m.name) = LOWER(?) OR LOWER(m.code) = LOWER(?)`,
      [cleanIdentifier, cleanIdentifier, cleanIdentifier]
    );

    for (const acc of rows) {
      if (!Boolean(acc.is_active)) continue;
      const ok = await verifyPassword(secret, acc.password_hash);
      if (ok) {
        matchedMember = {
          memberId: Number(acc.member_id),
          username: acc.username,
          name: acc.name,
          code: acc.code,
          boundDeviceId: acc.bound_device_id || '',
          boundDeviceLabel: acc.bound_device_label || '',
        };
        break;
      }
    }

    // 2. Fallback: Try ID Anggota (members.code) + PIN 4 digit
    if (!matchedMember && /^\d{4}$/.test(secret.trim())) {
      const identified = await pinAdapter.identify(secret.trim());
      if (
        identified &&
        identified.isActive &&
        identified.code.toLowerCase() === cleanIdentifier.toLowerCase()
      ) {
        const existingAccRows = await db.query<{
          member_id: number;
          username: string;
          bound_device_id: string;
          bound_device_label: string;
        }>(
          'SELECT member_id, username, bound_device_id, bound_device_label FROM member_accounts WHERE member_id = ? LIMIT 1',
          [identified.id]
        );

        let existingAcc = existingAccRows[0];
        if (!existingAcc) {
          let candidateUsername = identified.code
            .toLowerCase()
            .replace(/[^a-z0-9._-]/g, '');
          if (candidateUsername.length < 3) {
            candidateUsername = `member_${identified.id}`;
          }
          const dupCheck = await db.query<{ id: number }>(
            'SELECT id FROM member_accounts WHERE LOWER(username) = LOWER(?) LIMIT 1',
            [candidateUsername]
          );
          if (dupCheck.length > 0) {
            candidateUsername = `${candidateUsername}_${identified.id}`;
          }
          const defaultPassHash = await hashPassword(`${secret.trim()}-${identified.code}`);
          await db.execute(
            `INSERT INTO member_accounts (member_id, username, password_hash, leave_quota, class_or_dept, advisor_or_supervisor, bound_device_id, bound_device_label)
             VALUES (?, ?, ?, 12, 'Umum', 'Admin Operasional', '', '')`,
            [identified.id, candidateUsername, defaultPassHash]
          );
          existingAcc = {
            member_id: identified.id,
            username: candidateUsername,
            bound_device_id: '',
            bound_device_label: '',
          };
        }

        matchedMember = {
          memberId: identified.id,
          username: existingAcc.username,
          name: identified.name,
          code: identified.code,
          boundDeviceId: existingAcc.bound_device_id || '',
          boundDeviceLabel: existingAcc.bound_device_label || '',
        };
      }
    }

    if (!matchedMember) {
      return null;
    }

    const cleanDeviceId = (deviceId || '').trim().slice(0, 128);
    const cleanDeviceLabel = (deviceLabel || '').trim().slice(0, 120) || 'Perangkat Terdaftar';

    if (cleanDeviceId) {
      // Check if this device is already bound to a different active member account
      const otherOwners = await db.query<{ member_id: number; name: string; code: string }>(
        `SELECT ma.member_id, m.name, m.code
         FROM member_accounts ma
         INNER JOIN members m ON m.id = ma.member_id
         WHERE ma.bound_device_id = ? AND ma.member_id != ?
         LIMIT 1`,
        [cleanDeviceId, matchedMember.memberId]
      );
      if (otherOwners.length > 0) {
        const err = new Error(
          `Perangkat ini sudah terkunci untuk akun ${otherOwners[0].name} (${otherOwners[0].code}). Minta Admin reset kunci perangkat jika ingin berganti akun.`
        );
        (err as Error & { code?: string }).code = 'DEVICE_LOCKED_TO_OTHER';
        throw err;
      }

      // Check if this member account is already bound to a different device
      if (
        matchedMember.boundDeviceId &&
        matchedMember.boundDeviceId !== cleanDeviceId
      ) {
        const err = new Error(
          `Akun ${matchedMember.code} terkunci di perangkat lain (${matchedMember.boundDeviceLabel || 'Perangkat sebelumnya'}). Hubungi Admin untuk reset kunci perangkat.`
        );
        (err as Error & { code?: string }).code = 'ACCOUNT_LOCKED_TO_OTHER_DEVICE';
        throw err;
      }

      // Bind this device on first login (or when unlocked)
      if (!matchedMember.boundDeviceId) {
        const boundAt = new Date().toISOString();
        await db.execute(
          `UPDATE member_accounts
           SET bound_device_id = ?, bound_device_label = ?, bound_at = ?
           WHERE member_id = ?`,
          [cleanDeviceId, cleanDeviceLabel, boundAt, matchedMember.memberId]
        );
        matchedMember.boundDeviceId = cleanDeviceId;
        matchedMember.boundDeviceLabel = cleanDeviceLabel;
      }
    }

    return matchedMember;
  },

  async restorePortalUserSession(
    memberId: number,
    deviceId?: string
  ): Promise<{
    memberId: number;
    username: string;
    name: string;
    code: string;
    boundDeviceId: string;
    boundDeviceLabel: string;
  } | null> {
    const cleanDeviceId = (deviceId || '').trim().slice(0, 128);
    if (!cleanDeviceId) return null;

    const db = getDb();
    const rows = await db.query<{
      member_id: number;
      username: string;
      name: string;
      code: string;
      is_active: number | boolean;
      bound_device_id: string;
      bound_device_label: string;
    }>(
      `SELECT ma.member_id, ma.username, m.name, m.code, m.is_active,
              ma.bound_device_id, ma.bound_device_label
       FROM member_accounts ma
       INNER JOIN members m ON m.id = ma.member_id
       WHERE ma.member_id = ? LIMIT 1`,
      [memberId]
    );
    const acc = rows[0];
    if (!acc || !Boolean(acc.is_active)) return null;
    if (!acc.bound_device_id || acc.bound_device_id !== cleanDeviceId) {
      return null;
    }

    return {
      memberId: Number(acc.member_id),
      username: acc.username,
      name: acc.name,
      code: acc.code,
      boundDeviceId: acc.bound_device_id,
      boundDeviceLabel: acc.bound_device_label || '',
    };
  },

  async verifyMemberDeviceBinding(memberId: number, deviceId?: string): Promise<void> {
    const db = getDb();
    const rows = await db.query<{ bound_device_id: string }>(
      'SELECT bound_device_id FROM member_accounts WHERE member_id = ? LIMIT 1',
      [memberId]
    );
    const bound = rows[0]?.bound_device_id || '';
    const cleanIncoming = (deviceId || '').trim();
    if (bound && (!cleanIncoming || bound !== cleanIncoming)) {
      const err = new Error(
        'Sesi perangkat tidak cocok atau kunci perangkat telah direset oleh Admin. Silakan login ulang.'
      );
      (err as Error & { code?: string }).code = 'DEVICE_MISMATCH';
      throw err;
    }
  },

  async resetMemberDeviceLock(memberId: number): Promise<void> {
    const db = getDb();
    const existing = await db.query<{ id: number }>('SELECT id FROM members WHERE id = ? LIMIT 1', [
      memberId,
    ]);
    if (existing.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }
    await db.execute(
      `UPDATE member_accounts
       SET bound_device_id = '', bound_device_label = '', bound_at = NULL
       WHERE member_id = ?`,
      [memberId]
    );
  },

  async getMemberAccountMap(): Promise<Record<number, MemberPortalAccountRow>> {
    const db = getDb();
    const rows = await db.query<{
      member_id: number;
      username: string;
      leave_quota: number;
      class_or_dept: string;
      advisor_or_supervisor: string;
      bound_device_id: string;
      bound_device_label: string;
      bound_at: string | null;
    }>(
      'SELECT member_id, username, leave_quota, class_or_dept, advisor_or_supervisor, bound_device_id, bound_device_label, bound_at FROM member_accounts'
    );
    const out: Record<number, MemberPortalAccountRow> = {};
    for (const r of rows) {
      out[Number(r.member_id)] = {
        memberId: Number(r.member_id),
        username: r.username,
        leaveQuota: Number(r.leave_quota ?? 12),
        classOrDept: r.class_or_dept || '',
        advisorOrSupervisor: r.advisor_or_supervisor || '',
        boundDeviceId: r.bound_device_id || '',
        boundDeviceLabel: r.bound_device_label || '',
        boundAt: r.bound_at || null,
      };
    }
    return out;
  },

  async provisionMemberPortalAccount(
    memberId: number,
    input: {
      username: string;
      password?: string;
      leaveQuota?: number;
      classOrDept?: string;
      advisorOrSupervisor?: string;
    }
  ): Promise<MemberPortalAccountRow> {
    const db = getDb();
    const memberRows = await db.query<{ id: number }>('SELECT id FROM members WHERE id = ? LIMIT 1', [
      memberId,
    ]);
    if (memberRows.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }

    const dupUser = await db.query<{ id: number }>(
      'SELECT id FROM member_accounts WHERE LOWER(username) = LOWER(?) AND member_id != ? LIMIT 1',
      [input.username, memberId]
    );
    if (dupUser.length > 0) {
      throw new Error('DUPLICATE_USERNAME');
    }

    const existing = await db.query<{
      id: number;
      bound_device_id: string;
      bound_device_label: string;
      bound_at: string | null;
    }>(
      'SELECT id, bound_device_id, bound_device_label, bound_at FROM member_accounts WHERE member_id = ? LIMIT 1',
      [memberId]
    );

    const leaveQuota = Math.max(0, Math.min(60, Math.round(input.leaveQuota ?? 12)));
    const classOrDept = (input.classOrDept || '').trim().slice(0, 100);
    const advisor = (input.advisorOrSupervisor || '').trim().slice(0, 120);

    if (existing.length === 0) {
      if (!input.password || input.password.length < 6) {
        throw new Error('PASSWORD_REQUIRED');
      }
      const passwordHash = await hashPassword(input.password);
      await db.execute(
        `INSERT INTO member_accounts (member_id, username, password_hash, leave_quota, class_or_dept, advisor_or_supervisor)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [memberId, input.username, passwordHash, leaveQuota, classOrDept, advisor]
      );
    } else if (input.password && input.password.length >= 6) {
      const passwordHash = await hashPassword(input.password);
      await db.execute(
        `UPDATE member_accounts
         SET username = ?, password_hash = ?, leave_quota = ?, class_or_dept = ?, advisor_or_supervisor = ?
         WHERE member_id = ?`,
        [input.username, passwordHash, leaveQuota, classOrDept, advisor, memberId]
      );
    } else {
      await db.execute(
        `UPDATE member_accounts
         SET username = ?, leave_quota = ?, class_or_dept = ?, advisor_or_supervisor = ?
         WHERE member_id = ?`,
        [input.username, leaveQuota, classOrDept, advisor, memberId]
      );
    }

    return {
      memberId,
      username: input.username,
      leaveQuota,
      classOrDept,
      advisorOrSupervisor: advisor,
      boundDeviceId: existing[0]?.bound_device_id || '',
      boundDeviceLabel: existing[0]?.bound_device_label || '',
      boundAt: existing[0]?.bound_at || null,
    };
  },

  async getFirstDemoMemberId(): Promise<number | null> {
    const db = getDb();
    const accRows = await db.query<{ member_id: number }>(
      'SELECT member_id FROM member_accounts ORDER BY id ASC LIMIT 1'
    );
    if (accRows[0]) return Number(accRows[0].member_id);
    const memRows = await db.query<{ id: number }>('SELECT id FROM members ORDER BY id ASC LIMIT 1');
    return memRows[0] ? Number(memRows[0].id) : null;
  },

  async getUserPortalSnapshot(memberId: number, monthParam?: string): Promise<UserPortalSnapshot> {
    const db = getDb();
    const nowInfo = getNowInAppTz();
    const targetMonth = /^\d{4}-\d{2}$/.test(monthParam || '')
      ? (monthParam as string)
      : nowInfo.isoDate.slice(0, 7);

    const activeFlag = db.dialect === 'postgres' ? 'TRUE' : '1';
    const memberRows = await db.query<{
      id: number;
      name: string;
      code: string;
      rfid_uid: string;
      pin_count: number | string;
    }>(
      `SELECT m.id, m.name, m.code, m.rfid_uid,
              (SELECT COUNT(*) FROM credentials c WHERE c.member_id = m.id AND c.type = 'pin' AND c.is_active = ${activeFlag}) AS pin_count
       FROM members m WHERE m.id = ? LIMIT 1`,
      [memberId]
    );

    const member = memberRows[0];
    if (!member) {
      throw new Error('MEMBER_NOT_FOUND');
    }

    const accountRows = await db.query<{
      username: string;
      leave_quota: number;
      class_or_dept: string;
      advisor_or_supervisor: string;
      bound_device_id: string;
      bound_device_label: string;
      bound_at: string | null;
    }>(
      `SELECT username, leave_quota, class_or_dept, advisor_or_supervisor,
              bound_device_id, bound_device_label, bound_at
       FROM member_accounts WHERE member_id = ? LIMIT 1`,
      [memberId]
    );
    const account = accountRows[0];

    const todayRows = await db.query<{
      check_in_at: string;
      check_out_at: string | null;
      status: string;
    }>(
      'SELECT check_in_at, check_out_at, status FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
      [memberId, nowInfo.isoDate]
    );
    const todayAtt = todayRows[0];

    let todayWorkMinutes = 0;
    if (todayAtt?.check_in_at) {
      const endMs = todayAtt.check_out_at
        ? new Date(todayAtt.check_out_at).getTime()
        : Date.now();
      const diff = Math.round((endMs - new Date(todayAtt.check_in_at).getTime()) / 60000);
      if (Number.isFinite(diff) && diff > 0) todayWorkMinutes = diff;
    }

    const monthRows = await db.query<{
      id: number;
      date: string;
      check_in_at: string;
      check_out_at: string | null;
      status: string;
      source: string;
      note: string | null;
    }>(
      'SELECT id, date, check_in_at, check_out_at, status, source, note FROM attendances WHERE member_id = ? AND date LIKE ? ORDER BY date DESC, id DESC',
      [memberId, `${targetMonth}-%`]
    );

    const dateSet = new Set<string>();
    let onTimeDays = 0;
    let lateDays = 0;
    let totalWorkMinutes = 0;
    let overtimeMinutes = 0;

    for (const r of monthRows) {
      dateSet.add(r.date);
      if (r.status === 'late') lateDays += 1;
      else onTimeDays += 1;
      if (r.check_in_at && r.check_out_at) {
        const diff = Math.round(
          (new Date(r.check_out_at).getTime() - new Date(r.check_in_at).getTime()) / 60000
        );
        if (Number.isFinite(diff) && diff > 0) {
          totalWorkMinutes += diff;
          if (diff > 480) overtimeMinutes += diff - 480;
        }
      }
    }

    const requestRows = await db.query<{
      id: number;
      member_id: number;
      category: string;
      title: string;
      target_date: string;
      requested_time: string;
      course_name: string;
      reason: string;
      attachment_name: string;
      status: string;
      admin_note: string;
      reviewed_at: string | null;
      created_at: string;
    }>(
      'SELECT id, member_id, category, title, target_date, requested_time, course_name, reason, attachment_name, status, admin_note, reviewed_at, created_at FROM member_requests WHERE member_id = ? ORDER BY id DESC LIMIT 30',
      [memberId]
    );

    const approvedLeaveDays = requestRows.filter(
      (r) =>
        r.status === 'approved' &&
        (r.category === 'leave' ||
          r.category === 'sick' ||
          r.category === 'annual_leave' ||
          r.category === 'session_leave') &&
        r.target_date.startsWith(`${targetMonth}-`)
    ).length;

    const notifRows = await db.query<{
      id: number;
      member_id: number;
      title: string;
      body: string;
      category: string;
      is_read: number | boolean;
      created_at: string;
    }>(
      `SELECT id, member_id, title, body, category, is_read, created_at
       FROM member_notifications
       WHERE member_id = ?
       ORDER BY id DESC LIMIT 30`,
      [memberId]
    );

    const notifications: MemberNotificationRow[] = notifRows.map((n) => ({
      id: Number(n.id),
      memberId: Number(n.member_id),
      title: n.title,
      body: n.body,
      category: n.category === 'request_update' ? 'request_update' : 'message',
      isRead: Boolean(n.is_read),
      createdAt: n.created_at,
    }));
    const unreadNotificationCount = notifications.filter((n) => !n.isRead).length;

    const announcements = await this.listAnnouncements(true);

    return {
      profile: {
        memberId: Number(member.id),
        name: member.name,
        code: member.code,
        rfidUid: member.rfid_uid || '',
        username: account?.username || member.code.toLowerCase(),
        hasPin: Number(member.pin_count) > 0,
        leaveQuota: Number(account?.leave_quota ?? 12),
        classOrDept: account?.class_or_dept || 'Umum',
        advisorOrSupervisor: account?.advisor_or_supervisor || 'Admin Operasional',
        boundDeviceId: account?.bound_device_id || '',
        boundDeviceLabel: account?.bound_device_label || '',
        boundAt: account?.bound_at || null,
      },
      today: {
        isoDate: nowInfo.isoDate,
        dayDateLabel: nowInfo.dayDateLabel,
        state: !todayAtt
          ? 'not_checked_in'
          : todayAtt.check_out_at
            ? 'completed'
            : 'checked_in',
        checkInTime: todayAtt ? formatTimeTz(todayAtt.check_in_at) : '—',
        checkOutTime: todayAtt ? formatTimeTz(todayAtt.check_out_at) : '—',
        attendanceStatus: todayAtt ? (todayAtt.status === 'late' ? 'late' : 'on_time') : null,
        workMinutes: todayWorkMinutes,
      },
      month: targetMonth,
      monthlySummary: {
        presentDays: dateSet.size,
        onTimeDays,
        lateDays,
        approvedLeaveDays,
        totalWorkMinutes,
        overtimeMinutes,
      },
      history: monthRows.map((r) => ({
        id: Number(r.id),
        date: r.date,
        dayDateLabel: formatDayDateFromIso(r.date),
        checkInTime: formatTimeTz(r.check_in_at),
        checkOutTime: formatTimeTz(r.check_out_at),
        status: r.status === 'late' ? 'late' : 'on_time',
        source: r.source,
        note: r.note,
      })),
      requests: requestRows.map(mapRequestRow),
      announcements,
      notifications,
      unreadNotificationCount,
    };
  },

  async createUserRequest(
    memberId: number,
    input: {
      category: RequestCategory;
      title: string;
      targetDate: string;
      requestedTime: string;
      courseName: string;
      reason: string;
      attachmentName: string;
    }
  ): Promise<UserRequestRow> {
    const db = getDb();
    const sql =
      db.dialect === 'postgres'
        ? `INSERT INTO member_requests
           (member_id, category, title, target_date, requested_time, course_name, reason, attachment_name, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending') RETURNING id`
        : `INSERT INTO member_requests
           (member_id, category, title, target_date, requested_time, course_name, reason, attachment_name, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`;

    const res = await db.execute(sql, [
      memberId,
      input.category,
      input.title,
      input.targetDate,
      input.requestedTime,
      input.courseName,
      input.reason,
      input.attachmentName,
    ]);

    const id = res.lastInsertId
      ? Number(res.lastInsertId)
      : Number(
          (
            await db.query<{ id: number }>(
              'SELECT id FROM member_requests WHERE member_id = ? ORDER BY id DESC LIMIT 1',
              [memberId]
            )
          )[0]?.id ?? 0
        );

    const rows = await db.query<{
      id: number;
      member_id: number;
      category: string;
      title: string;
      target_date: string;
      requested_time: string;
      course_name: string;
      reason: string;
      attachment_name: string;
      status: string;
      admin_note: string;
      reviewed_at: string | null;
      created_at: string;
    }>(
      'SELECT id, member_id, category, title, target_date, requested_time, course_name, reason, attachment_name, status, admin_note, reviewed_at, created_at FROM member_requests WHERE id = ? LIMIT 1',
      [id]
    );

    return mapRequestRow(rows[0]);
  },

  async createRfidIssueReport(input: {
    memberCode: string;
    lastUid: string;
    note: string;
  }): Promise<UserRequestRow> {
    const db = getDb();
    const memberRows = await db.query<{ id: number; name: string; code: string }>(
      'SELECT id, name, code FROM members WHERE LOWER(code) = LOWER(?) LIMIT 1',
      [input.memberCode.trim()]
    );
    const member = memberRows[0];
    if (!member) {
      throw new Error('MEMBER_NOT_FOUND');
    }

    const nowInfo = getNowInAppTz();
    const reasonText = input.note.trim()
      ? input.note.trim().slice(0, 350)
      : 'Kartu RFID gagal dibaca lebih dari 3 kali berturut-turut di Kiosk.';

    return this.createUserRequest(Number(member.id), {
      category: 'rfid_issue',
      title: 'Laporan Kartu RFID Bermasalah',
      targetDate: nowInfo.isoDate,
      requestedTime: nowInfo.hhmm,
      courseName: input.lastUid.trim().slice(0, 60),
      reason: reasonText,
      attachmentName: '',
    });
  },

  async updateUserSecurity(
    memberId: number,
    input: {
      newUsername?: string;
      newPassword?: string;
      newPin?: string;
    }
  ): Promise<{
    usernameUpdated: boolean;
    passwordUpdated: boolean;
    pinUpdated: boolean;
    username: string;
  }> {
    const db = getDb();
    let usernameUpdated = false;
    let passwordUpdated = false;
    let pinUpdated = false;

    const existingAcc = await db.query<{ username: string }>(
      'SELECT username FROM member_accounts WHERE member_id = ? LIMIT 1',
      [memberId]
    );
    let currentUsername = existingAcc[0]?.username || '';

    if (input.newPin) {
      if (await isPinAlreadyUsed(input.newPin, memberId)) {
        throw new Error('DUPLICATE_PIN');
      }
      await pinAdapter.enroll(memberId, input.newPin);
      pinUpdated = true;
    }

    if (input.newUsername) {
      const cleanUser = input.newUsername.trim();
      const dup = await db.query<{ id: number }>(
        'SELECT id FROM member_accounts WHERE LOWER(username) = LOWER(?) AND member_id != ? LIMIT 1',
        [cleanUser, memberId]
      );
      if (dup.length > 0) {
        throw new Error('DUPLICATE_USERNAME');
      }
      if (existingAcc.length > 0) {
        await db.execute('UPDATE member_accounts SET username = ? WHERE member_id = ?', [
          cleanUser,
          memberId,
        ]);
      }
      currentUsername = cleanUser;
      usernameUpdated = true;
    }

    if (input.newPassword) {
      const hash = await hashPassword(input.newPassword);
      await db.execute('UPDATE member_accounts SET password_hash = ? WHERE member_id = ?', [
        hash,
        memberId,
      ]);
      passwordUpdated = true;
    }

    return { usernameUpdated, passwordUpdated, pinUpdated, username: currentUsername };
  },

  async exportPersonalCsv(memberId: number, monthParam?: string): Promise<{ filename: string; csv: string }> {
    const snapshot = await this.getUserPortalSnapshot(memberId, monthParam);
    const lines: string[] = [
      ['Hari & Tanggal', 'Tanggal ISO', 'Jam Masuk', 'Jam Pulang', 'Status', 'Sumber', 'Catatan']
        .map(escapeCsvCell)
        .join(','),
    ];

    for (const row of snapshot.history) {
      lines.push(
        [
          row.dayDateLabel,
          row.date,
          row.checkInTime,
          row.checkOutTime,
          row.status === 'on_time' ? 'Tepat waktu' : 'Terlambat',
          row.source === 'manual' ? 'Manual' : 'Kiosk',
          row.note || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    return {
      filename: `rekap-${snapshot.profile.code.toLowerCase()}-${snapshot.month}.csv`,
      csv: `\uFEFF${lines.join('\r\n')}`,
    };
  },

  async listAdminRequests(opts: {
    status?: 'all' | 'pending' | 'approved' | 'rejected';
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: UserRequestRow[];
    total: number;
    pendingCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const db = getDb();
    const page = Math.max(1, Math.floor(opts.page || 1));
    const pageSize = Math.min(50, Math.max(5, Math.floor(opts.pageSize || 10)));
    const offset = (page - 1) * pageSize;

    const status =
      opts.status === 'pending' || opts.status === 'approved' || opts.status === 'rejected'
        ? opts.status
        : 'all';
    const whereClause = status !== 'all' ? 'WHERE r.status = ?' : '';
    const params = status !== 'all' ? [status] : [];

    const [countRows, pendingRows] = await Promise.all([
      db.query<{ total: number | string }>(
        `SELECT COUNT(*) AS total FROM member_requests r ${whereClause}`,
        params
      ),
      db.query<{ total: number | string }>(
        "SELECT COUNT(*) AS total FROM member_requests WHERE status = 'pending'"
      ),
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    const pendingCount = Number(pendingRows[0]?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const rows = await db.query<{
      id: number;
      member_id: number;
      member_name: string;
      member_code: string;
      category: string;
      title: string;
      target_date: string;
      requested_time: string;
      course_name: string;
      reason: string;
      attachment_name: string;
      status: string;
      admin_note: string;
      reviewed_at: string | null;
      created_at: string;
    }>(
      `SELECT r.id, r.member_id, m.name AS member_name, m.code AS member_code,
              r.category, r.title, r.target_date, r.requested_time, r.course_name,
              r.reason, r.attachment_name, r.status, r.admin_note, r.reviewed_at, r.created_at
       FROM member_requests r
       INNER JOIN members m ON m.id = r.member_id
       ${whereClause}
       ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.id DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    return {
      items: rows.map(mapRequestRow),
      total,
      pendingCount,
      page: Math.min(page, totalPages),
      pageSize,
      totalPages,
    };
  },

  async reviewAdminRequest(
    requestId: number,
    adminId: number,
    input: {
      status: 'approved' | 'rejected';
      adminNote: string;
      applyToAttendance?: boolean;
    }
  ): Promise<UserRequestRow> {
    const db = getDb();
    const existingRows = await db.query<{
      id: number;
      member_id: number;
      category: string;
      title: string;
      target_date: string;
      requested_time: string;
      status: string;
    }>(
      'SELECT id, member_id, category, title, target_date, requested_time, status FROM member_requests WHERE id = ? LIMIT 1',
      [requestId]
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new Error('REQUEST_NOT_FOUND');
    }

    const reviewedAt = new Date().toISOString();
    await db.execute(
      `UPDATE member_requests
       SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = ?
       WHERE id = ?`,
      [input.status, input.adminNote, adminId, reviewedAt, requestId]
    );

    // If newly approved annual leave, deduct quota
    if (
      existing.status !== 'approved' &&
      input.status === 'approved' &&
      existing.category === 'annual_leave'
    ) {
      await db.execute(
        `UPDATE member_accounts
         SET leave_quota = CASE WHEN leave_quota > 0 THEN leave_quota - 1 ELSE 0 END
         WHERE member_id = ?`,
        [existing.member_id]
      );
    } else if (
      existing.status === 'approved' &&
      input.status === 'rejected' &&
      existing.category === 'annual_leave'
    ) {
      await db.execute(
        `UPDATE member_accounts
         SET leave_quota = leave_quota + 1
         WHERE member_id = ?`,
        [existing.member_id]
      );
    }

    // If approved correction with valid HH:MM, optionally update or insert check-out/check-in
    if (
      input.status === 'approved' &&
      input.applyToAttendance !== false &&
      existing.category === 'correction' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(existing.requested_time.trim())
    ) {
      const attRows = await db.query<{ id: number; check_in_at: string; check_out_at: string | null }>(
        'SELECT id, check_in_at, check_out_at FROM attendances WHERE member_id = ? AND date = ? ORDER BY id DESC LIMIT 1',
        [existing.member_id, existing.target_date]
      );
      const targetIso = buildIsoInTz(existing.target_date, existing.requested_time.trim());
      if (attRows[0]) {
        await db.execute(
          `UPDATE attendances SET check_out_at = ?, source = 'manual', note = ? WHERE id = ?`,
          [
            targetIso,
            `Disetujui pengajuan #${requestId}: ${input.adminNote || existing.title}`,
            attRows[0].id,
          ]
        );
      } else {
        await db.execute(
          `INSERT INTO attendances (member_id, date, check_in_at, status, source, note)
           VALUES (?, ?, ?, 'on_time', 'manual', ?)`,
          [
            existing.member_id,
            existing.target_date,
            targetIso,
            `Disetujui pengajuan #${requestId}: ${input.adminNote || existing.title}`,
          ]
        );
      }
    }

    // Notify member about request review update
    const notifTitle = `${existing.title} ${input.status === 'approved' ? 'Disetujui' : 'Ditolak'}`;
    const notifBody =
      input.adminNote ||
      (input.status === 'approved'
        ? `Pengajuan Anda untuk ${formatDayDateFromIso(existing.target_date)} telah disetujui.`
        : `Pengajuan Anda untuk ${formatDayDateFromIso(existing.target_date)} ditolak oleh Admin.`);
    const unreadFlag = db.dialect === 'postgres' ? false : 0;
    await db.execute(
      `INSERT INTO member_notifications (member_id, title, body, category, is_read, created_by)
       VALUES (?, ?, ?, 'request_update', ?, ?)`,
      [existing.member_id, notifTitle.slice(0, 140), notifBody.slice(0, 400), unreadFlag, adminId]
    );

    const updatedRows = await db.query<{
      id: number;
      member_id: number;
      member_name: string;
      member_code: string;
      category: string;
      title: string;
      target_date: string;
      requested_time: string;
      course_name: string;
      reason: string;
      attachment_name: string;
      status: string;
      admin_note: string;
      reviewed_at: string | null;
      created_at: string;
    }>(
      `SELECT r.id, r.member_id, m.name AS member_name, m.code AS member_code,
              r.category, r.title, r.target_date, r.requested_time, r.course_name,
              r.reason, r.attachment_name, r.status, r.admin_note, r.reviewed_at, r.created_at
       FROM member_requests r
       INNER JOIN members m ON m.id = r.member_id
       WHERE r.id = ? LIMIT 1`,
      [requestId]
    );

    return mapRequestRow(updatedRows[0]);
  },

  async getPendingAlertsCount(): Promise<number> {
    const db = getDb();
    const rows = await db.query<{ total: number | string }>(
      "SELECT COUNT(*) AS total FROM member_requests WHERE status = 'pending'"
    );
    return Number(rows[0]?.total ?? 0);
  },

  async sendAdminMessage(
    adminId: number,
    input: { target: 'all' | number; title: string; body: string }
  ): Promise<{ sentCount: number; targetName: string }> {
    const db = getDb();
    const unreadFlag = db.dialect === 'postgres' ? false : 0;
    const activeVal = db.dialect === 'postgres' ? true : 1;

    if (input.target === 'all') {
      const members = await db.query<{ id: number }>(
        'SELECT id FROM members WHERE is_active = ?',
        [activeVal]
      );
      for (const m of members) {
        await db.execute(
          `INSERT INTO member_notifications (member_id, title, body, category, is_read, created_by)
           VALUES (?, ?, ?, 'message', ?, ?)`,
          [Number(m.id), input.title, input.body, unreadFlag, adminId]
        );
      }
      return { sentCount: members.length, targetName: 'Semua Anggota Aktif' };
    }

    const memberRows = await db.query<{ id: number; name: string; code: string }>(
      'SELECT id, name, code FROM members WHERE id = ? LIMIT 1',
      [input.target]
    );
    if (memberRows.length === 0) {
      throw new Error('MEMBER_NOT_FOUND');
    }

    await db.execute(
      `INSERT INTO member_notifications (member_id, title, body, category, is_read, created_by)
       VALUES (?, ?, ?, 'message', ?, ?)`,
      [input.target, input.title, input.body, unreadFlag, adminId]
    );
    return {
      sentCount: 1,
      targetName: `${memberRows[0].name} (${memberRows[0].code})`,
    };
  },

  async listAdminMessages(): Promise<MemberNotificationRow[]> {
    const db = getDb();
    const rows = await db.query<{
      id: number;
      member_id: number;
      member_name: string;
      member_code: string;
      title: string;
      body: string;
      category: string;
      is_read: number | boolean;
      created_at: string;
    }>(
      `SELECT n.id, n.member_id, m.name AS member_name, m.code AS member_code,
              n.title, n.body, n.category, n.is_read, n.created_at
       FROM member_notifications n
       INNER JOIN members m ON m.id = n.member_id
       WHERE n.category = 'message'
       ORDER BY n.id DESC
       LIMIT 40`
    );
    return rows.map((r) => ({
      id: Number(r.id),
      memberId: Number(r.member_id),
      memberName: r.member_name,
      memberCode: r.member_code,
      title: r.title,
      body: r.body,
      category: 'message',
      isRead: Boolean(r.is_read),
      createdAt: r.created_at,
    }));
  },

  async markUserNotificationsRead(memberId: number): Promise<void> {
    const db = getDb();
    const readVal = db.dialect === 'postgres' ? true : 1;
    await db.execute('UPDATE member_notifications SET is_read = ? WHERE member_id = ?', [
      readVal,
      memberId,
    ]);
  },

  async listAnnouncements(onlyActive = false): Promise<AnnouncementRow[]> {
    const db = getDb();
    const activeVal = db.dialect === 'postgres' ? 'TRUE' : '1';
    const sql = onlyActive
      ? `SELECT id, title, body, is_active, created_at FROM announcements WHERE is_active = ${activeVal} ORDER BY id DESC LIMIT 10`
      : 'SELECT id, title, body, is_active, created_at FROM announcements ORDER BY id DESC LIMIT 25';
    const rows = await db.query<{
      id: number;
      title: string;
      body: string;
      is_active: number | boolean;
      created_at: string;
    }>(sql);
    return rows.map((r) => ({
      id: Number(r.id),
      title: r.title,
      body: r.body,
      isActive: Boolean(r.is_active),
      createdAt: r.created_at,
    }));
  },

  async createAnnouncement(
    adminId: number,
    input: { title: string; body: string }
  ): Promise<AnnouncementRow> {
    const db = getDb();
    const activeVal = db.dialect === 'postgres' ? true : 1;
    const sql =
      db.dialect === 'postgres'
        ? 'INSERT INTO announcements (title, body, is_active, created_by) VALUES (?, ?, ?, ?) RETURNING id'
        : 'INSERT INTO announcements (title, body, is_active, created_by) VALUES (?, ?, ?, ?)';
    const res = await db.execute(sql, [input.title, input.body, activeVal, adminId]);
    const id = res.lastInsertId
      ? Number(res.lastInsertId)
      : Number(
          (await db.query<{ id: number }>('SELECT id FROM announcements ORDER BY id DESC LIMIT 1'))[0]
            ?.id ?? 0
        );
    const rows = await db.query<{
      id: number;
      title: string;
      body: string;
      is_active: number | boolean;
      created_at: string;
    }>('SELECT id, title, body, is_active, created_at FROM announcements WHERE id = ? LIMIT 1', [id]);
    const r = rows[0];
    return {
      id: Number(r.id),
      title: r.title,
      body: r.body,
      isActive: Boolean(r.is_active),
      createdAt: r.created_at,
    };
  },

  async setAnnouncementActive(id: number, isActive: boolean): Promise<void> {
    const db = getDb();
    const flag = db.dialect === 'postgres' ? isActive : isActive ? 1 : 0;
    await db.execute('UPDATE announcements SET is_active = ? WHERE id = ?', [flag, id]);
  },

  async deleteAnnouncement(id: number): Promise<void> {
    const db = getDb();
    await db.execute('DELETE FROM announcements WHERE id = ?', [id]);
  },

  async buildReportExport(opts: {
    format: 'csv' | 'xlsx';
    period: 'daily' | 'monthly';
    date?: string;
    month?: string;
  }): Promise<{
    filename: string;
    contentType: string;
    body: Buffer | string;
  }> {
    const summary = await attendanceRepository.getReportSummary({
      period: opts.period,
      date: opts.date,
      month: opts.month,
    });

    const formatMinutes = (mins: number) => {
      if (!mins || mins <= 0) return '0j 0m';
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return `${h}j ${m}m`;
    };

    if (opts.format === 'csv') {
      const header =
        summary.period === 'daily'
          ? ['Nama', 'Kode', 'Periode', 'Jam Masuk', 'Jam Pulang', 'Status', 'Durasi Kerja']
          : ['Nama', 'Kode', 'Periode', 'Hadir (Hari)', 'Tepat Waktu', 'Terlambat', 'Koreksi Manual', 'Durasi Kerja'];

      const lines = [header.map(escapeCsvCell).join(',')];
      for (const r of summary.items) {
        const row =
          summary.period === 'daily'
            ? [
                r.name,
                r.code,
                summary.periodLabel,
                r.lastCheckIn,
                r.lastCheckOut,
                r.lastStatus === 'on_time'
                  ? 'Tepat waktu'
                  : r.lastStatus === 'late'
                    ? 'Terlambat'
                    : 'Belum hadir',
                formatMinutes(r.workMinutes),
              ]
            : [
                r.name,
                r.code,
                summary.periodLabel,
                r.presentDays,
                r.onTimeDays,
                r.lateDays,
                r.manualCount,
                formatMinutes(r.workMinutes),
              ];
        lines.push(row.map(escapeCsvCell).join(','));
      }

      return {
        filename: `rekap-absensi-${summary.period}-${summary.targetKey}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: `\uFEFF${lines.join('\r\n')}`,
      };
    }

    // XLSX export via ExcelJS
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Rekap Absensi', {
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    ws.mergeCells('A1:G1');
    const titleCell = ws.getCell('A1');
    titleCell.value = `REKAP ABSENSI (${summary.period === 'daily' ? 'HARIAN' : 'BULANAN'}) — ${summary.periodLabel}`;
    titleCell.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(1).height = 24;

    ws.mergeCells('A2:G2');
    const summaryCell = ws.getCell('A2');
    summaryCell.value = `Aktif: ${summary.totals.activeMembers} | Hadir: ${summary.totals.totalPresent} | Tepat Waktu: ${summary.totals.totalOnTime} | Terlambat: ${summary.totals.totalLate} | Durasi Total: ${formatMinutes(summary.totals.totalWorkMinutes)}`;
    summaryCell.font = { size: 10, color: { argb: 'FF334155' } };
    summaryCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    ws.getRow(2).height = 19;

    const hdr =
      summary.period === 'daily'
        ? ['Nama Anggota', 'Kode', 'Jam Masuk', 'Jam Pulang', 'Status', 'Koreksi Manual', 'Durasi Kerja']
        : ['Nama Anggota', 'Kode', 'Hadir (Hari)', 'Tepat Waktu', 'Terlambat', 'Koreksi Manual', 'Durasi Kerja'];

    const hdrRow = ws.getRow(3);
    hdrRow.values = hdr;
    hdrRow.height = 22;
    hdrRow.eachCell((cell) => {
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
    });

    summary.items.forEach((r, idx) => {
      const row = ws.getRow(idx + 4);
      row.values =
        summary.period === 'daily'
          ? [
              r.name,
              r.code,
              r.lastCheckIn,
              r.lastCheckOut,
              r.lastStatus === 'on_time'
                ? 'Tepat waktu'
                : r.lastStatus === 'late'
                  ? 'Terlambat'
                  : 'Belum hadir',
              r.manualCount,
              formatMinutes(r.workMinutes),
            ]
          : [
              r.name,
              r.code,
              r.presentDays,
              r.onTimeDays,
              r.lateDays,
              r.manualCount,
              formatMinutes(r.workMinutes),
            ];
      row.height = 20;
      row.eachCell((cell, col) => {
        cell.font = { size: 9.5 };
        cell.alignment = { vertical: 'middle', horizontal: col <= 2 ? 'left' : 'center' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });
    });

    ws.columns = [
      { width: 26 },
      { width: 14 },
      { width: 15 },
      { width: 15 },
      { width: 16 },
      { width: 16 },
      { width: 16 },
    ];

    const arrayBuf = await wb.xlsx.writeBuffer();
    return {
      filename: `rekap-absensi-${summary.period}-${summary.targetKey}.xlsx`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      body: Buffer.from(arrayBuf),
    };
  },
};
