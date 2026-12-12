import { env } from '../config/env.js';
import { getDb } from '../db/connection.js';
import { hashPassword, hmacPin, verifyPassword } from '../utils/crypto.js';
import type { CredentialAdapter, IdentifiedMember } from './types.js';

const PIN_RE = /^\d{4}$/;

interface PinCredentialRow {
  credential_id: number;
  member_id: number;
  name: string;
  code: string;
  member_active: number | boolean;
  secret_hash: string;
}

export async function hashPinSecret(rawPin: string): Promise<string> {
  if (env.security.hasConfiguredPepper) {
    return `hmac:${hmacPin(rawPin)}`;
  }
  return hashPassword(rawPin);
}

export async function isPinAlreadyUsed(rawPin: string, excludeMemberId?: number): Promise<boolean> {
  if (!PIN_RE.test(rawPin)) return false;
  const db = getDb();

  if (env.security.hasConfiguredPepper) {
    const hash = `hmac:${hmacPin(rawPin)}`;
    const rows = await db.query<{ member_id: number }>(
      'SELECT member_id FROM credentials WHERE type = ? AND is_active = ? AND secret_hash = ?',
      ['pin', db.dialect === 'postgres' ? true : 1, hash]
    );
    return rows.some((r) => r.member_id !== excludeMemberId);
  }

  const rows = await db.query<{ member_id: number; secret_hash: string }>(
    'SELECT member_id, secret_hash FROM credentials WHERE type = ? AND is_active = ?',
    ['pin', db.dialect === 'postgres' ? true : 1]
  );

  for (const row of rows) {
    if (excludeMemberId && row.member_id === excludeMemberId) continue;
    if (row.secret_hash.startsWith('hmac:')) {
      if (row.secret_hash === `hmac:${hmacPin(rawPin)}`) return true;
    } else if (await verifyPassword(rawPin, row.secret_hash)) {
      return true;
    }
  }
  return false;
}

export const pinAdapter: CredentialAdapter = {
  type: 'pin',

  async identify(rawInput: string): Promise<IdentifiedMember | null> {
    const pin = rawInput.trim();
    if (!PIN_RE.test(pin)) return null;

    const db = getDb();
    const activeFlag = db.dialect === 'postgres' ? true : 1;

    if (env.security.hasConfiguredPepper) {
      const lookupHash = `hmac:${hmacPin(pin)}`;
      const rows = await db.query<PinCredentialRow>(
        `SELECT c.id AS credential_id, m.id AS member_id, m.name, m.code, m.is_active AS member_active, c.secret_hash
         FROM credentials c
         INNER JOIN members m ON m.id = c.member_id
         WHERE c.type = ? AND c.is_active = ? AND c.secret_hash = ?
         LIMIT 1`,
        ['pin', activeFlag, lookupHash]
      );
      const match = rows[0];
      if (!match) return null;
      return {
        id: match.member_id,
        name: match.name,
        code: match.code,
        isActive: Boolean(match.member_active),
      };
    }

    const rows = await db.query<PinCredentialRow>(
      `SELECT c.id AS credential_id, m.id AS member_id, m.name, m.code, m.is_active AS member_active, c.secret_hash
       FROM credentials c
       INNER JOIN members m ON m.id = c.member_id
       WHERE c.type = ? AND c.is_active = ?`,
      ['pin', activeFlag]
    );

    for (const row of rows) {
      const matched = row.secret_hash.startsWith('hmac:')
        ? row.secret_hash === `hmac:${hmacPin(pin)}`
        : await verifyPassword(pin, row.secret_hash);

      if (matched) {
        return {
          id: row.member_id,
          name: row.name,
          code: row.code,
          isActive: Boolean(row.member_active),
        };
      }
    }

    return null;
  },

  async enroll(memberId: number, secret: string): Promise<void> {
    const pin = secret.trim();
    if (!PIN_RE.test(pin)) {
      throw new Error('INVALID_PIN_FORMAT');
    }

    const db = getDb();
    const activeVal = db.dialect === 'postgres' ? true : 1;
    const inactiveVal = db.dialect === 'postgres' ? false : 0;

    await db.execute(
      'UPDATE credentials SET is_active = ? WHERE member_id = ? AND type = ?',
      [inactiveVal, memberId, 'pin']
    );

    const hashed = await hashPinSecret(pin);
    await db.execute(
      'INSERT INTO credentials (member_id, type, secret_hash, is_active) VALUES (?, ?, ?, ?)',
      [memberId, 'pin', hashed, activeVal]
    );
  },

  async revoke(memberId: number): Promise<void> {
    const db = getDb();
    const inactiveVal = db.dialect === 'postgres' ? false : 0;
    await db.execute(
      'UPDATE credentials SET is_active = ? WHERE member_id = ? AND type = ?',
      [inactiveVal, memberId, 'pin']
    );
  },
};
