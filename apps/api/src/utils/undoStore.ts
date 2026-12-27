import crypto from 'crypto';

export type UndoKind =
  | 'schedule_slot'
  | 'schedule_all'
  | 'attendance'
  | 'member'
  | 'announcement';

export interface ScheduleSlotSnapshot {
  id: number;
  member_id: number;
  day_key: string;
  shift_number: number;
  time_range: string;
  lab_name: string;
  course_info: string;
  assistant_name: string;
  default_role: string;
}

export interface AttendanceSnapshot {
  id: number;
  member_id: number;
  date: string;
  check_in_at: string;
  check_out_at: string | null;
  status: string;
  source: string;
  note: string | null;
  location_lat?: number | null;
  location_lng?: number | null;
  location_accuracy?: number | null;
  location_captured_at?: string | null;
}

export interface MemberSnapshot {
  member: {
    id: number;
    name: string;
    code: string;
    is_active: number | boolean;
    created_at: string;
  };
  accounts: Array<Record<string, unknown>>;
  credentials: Array<Record<string, unknown>>;
  schedules: ScheduleSlotSnapshot[];
  attendances: AttendanceSnapshot[];
  requests: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
}

export interface AnnouncementSnapshot {
  id: number;
  title: string;
  body: string;
  tone: string;
  is_active: number | boolean;
  created_by: number | null;
  created_at: string;
  expires_at: string | null;
}

export type UndoPayload =
  | { kind: 'schedule_slot'; slot: ScheduleSlotSnapshot }
  | { kind: 'schedule_all'; slots: ScheduleSlotSnapshot[] }
  | { kind: 'attendance'; row: AttendanceSnapshot }
  | { kind: 'member'; data: MemberSnapshot }
  | { kind: 'announcement'; row: AnnouncementSnapshot };

interface StoredUndoEntry {
  token: string;
  adminId: number;
  payload: UndoPayload;
  expiresAt: number;
}

const UNDO_TTL_MS = 2 * 60 * 1000; // 2 minutes
const MAX_ENTRIES = 100;
const entries = new Map<string, StoredUndoEntry>();

function pruneExpired(): void {
  const now = Date.now();
  for (const [token, entry] of entries.entries()) {
    if (entry.expiresAt <= now) {
      entries.delete(token);
    }
  }
  while (entries.size > MAX_ENTRIES) {
    const oldestKey = entries.keys().next().value;
    if (!oldestKey) break;
    entries.delete(oldestKey);
  }
}

export function saveUndoSnapshot(adminId: number, payload: UndoPayload): string {
  pruneExpired();
  const token = crypto.randomBytes(18).toString('base64url');
  entries.set(token, {
    token,
    adminId,
    payload,
    expiresAt: Date.now() + UNDO_TTL_MS,
  });
  return token;
}

export function consumeUndoSnapshot(
  token: string,
  adminId: number
): UndoPayload | null {
  pruneExpired();
  const entry = entries.get(token);
  if (!entry) return null;
  if (entry.adminId !== adminId) return null;
  entries.delete(token);
  return entry.payload;
}
