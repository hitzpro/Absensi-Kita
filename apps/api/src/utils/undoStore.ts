import crypto from 'crypto';
import { getDb } from '../db/connection.js';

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

const UNDO_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_ENTRIES = 150;
const entries = new Map<string, StoredUndoEntry>();

let tableEnsured = false;

async function ensureUndoTable(): Promise<void> {
  if (tableEnsured) return;
  try {
    const db = getDb();
    await db.execRaw(
      db.dialect === 'postgres'
        ? `CREATE TABLE IF NOT EXISTS undo_snapshots (
            token VARCHAR(64) PRIMARY KEY,
            admin_id INTEGER NOT NULL,
            kind VARCHAR(32) NOT NULL,
            payload_json TEXT NOT NULL,
            expires_at BIGINT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );`
        : `CREATE TABLE IF NOT EXISTS undo_snapshots (
            token TEXT PRIMARY KEY,
            admin_id INTEGER NOT NULL,
            kind TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            expires_at INTEGER NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );`
    );
    tableEnsured = true;
  } catch {
    // non-fatal, fallback to memory map
  }
}

function pruneMemoryExpired(): void {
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

export async function saveUndoSnapshot(
  adminId: number,
  payload: UndoPayload
): Promise<string> {
  pruneMemoryExpired();
  const token = crypto.randomBytes(18).toString('base64url');
  const expiresAt = Date.now() + UNDO_TTL_MS;

  entries.set(token, { token, adminId, payload, expiresAt });

  try {
    await ensureUndoTable();
    const db = getDb();
    await db.execute(
      `INSERT INTO undo_snapshots (token, admin_id, kind, payload_json, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
      [token, adminId, payload.kind, JSON.stringify(payload), expiresAt]
    );
    // Clean expired DB rows opportunistically
    void db
      .execute('DELETE FROM undo_snapshots WHERE expires_at <= ?', [Date.now()])
      .catch(() => {});
  } catch {
    // in-memory copy already stored
  }

  return token;
}

export async function getUndoSnapshot(
  token: string,
  adminId: number
): Promise<UndoPayload | null> {
  pruneMemoryExpired();
  const mem = entries.get(token);
  if (mem && mem.adminId === adminId && mem.expiresAt > Date.now()) {
    return mem.payload;
  }

  try {
    await ensureUndoTable();
    const db = getDb();
    const rows = await db.query<{
      admin_id: number;
      payload_json: string;
      expires_at: number | string;
    }>(
      'SELECT admin_id, payload_json, expires_at FROM undo_snapshots WHERE token = ? LIMIT 1',
      [token]
    );
    const row = rows[0];
    if (!row) return null;
    if (Number(row.admin_id) !== Number(adminId)) return null;
    if (Number(row.expires_at) <= Date.now()) {
      await db.execute('DELETE FROM undo_snapshots WHERE token = ?', [token]).catch(() => {});
      return null;
    }
    const parsed = JSON.parse(row.payload_json) as UndoPayload;
    return parsed;
  } catch {
    return null;
  }
}

export async function deleteUndoSnapshot(token: string): Promise<void> {
  entries.delete(token);
  try {
    await ensureUndoTable();
    const db = getDb();
    await db.execute('DELETE FROM undo_snapshots WHERE token = ?', [token]);
  } catch {
    // ignore cleanup failure
  }
}
