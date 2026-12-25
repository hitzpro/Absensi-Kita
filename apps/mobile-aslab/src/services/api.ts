import Constants from 'expo-constants';
import type { AssistantUser, PortalSnapshot, QrAttendResult } from '../types';

const DEFAULT_API_BASE = 'https://absensi-kita-three.vercel.app/api/v1';

function resolveApiBaseUrl(): string {
  const fromEnv = (process.env.EXPO_PUBLIC_API_BASE_URL || '').trim();
  const extra = Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined;
  const candidate = fromEnv || (extra?.apiBaseUrl || '').trim() || DEFAULT_API_BASE;
  return candidate.replace(/\/+$/, '');
}

export const API_BASE_URL = resolveApiBaseUrl();

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface Envelope<T> {
  ok: boolean;
  data: T;
  error: { code: string; message: string } | null;
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    token?: string | null;
    body?: unknown;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Requested-With': 'OpenAttendance',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const json = (await res.json().catch(() => null)) as Envelope<T> | null;
    if (!res.ok || !json || !json.ok) {
      throw new ApiError(
        res.status,
        json?.error?.code || 'REQUEST_FAILED',
        json?.error?.message || 'Tidak dapat terhubung ke server absensi.'
      );
    }
    return json.data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(408, 'TIMEOUT', 'Koneksi ke server terlalu lama. Periksa jaringan internet kamu.');
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'Tidak dapat terhubung ke server. Periksa koneksi internet kamu.');
  } finally {
    clearTimeout(timer);
  }
}

export async function loginAssistant(params: {
  identifier: string;
  secret: string;
  deviceId: string;
  deviceLabel: string;
}): Promise<{ token: string; biometricToken?: string; user: AssistantUser }> {
  return request('/user/login', {
    method: 'POST',
    body: params,
  });
}

export async function refreshBiometricSession(params: {
  biometricToken: string;
  deviceId: string;
}): Promise<{ token: string; biometricToken: string; user: AssistantUser }> {
  return request('/user/biometric/refresh', {
    method: 'POST',
    body: params,
  });
}

export async function submitPasswordResetRequest(params: {
  name: string;
  phone: string;
  type?: 'password' | 'device';
  previousDeviceLabel?: string | null;
}): Promise<{ submitted: boolean }> {
  return request('/aslab/password-reset-requests', {
    method: 'POST',
    body: params,
  });
}

export interface DeviceResetCheckResponse {
  memberId: number;
  memberName: string;
  username: string;
  code: string;
  isLocked: boolean;
  boundDeviceLabel: string;
  boundAt: string | null;
  boundAtLabel: string | null;
  autoResetUsed: number;
  autoResetRemaining: number;
  autoResetQuota: number;
}

export async function checkDeviceResetStatus(params: {
  name: string;
  password: string;
}): Promise<DeviceResetCheckResponse> {
  return request('/aslab/device-reset/check', {
    method: 'POST',
    body: params,
  });
}

export async function executeAutoDeviceReset(params: {
  name: string;
  password: string;
}): Promise<{
  memberName: string;
  username: string;
  previousDeviceLabel: string;
  autoResetRemaining: number;
  autoResetQuota: number;
  log: { dateLabel: string; timeLabel: string };
}> {
  return request('/aslab/device-reset/auto', {
    method: 'POST',
    body: params,
  });
}

export async function submitManualDeviceResetRequest(params: {
  name: string;
  phone: string;
  previousDeviceLabel?: string | null;
}): Promise<{ submitted: boolean }> {
  return request('/aslab/device-reset/request', {
    method: 'POST',
    body: params,
  });
}

export async function fetchPortalSnapshot(token: string): Promise<PortalSnapshot> {
  return request('/user/portal', {
    method: 'GET',
    token,
  });
}

export async function submitQrAttendance(params: {
  token: string;
  qrToken: string;
  deviceId: string;
}): Promise<QrAttendResult> {
  return request('/user/qr-attend', {
    method: 'POST',
    token: params.token,
    body: {
      token: params.qrToken,
      deviceId: params.deviceId,
    },
  });
}

export async function registerPushToken(params: {
  authToken: string;
  expoPushToken: string;
  deviceId: string;
}): Promise<{ subscribed: boolean }> {
  return request('/user/push-subscription', {
    method: 'POST',
    token: params.authToken,
    body: {
      platform: 'expo',
      token: params.expoPushToken,
      deviceId: params.deviceId,
    },
  });
}

export async function fetchAtLateStatus(authToken: string): Promise<import('../types').AtLateUserStatus> {
  return request('/user/at-late-status', {
    method: 'GET',
    token: authToken,
  });
}

export async function confirmAtLateAttendance(
  authToken: string
): Promise<import('../types').AtLateUserStatus> {
  return request('/user/at-late-confirm', {
    method: 'POST',
    token: authToken,
  });
}
