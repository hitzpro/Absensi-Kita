import { apiRequest } from '../services/api';
import { getOrCreateDeviceId } from './deviceId';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function subscribeUserToWebPush(): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (!isWebPushSupported()) {
    return { ok: false, reason: 'unsupported' };
  }

  try {
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      return { ok: false, reason: 'denied' };
    }

    const keyRes = await apiRequest<{ publicKey: string }>('/push/vapid-public-key', {
      authScope: 'none',
    });
    const publicKey = keyRes.data.publicKey;
    if (!publicKey) return { ok: false, reason: 'no_key' };

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
      });
    }

    await apiRequest('/user/push-subscription', {
      method: 'POST',
      authScope: 'user',
      body: {
        platform: 'web',
        subscription: subscription.toJSON(),
        deviceId: getOrCreateDeviceId(),
      },
    });
    return { ok: true };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export async function syncExistingWebPushSubscription(): Promise<void> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      await subscribeUserToWebPush();
      return;
    }
    await apiRequest('/user/push-subscription', {
      method: 'POST',
      authScope: 'user',
      body: {
        platform: 'web',
        subscription: subscription.toJSON(),
        deviceId: getOrCreateDeviceId(),
      },
    });
  } catch {
    // ignore silent sync error
  }
}

interface TauriNotificationApi {
  isPermissionGranted?: () => Promise<boolean>;
  requestPermission?: () => Promise<NotificationPermission>;
  sendNotification?: (options: { title: string; body?: string }) => void;
}

interface TauriCoreApi {
  invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

interface TauriWindowGlobal {
  __TAURI__?: {
    notification?: TauriNotificationApi;
    core?: TauriCoreApi;
  };
  __TAURI_INTERNALS__?: {
    invoke?: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

const TAURI_NOTIF_ENABLED_KEY = 'oa_tauri_notif_enabled';

function getTauriGlobal(): TauriWindowGlobal {
  return window as unknown as TauriWindowGlobal;
}

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const w = getTauriGlobal();
  return Boolean(w.__TAURI__ || w.__TAURI_INTERNALS__);
}

function getTauriInvoke(): (<T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>) | null {
  if (typeof window === 'undefined') return null;
  const w = getTauriGlobal();
  if (typeof w.__TAURI__?.core?.invoke === 'function') return w.__TAURI__.core.invoke;
  if (typeof w.__TAURI_INTERNALS__?.invoke === 'function') return w.__TAURI_INTERNALS__.invoke;
  return null;
}

export function isDesktopNotificationSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return isTauriDesktop() || 'Notification' in window;
}

export async function getDesktopNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isTauriDesktop()) {
    try {
      const api = getTauriGlobal().__TAURI__?.notification;
      if (typeof api?.isPermissionGranted === 'function') {
        const granted = await api.isPermissionGranted();
        if (granted) return 'granted';
      } else {
        const invoke = getTauriInvoke();
        if (invoke) {
          const granted = await invoke<boolean | null>('plugin:notification|is_permission_granted');
          if (granted) return 'granted';
        }
      }
      if (window.localStorage.getItem(TAURI_NOTIF_ENABLED_KEY) === '1') {
        return 'granted';
      }
      return 'default';
    } catch {
      return window.localStorage.getItem(TAURI_NOTIF_ENABLED_KEY) === '1' ? 'granted' : 'default';
    }
  }
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

async function sendTauriNativeNotification(title: string, body: string): Promise<boolean> {
  try {
    const api = getTauriGlobal().__TAURI__?.notification;
    if (typeof api?.sendNotification === 'function') {
      api.sendNotification({ title, body });
      return true;
    }
    const invoke = getTauriInvoke();
    if (invoke) {
      await invoke('plugin:notification|notify', { options: { title, body } });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function subscribeAdminToWebPush(): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (!isDesktopNotificationSupported()) {
    return { ok: false, reason: 'unsupported' };
  }

  // Native Windows Desktop app (Tauri) — skip browser Web Push entirely
  if (isTauriDesktop()) {
    try {
      const api = getTauriGlobal().__TAURI__?.notification;
      let granted = false;
      if (typeof api?.isPermissionGranted === 'function') {
        granted = await api.isPermissionGranted();
        if (!granted && typeof api?.requestPermission === 'function') {
          granted = (await api.requestPermission()) === 'granted';
        }
      } else {
        const invoke = getTauriInvoke();
        if (invoke) {
          const cur = await invoke<boolean | null>('plugin:notification|is_permission_granted');
          if (cur) {
            granted = true;
          } else {
            const req = await invoke<string>('plugin:notification|request_permission');
            granted = req === 'granted';
          }
        }
      }
      if (!granted) {
        // On Windows desktop WebView, OS toast notifications often work directly even when permission query returns false
        const sent = await sendTauriNativeNotification(
          'Open Attendance · Admin',
          'Notifikasi Windows berhasil diaktifkan.'
        );
        if (!sent) {
          return { ok: false, reason: 'denied' };
        }
      }
      try {
        window.localStorage.setItem(TAURI_NOTIF_ENABLED_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: 'error' };
    }
  }

  try {
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      return { ok: false, reason: 'denied' };
    }

    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const keyRes = await apiRequest<{ publicKey: string }>('/push/vapid-public-key', {
        authScope: 'none',
      });
      const publicKey = keyRes.data.publicKey;
      if (publicKey) {
        const registration = await navigator.serviceWorker.ready;
        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
          });
        }
        await apiRequest('/admin/push-subscription', {
          method: 'POST',
          authScope: 'admin',
          body: {
            subscription: subscription.toJSON(),
            deviceId: getOrCreateDeviceId(),
          },
        });
      }
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export async function syncAdminWebPushSubscription(): Promise<void> {
  if (isTauriDesktop()) return;
  if (!isWebPushSupported() || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      await subscribeAdminToWebPush();
      return;
    }
    await apiRequest('/admin/push-subscription', {
      method: 'POST',
      authScope: 'admin',
      body: {
        subscription: subscription.toJSON(),
        deviceId: getOrCreateDeviceId(),
      },
    });
  } catch {
    // ignore silent sync error
  }
}

export function showLocalDesktopNotification(
  title: string,
  body: string,
  tag?: string,
  onClick?: () => void
): void {
  if (isTauriDesktop()) {
    void getDesktopNotificationPermission().then((perm) => {
      if (perm === 'granted') {
        void sendTauriNativeNotification(title, body);
      }
    });
    return;
  }

  if (!isDesktopNotificationSupported() || Notification.permission !== 'granted') return;
  try {
    const notif = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: tag || 'open-attendance-alert',
    });
    if (onClick) {
      notif.onclick = () => {
        window.focus();
        onClick();
        notif.close();
      };
    }
  } catch {
    // ignore restricted WebView notification errors
  }
}
