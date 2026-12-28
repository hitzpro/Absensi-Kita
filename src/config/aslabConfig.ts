export type AslabRole = 'PJ' | 'PJL' | 'PENILAI';

export interface AslabShiftDefinition {
  shiftNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  isBreak?: boolean;
  isBuiltInBreak?: boolean;
  isCompletedShift?: boolean;
  breakLabel?: string;
}

export interface AslabSettings {
  lateLimitMinutes: number;
  defaultRowsCount: number;
  maxAssignPerShift: number;
  atLateGraceMinutes?: number;
  completedShifts?: Record<string, boolean>;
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

export const ASLAB_ALL_SHIFTS: AslabShiftDefinition[] = [
  { shiftNumber: 1, label: 'Shift 1', startTime: '07:30', endTime: '09:30', startMinutes: 450, endMinutes: 570 },
  { shiftNumber: 2, label: 'Shift 2', startTime: '09:30', endTime: '11:30', startMinutes: 570, endMinutes: 690 },
  { shiftNumber: 3, label: 'Shift 3', startTime: '11:30', endTime: '13:30', startMinutes: 690, endMinutes: 810 },
  { shiftNumber: 4, label: 'Shift 4', startTime: '13:30', endTime: '15:30', startMinutes: 810, endMinutes: 930 },
  { shiftNumber: 5, label: 'Shift 5', startTime: '15:30', endTime: '17:30', startMinutes: 930, endMinutes: 1050 },
];

export const ASLAB_ROW_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export const STORAGE_ASLAB_MODE = 'oa_aslab_mode_v1';

export function readLocalAslabMode(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_ASLAB_MODE);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function writeLocalAslabMode(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_ASLAB_MODE, String(enabled));
  } catch {
    // ignore storage errors
  }
}

const ASLAB_WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const ASLAB_WEEKDAY_NAMES_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const;

export function getDayOfWeekFromIso(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return new Date().getDay();
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay(); // 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat
}

export function getAslabShiftKey(weekdayKey: string, shiftNumber: number): string {
  return `${weekdayKey}:${shiftNumber}`;
}

/**
 * Senin–Sabtu aktif:
 * - Senin, Selasa, Rabu, Kamis, Sabtu: Shift 1, 2, 3, 4, 5
 * - Jumat: Shift 1, 2, 4, 5 aktif; Shift 3 tetap tampil sebagai Jam Kos / Istirahat (disabled)
 * - Shift yang ditandai tamat (completedShifts[weekdayKey:shiftNumber]) juga menjadi Jam Kos permanen
 * - Minggu: Libur (kosong)
 */
export function getActiveShiftsForDate(
  isoDate: string,
  completedShifts?: Record<string, boolean>
): {
  isHoliday: boolean;
  isFriday: boolean;
  weekdayKey: string;
  weekdayName: string;
  shifts: AslabShiftDefinition[];
} {
  const dow = getDayOfWeekFromIso(isoDate);
  const weekdayKey = ASLAB_WEEKDAY_KEYS[dow] || 'mon';
  const weekdayName = ASLAB_WEEKDAY_NAMES_ID[dow] || 'Senin';

  if (dow === 0) {
    return { isHoliday: true, isFriday: false, weekdayKey, weekdayName, shifts: [] };
  }

  const isFriday = dow === 5;
  const shifts = ASLAB_ALL_SHIFTS.map((s) => {
    if (isFriday && s.shiftNumber === 3) {
      return {
        ...s,
        isBreak: true,
        isBuiltInBreak: true,
        breakLabel: 'Istirahat / Jam Kos',
      };
    }
    const shiftKey = getAslabShiftKey(weekdayKey, s.shiftNumber);
    if (completedShifts && completedShifts[shiftKey]) {
      return {
        ...s,
        isBreak: true,
        isCompletedShift: true,
        breakLabel: 'Jam Kos (Shift Tamat)',
      };
    }
    return s;
  });

  return {
    isHoliday: false,
    isFriday,
    weekdayKey,
    weekdayName,
    shifts,
  };
}

export function parseTimeToMinutes(hhmm: string | undefined): number | null {
  if (!hhmm) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Evaluates whether a check-in time is late STRICTLY for the given shift.
 * - Arrived before or within `lateLimitMinutes` of this shift's start: NOT late (even if they were late for an earlier shift).
 * - Arrived AFTER `startMinutes + lateLimitMinutes` AND BEFORE `endMinutes`: LATE for THIS shift only.
 * - Arrived AT OR AFTER `endMinutes`: arrived after this shift already ended (`checkedInAfterShift: true`).
 */
export function evaluateShiftLateness(
  checkInTime: string | undefined,
  shift: AslabShiftDefinition,
  lateLimitMinutes: number
): { isLate: boolean; lateByMinutes: number; checkedInAfterShift: boolean } {
  const mins = parseTimeToMinutes(checkInTime);
  if (mins === null) return { isLate: false, lateByMinutes: 0, checkedInAfterShift: false };

  if (mins >= shift.endMinutes) {
    return { isLate: false, lateByMinutes: 0, checkedInAfterShift: true };
  }

  const diff = mins - shift.startMinutes;
  if (diff > lateLimitMinutes) {
    return { isLate: true, lateByMinutes: diff, checkedInAfterShift: false };
  }

  return { isLate: false, lateByMinutes: Math.max(0, diff), checkedInAfterShift: false };
}

/**
 * Smart lab row distribution with comma-separated row labels:
 * Example: 5 rows (A-E) with 2 evaluators -> ['A, B, E1', 'C, D, E2']
 * Example: 4 rows (A-D) with 2 evaluators -> ['A, B', 'C, D']
 * Example: 5 rows (A-E) with 3 evaluators -> ['A, D', 'B, E1', 'C, E2']
 * Example: 6 rows (A-F) with 4 evaluators -> ['A, E1', 'B, E2', 'C, F1', 'D, F2']
 * Example: 5 rows (A-E) with 5 evaluators -> ['A', 'B', 'C', 'D', 'E']
 */
export function distributeLabRows(rowsCount: number, evaluatorCount: number): string[] {
  const safeRows = Math.min(6, Math.max(1, Math.floor(rowsCount)));
  if (evaluatorCount <= 0) return [];
  const letters = ASLAB_ROW_LETTERS.slice(0, safeRows);

  if (evaluatorCount >= safeRows) {
    return Array.from({ length: evaluatorCount }, (_, idx) => letters[idx] || '');
  }

  const base = Math.floor(safeRows / evaluatorCount);
  const rem = safeRows % evaluatorCount;

  const assigned: string[][] = [];
  let cursor = 0;
  for (let i = 0; i < evaluatorCount; i++) {
    const chunk = letters.slice(cursor, cursor + base);
    assigned.push([...chunk]);
    cursor += base;
  }

  if (rem === 0) {
    return assigned.map((parts) => parts.join(', '));
  }

  const leftovers = letters.slice(cursor);

  if (rem === 1) {
    const shared = leftovers[0];
    return assigned.map((parts, i) => [...parts, `${shared}${i + 1}`].join(', '));
  }

  const baseGroupSize = Math.floor(evaluatorCount / rem);
  const extraGroups = evaluatorCount % rem;
  let evalIdx = 0;

  for (let r = 0; r < rem; r++) {
    const rowChar = leftovers[r];
    const groupSize = baseGroupSize + (r >= rem - extraGroups ? 1 : 0);
    if (groupSize <= 1 && evalIdx < evaluatorCount) {
      assigned[evalIdx].push(rowChar);
      evalIdx += 1;
    } else {
      for (let part = 1; part <= groupSize && evalIdx < evaluatorCount; part++) {
        assigned[evalIdx].push(`${rowChar}${part}`);
        evalIdx += 1;
      }
    }
  }

  return assigned.map((parts) => parts.join(', '));
}

/**
 * Extracts the backup helper assistant's name from backup notes like
 * "Dibackup wakhid", "Backup wakhid", or "BU wakhid".
 */
export function extractBackupHelperName(note: string | null | undefined): string {
  return (note || '')
    .trim()
    .replace(/^(dibackup|backup|bu)\s+/i, '')
    .trim();
}

/**
 * Formats cumulative daily shift assignments ready to copy/paste.
 */
export function formatAslabCopyText(archive: AslabDailyArchive): string {
  const shiftNumbers = Object.keys(archive.shifts || {})
    .map(Number)
    .filter((n) => Number.isFinite(n) && archive.shifts[String(n)]?.members?.length > 0)
    .sort((a, b) => a - b);

  if (shiftNumbers.length === 0) return '';

  const headerLine = archive.dayLabel.replace(/^hari\s+/i, '').trim();
  const blocks: string[] = [headerLine];

  for (const num of shiftNumbers) {
    const shift = archive.shifts[String(num)];
    if (!shift || shift.members.length === 0) continue;

    const sortedMembers = [...shift.members].sort((a, b) => {
      const rank = (r: AslabRole) => (r === 'PJ' ? 0 : r === 'PJL' ? 1 : 2);
      const diff = rank(a.role) - rank(b.role);
      if (diff !== 0) return diff;
      return (a.rowLabel || '').localeCompare(b.rowLabel || '');
    });

    const lines = [`Shift ${num} :`];
    for (const m of sortedMembers) {
      const roleText = m.role === 'PENILAI' ? m.rowLabel || 'Penilai' : m.role;
      if (m.isBackup) {
        const helperName = extractBackupHelperName(m.note);
        if (helperName) {
          lines.push(`${helperName} - ${roleText} ( BU ${m.name} )`);
        } else {
          lines.push(`${m.name} - ${roleText} ( BU )`);
        }
      } else {
        const suffix = m.note.trim() ? ` (${m.note.trim()})` : '';
        lines.push(`${m.name} - ${roleText}${suffix}`);
      }
    }
    blocks.push(lines.join('\n'));
  }

  return blocks.join('\n\n');
}
