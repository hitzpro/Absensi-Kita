import type { NextFunction, Request, Response } from 'express';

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
        message: 'Ukuran permintaan melebihi batas maksimal (512 KB).',
      },
    });
    return;
  }

  console.error('[API Error]', err);

  const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
  const rawMessage = typeof errObj?.message === 'string' ? errObj.message : '';
  const isSafeConfigMessage =
    status === 503 &&
    (rawMessage.includes('oa_db_query') ||
      rawMessage.includes('Database belum dikonfigurasi') ||
      rawMessage.includes('Supabase DB error'));

  res.status(status).json({
    ok: false,
    data: null,
    error: {
      code: status === 503 ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR',
      message: isSafeConfigMessage
        ? rawMessage
        : status === 503
          ? 'Layanan basis data sedang tidak dapat dijangkau.'
          : 'Terjadi kesalahan internal pada server.',
    },
  });
}
