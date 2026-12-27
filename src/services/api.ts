import { reportNetworkStatus } from '../hooks/usePWAInstall';

export interface ApiEnvelope<T> {
  ok: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
    retryAfterSeconds?: number;
  } | null;
}

export interface ApiCallMeta {
  responseTimeHeader: string | null;
  clientDurationMs: number;
  requestId: string | null;
  status: number;
}

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(status: number, code: string, message: string, retryAfterSeconds?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// In-memory session tokens (never stored in localStorage/sessionStorage)
let memorySessionToken: string | null = null;
let memoryUserToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

export function setUserSessionToken(token: string | null): void {
  memoryUserToken = token;
}

export function getUserSessionToken(): string | null {
  return memoryUserToken;
}

function resolveBearerToken(scope: 'admin' | 'user' | 'none'): string | null {
  if (scope === 'none') return null;
  if (scope === 'user') return memoryUserToken;
  return memorySessionToken;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 10000
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    retries?: number;
    authScope?: 'admin' | 'user' | 'none';
  } = {}
): Promise<{ data: T; meta: ApiCallMeta }> {
  const method = options.method || 'GET';
  const maxRetries = method === 'GET' ? (options.retries ?? 1) : 0;
  const authScope = options.authScope ?? 'admin';

  let attempt = 0;
  while (true) {
    const start = performance.now();
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Requested-With': 'OpenAttendance',
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const token = resolveBearerToken(authScope);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await fetchWithTimeout(`/api/v1${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });

      const clientDurationMs = Number((performance.now() - start).toFixed(2));
      reportNetworkStatus(true);
      const payload = (await response.json()) as ApiEnvelope<T>;

      const meta: ApiCallMeta = {
        responseTimeHeader: response.headers.get('x-response-time'),
        clientDurationMs,
        requestId: response.headers.get('x-request-id'),
        status: response.status,
      };

      if (!response.ok || !payload.ok || payload.data === null) {
        if ((response.status === 502 || response.status === 503) && attempt < maxRetries) {
          attempt += 1;
          await new Promise((r) => window.setTimeout(r, 150 * attempt));
          continue;
        }
        throw new ApiError(
          response.status,
          payload.error?.code || 'REQUEST_FAILED',
          payload.error?.message || 'Permintaan gagal diproses.',
          payload.error?.retryAfterSeconds
        );
      }

      return { data: payload.data, meta };
    } catch (err) {
      if (err instanceof ApiError) {
        throw err;
      }
      if (attempt < maxRetries) {
        attempt += 1;
        await new Promise((r) => window.setTimeout(r, 150 * attempt));
        continue;
      }
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      reportNetworkStatus(false);
      throw new ApiError(
        503,
        isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        isAbort
          ? 'Permintaan melebihi batas waktu tunggu.'
          : 'Tidak dapat terhubung ke server API.'
      );
    }
  }
}

export async function apiDownload(
  path: string,
  fallbackFilename: string,
  authScope: 'admin' | 'user' = 'admin'
): Promise<string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'OpenAttendance',
  };
  const token = resolveBearerToken(authScope);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(`/api/v1${path}`, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
    });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    reportNetworkStatus(false);
    throw new ApiError(
      503,
      isAbort ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      isAbort ? 'Unduhan melebihi batas waktu tunggu.' : 'Tidak dapat terhubung ke server API.'
    );
  }
  reportNetworkStatus(true);

  if (!response.ok) {
    let errCode = 'DOWNLOAD_FAILED';
    let errMsg = 'Gagal mengunduh berkas.';
    try {
      const payload = (await response.json()) as ApiEnvelope<unknown>;
      errCode = payload.error?.code || errCode;
      errMsg = payload.error?.message || errMsg;
    } catch {
      // keep fallback error message
    }
    throw new ApiError(response.status, errCode, errMsg);
  }

  const disposition = response.headers.get('content-disposition') || '';
  const match = disposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
  const filename = match?.[1] ? decodeURIComponent(match[1]) : fallbackFilename;

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

  return filename;
}

