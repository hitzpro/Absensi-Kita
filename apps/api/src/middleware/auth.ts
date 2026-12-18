import type { NextFunction, Request, Response } from 'express';
import { parseCookieValue, SessionPayload, verifySessionToken } from '../utils/crypto.js';

export const ADMIN_COOKIE_NAME = 'oa_admin_session';

export interface AuthenticatedRequest extends Request {
  admin?: SessionPayload;
  memberUser?: SessionPayload;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function hasValidSameOriginCheck(req: Request): boolean {
  if (req.get('x-requested-with') === 'OpenAttendance') {
    return true;
  }
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function extractAdminToken(req: Request): { token: string; fromCookie: boolean } {
  const authHeader = req.header('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (bearer) {
    return { token: bearer, fromCookie: false };
  }
  const cookieToken = parseCookieValue(req.headers.cookie, ADMIN_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, fromCookie: true };
  }
  return { token: '', fromCookie: false };
}

export function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const { token, fromCookie } = extractAdminToken(req);

  if (!token) {
    res.status(401).json({
      ok: false,
      data: null,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Sesi admin diperlukan. Silakan login terlebih dahulu.',
      },
    });
    return;
  }

  if (fromCookie && MUTATING_METHODS.has(req.method.toUpperCase()) && !hasValidSameOriginCheck(req)) {
    res.status(403).json({
      ok: false,
      data: null,
      error: {
        code: 'CSRF_CHECK_FAILED',
        message: 'Asal permintaan tidak valid.',
      },
    });
    return;
  }

  const session = verifySessionToken(token);
  if (!session || session.role !== 'admin') {
    res.status(401).json({
      ok: false,
      data: null,
      error: {
        code: 'INVALID_TOKEN',
        message: 'Sesi admin tidak valid atau sudah kedaluwarsa.',
      },
    });
    return;
  }

  req.admin = session;
  next();
}

export const MEMBER_COOKIE_NAME = 'oa_member_session';

export function extractMemberToken(req: Request): { token: string; fromCookie: boolean } {
  const authHeader = req.header('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (bearer) {
    return { token: bearer, fromCookie: false };
  }
  const cookieToken = parseCookieValue(req.headers.cookie, MEMBER_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, fromCookie: true };
  }
  return { token: '', fromCookie: false };
}

export function requireMemberAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const { token, fromCookie } = extractMemberToken(req);

  if (!token) {
    res.status(401).json({
      ok: false,
      data: null,
      error: {
        code: 'UNAUTHORIZED',
        message: 'Sesi pengguna diperlukan. Silakan login terlebih dahulu.',
      },
    });
    return;
  }

  if (fromCookie && MUTATING_METHODS.has(req.method.toUpperCase()) && !hasValidSameOriginCheck(req)) {
    res.status(403).json({
      ok: false,
      data: null,
      error: {
        code: 'CSRF_CHECK_FAILED',
        message: 'Asal permintaan tidak valid.',
      },
    });
    return;
  }

  const session = verifySessionToken(token);
  if (!session || session.role !== 'member') {
    res.status(401).json({
      ok: false,
      data: null,
      error: {
        code: 'INVALID_TOKEN',
        message: 'Sesi pengguna tidak valid atau sudah kedaluwarsa.',
      },
    });
    return;
  }

  req.memberUser = session;
  next();
}
