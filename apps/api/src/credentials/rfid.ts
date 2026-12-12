import { getDb } from '../db/connection.js';
import { hmacPin } from '../utils/crypto.js';
import type { CredentialAdapter, IdentifiedMember } from './types.js';

const RFID_RE = /^[A-Za-z0-9:_-]{3,48}$/;

export function normalizeRfidUid(rawUid: string): string {
  return rawUid.trim().toUpperCase();
}

export function isValidRfidUid(rawUid: string): boolean {
  return RFID_RE.test(rawUid.trim());
}

export async function isRfidAlreadyUsed(
  rawUid: string,
  excludeMemberId?: number
): Promise<boolean> {
  const uid = normalizeRfidUid(rawUid);
  if (!RFID_RE.test(uid)) return false;

  const db = getDb();
  const activeFlag = db.dialect === 'postgres' ? true : 1;
  const hash = `rfid:${hmacPin(`rfid:${uid}`)}`;

  const rows = await db.query<{ member_id: number }>(
    'SELECT member_id FROM credentials WHERE type = ? AND is_active = ? AND secret_hash = ?',
    ['rfid', activeFlag, hash]
  );
  return rows.some((r) => Number(r.member_id) !== excludeMemberId);
}

export const rfidAdapter: CredentialAdapter = {
  type: 'rfid',

  async identify(rawInput: string): Promise<IdentifiedMember | null> {
    const uid = normalizeRfidUid(rawInput);
    if (!RFID_RE.test(uid)) return null;

    const db = getDb();
    const activeFlag = db.dialect === 'postgres' ? true : 1;
    const lookupHash = `rfid:${hmacPin(`rfid:${uid}`)}`;

    const rows = await db.query<{
      member_id: number;
      name: string;
      code: string;
      member_active: number | boolean;
    }>(
      `SELECT m.id AS member_id, m.name, m.code, m.is_active AS member_active
       FROM credentials c
       INNER JOIN members m ON m.id = c.member_id
       WHERE c.type = ? AND c.is_active = ? AND c.secret_hash = ?
       LIMIT 1`,
      ['rfid', activeFlag, lookupHash]
    );

    const match = rows[0];
    if (!match) return null;

    return {
      id: Number(match.member_id),
      name: match.name,
      code: match.code,
      isActive: Boolean(match.member_active),
    };
  },

  async enroll(memberId: number, secret: string): Promise<void> {
    const uid = normalizeRfidUid(secret);
    if (!RFID_RE.test(uid)) {
      throw new Error('INVALID_RFID_FORMAT');
    }

    const db = getDb();
    const activeVal = db.dialect === 'postgres' ? true : 1;
    const inactiveVal = db.dialect === 'postgres' ? false : 0;

    await db.execute(
      'UPDATE credentials SET is_active = ? WHERE member_id = ? AND type = ?',
      [inactiveVal, memberId, 'rfid']
    );

    const hashed = `rfid:${hmacPin(`rfid:${uid}`)}`;
    await db.execute(
      'INSERT INTO credentials (member_id, type, secret_hash, is_active) VALUES (?, ?, ?, ?)',
      [memberId, 'rfid', hashed, activeVal]
    );
    await db.execute('UPDATE members SET rfid_uid = ? WHERE id = ?', [uid, memberId]);
  },

  async revoke(memberId: number): Promise<void> {
    const db = getDb();
    const inactiveVal = db.dialect === 'postgres' ? false : 0;
    await db.execute(
      'UPDATE credentials SET is_active = ? WHERE member_id = ? AND type = ?',
      [inactiveVal, memberId, 'rfid']
    );
    await db.execute('UPDATE members SET rfid_uid = ? WHERE id = ?', ['', memberId]);
  },
};
