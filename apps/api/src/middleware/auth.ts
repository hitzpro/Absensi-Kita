import type { NextFunction, Request, Response } from 'express';
import { SessionPayload, verifySessionToken } from '../utils/crypto.js';

export interface AuthenticatedRequest extends Request {
  admin?: SessionPayload;
  memberUser?: SessionPayload;
}

export function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.header('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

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

export function requireMemberAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.header('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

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
