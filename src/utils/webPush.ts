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

export function isDesktopNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function subscribeAdminToWebPush(): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (!isDesktopNotificationSupported()) {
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
