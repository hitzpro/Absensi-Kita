import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

export function apiNotFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    ok: false,
    data: null,
    error: {
      code: 'ENDPOINT_NOT_FOUND',
      message: 'Endpoint API tidak ditemukan.',
    },
  });
}

export function apiErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const errObj = err as { type?: string; status?: number; message?: string };

  if (errObj?.type === 'entity.parse.failed') {
    res.status(400).json({
      ok: false,
      data: null,
      error: {
        code: 'INVALID_JSON',
        message: 'Format payload JSON tidak valid.',
      },
    });
    return;
  }

  if (errObj?.type === 'entity.too.large') {
    res.status(413).json({
      ok: false,
      data: null,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Ukuran permintaan melebihi batas maksimal (64 KB).',
      },
    });
    return;
  }

  const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
  if (!env.isProd) {
    console.error('[API Error]', err);
  }

  res.status(status).json({
    ok: false,
    data: null,
    error: {
      code: status === 503 ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR',
      message:
        status === 503
          ? 'Layanan basis data sedang tidak dapat dijangkau.'
          : 'Terjadi kesalahan internal pada server.',
    },
  });
}
