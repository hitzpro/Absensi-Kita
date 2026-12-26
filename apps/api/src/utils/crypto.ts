import crypto from 'node:crypto';
import { env } from '../config/env.js';

const SCRYPT_KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  const expected = Buffer.from(keyHex, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });

  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export function hmacPin(rawSecret: string): string {
  return crypto
    .createHmac('sha256', env.security.pinPepper)
    .update(rawSecret)
    .digest('hex');
}

export type SessionRole = 'admin' | 'member';

export interface SessionPayload {
  sub: number;
  username: string;
  role: SessionRole;
  deviceId?: string;
  loginAtMs?: number;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function signSessionToken(
  user: { id: number; username: string },
  role: SessionRole = 'admin',
  deviceId?: string,
  ttlSeconds?: number,
  loginAtMs?: number
): string {
  const now = Math.floor(Date.now() / 1000);
  const ttl = ttlSeconds && ttlSeconds > 0 ? ttlSeconds : env.security.tokenTtlSeconds;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: SessionPayload = {
    sub: user.id,
    username: user.username,
    role,
    ...(deviceId ? { deviceId } : {}),
    ...(typeof loginAtMs === 'number' && Number.isFinite(loginAtMs) ? { loginAtMs } : {}),
    iat: now,
    exp: now + ttl,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', env.security.jwtSecret)
    .update(`${header}.${body}`)
    .digest('base64url');

  return `${header}.${body}.${signature}`;
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const segments = token.split('.');
  if (segments.length !== 3) return null;
  const [header, body, signature] = segments;
  if (!header || !body || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', env.security.jwtSecret)
    .update(`${header}.${body}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      !parsed.sub ||
      !parsed.exp ||
      parsed.exp < now ||
      (parsed.role !== 'admin' && parsed.role !== 'member')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const BIOMETRIC_TOKEN_TTL_SECONDS = 30 * 24 * 3600; // 30 days

function getBiometricSigningKey(): string {
  return crypto
    .createHmac('sha256', env.security.jwtSecret)
    .update('oa-bio-refresh-key-v1')
    .digest('hex');
}

export interface BiometricTokenPayload {
  sub: number;
  username: string;
  deviceId: string;
  purpose: 'biometric_refresh';
  iat: number;
  exp: number;
}

export function signBiometricToken(
  user: { id: number; username: string },
  deviceId: string,
  ttlSeconds = BIOMETRIC_TOKEN_TTL_SECONDS
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: BiometricTokenPayload = {
    sub: user.id,
    username: user.username,
    deviceId,
    purpose: 'biometric_refresh',
    iat: now,
    exp: now + ttlSeconds,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const signature = crypto
    .createHmac('sha256', getBiometricSigningKey())
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyBiometricToken(token: string): BiometricTokenPayload | null {
  const segments = token.split('.');
  if (segments.length !== 3) return null;
  const [header, body, signature] = segments;
  if (!header || !body || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', getBiometricSigningKey())
    .update(`${header}.${body}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(body)) as BiometricTokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      !parsed.sub ||
      !parsed.exp ||
      parsed.exp < now ||
      parsed.purpose !== 'biometric_refresh' ||
      !parsed.deviceId
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function signQrSlot(slot: number): string {
  return crypto
    .createHmac('sha256', env.security.jwtSecret)
    .update(`oa-qr-slot:${slot}`)
    .digest('base64url')
    .slice(0, 22);
}

const QR_ROTATION_MS = 20_000;
const QR_GRACE_MS = 3_000;

export function generateRotatingQrToken(nowMs = Date.now()): {
  token: string;
  slot: number;
  expiresAt: string;
  secondsRemaining: number;
} {
  const slot = Math.floor(nowMs / QR_ROTATION_MS);
  const expiresAtMs = (slot + 1) * QR_ROTATION_MS;
  const secondsRemaining = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000));
  const sig = signQrSlot(slot);
  return {
    token: `OAQR.${slot}.${sig}`,
    slot,
    expiresAt: new Date(expiresAtMs).toISOString(),
    secondsRemaining,
  };
}

export function verifyRotatingQrToken(
  token: string,
  nowMs = Date.now()
): { valid: boolean; reason?: 'FORMAT' | 'SIGNATURE' | 'EXPIRED'; slot?: number } {
  const match = /^OAQR\.(\d+)\.([A-Za-z0-9_-]{16,32})$/.exec(token.trim());
  if (!match) {
    return { valid: false, reason: 'FORMAT' };
  }
  const slot = Number(match[1]);
  const providedSig = match[2];
  if (!Number.isSafeInteger(slot) || slot <= 0) {
    return { valid: false, reason: 'FORMAT' };
  }

  const expectedSig = signQrSlot(slot);
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'SIGNATURE' };
  }

  const currentSlot = Math.floor(nowMs / QR_ROTATION_MS);
  const elapsedInCurrentMs = nowMs % QR_ROTATION_MS;
  const isCurrent = slot === currentSlot;
  const isPrevWithinGrace = slot === currentSlot - 1 && elapsedInCurrentMs <= QR_GRACE_MS;
  if (!isCurrent && !isPrevWithinGrace) {
    return { valid: false, reason: 'EXPIRED', slot };
  }

  return { valid: true, slot };
}

