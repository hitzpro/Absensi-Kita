import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import { getDb } from '../db/connection.js';
import { systemRepository } from '../repositories/systemRepository.js';

export interface PushNotificationPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  data?: Record<string, unknown>;
}

interface StoredAdminWebPushSub {
  endpoint: string;
  subscriptionJson: string;
  deviceId: string;
  updatedAt: string;
}

const VAPID_PUBLIC_KEY_SETTING = 'vapid_public_key';
const VAPID_PRIVATE_KEY_SETTING = 'vapid_private_key';
const ADMIN_WEB_PUSH_KEY = 'admin_web_push_subscriptions';
const MAX_ADMIN_WEB_PUSH_SUBS = 20;

let cachedVapid: { publicKey: string; privateKey: string } | null = null;

async function getOrCreateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }

  if (cachedVapid) {
    return cachedVapid;
  }

  const [storedPub, storedPriv] = await Promise.all([
    systemRepository.getSetting(VAPID_PUBLIC_KEY_SETTING),
    systemRepository.getSetting(VAPID_PRIVATE_KEY_SETTING),
  ]);

  if (storedPub && storedPriv) {
    cachedVapid = { publicKey: storedPub.trim(), privateKey: storedPriv.trim() };
    return cachedVapid;
  }

  const generated = generateVAPIDKeys();
  await Promise.all([
    systemRepository.upsertSetting(VAPID_PUBLIC_KEY_SETTING, generated.publicKey),
    systemRepository.upsertSetting(VAPID_PRIVATE_KEY_SETTING, generated.privateKey),
  ]);
  cachedVapid = { publicKey: generated.publicKey, privateKey: generated.privateKey };
  return cachedVapid;
}

export const pushService = {
  async getVapidPublicKey(): Promise<string> {
    const keys = await getOrCreateVapidKeys();
    return keys.publicKey;
  },

  async upsertSubscription(params: {
    memberId: number;
    platform: 'web' | 'expo';
    endpointOrToken: string;
    subscriptionJson?: string;
    deviceId?: string;
  }): Promise<void> {
    const db = getDb();
    const cleanToken = params.endpointOrToken.trim();
    if (!cleanToken) return;

    const existing = await db.query<{ id: number }>(
      'SELECT id FROM push_subscriptions WHERE endpoint_or_token = ? LIMIT 1',
      [cleanToken]
    );
    const nowIso = new Date().toISOString();

    if (existing.length > 0) {
      await db.execute(
        'UPDATE push_subscriptions SET member_id = ?, platform = ?, subscription_json = ?, device_id = ?, updated_at = ? WHERE id = ?',
        [
          params.memberId,
          params.platform,
          params.subscriptionJson || '',
          (params.deviceId || '').slice(0, 128),
          nowIso,
          existing[0].id,
        ]
      );
    } else {
      await db.execute(
        'INSERT INTO push_subscriptions (member_id, platform, endpoint_or_token, subscription_json, device_id, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [
          params.memberId,
          params.platform,
          cleanToken,
          params.subscriptionJson || '',
          (params.deviceId || '').slice(0, 128),
          nowIso,
        ]
      );
    }
  },

  async removeSubscription(memberId: number, endpointOrToken: string): Promise<void> {
    const db = getDb();
    await db.execute(
      'DELETE FROM push_subscriptions WHERE member_id = ? AND endpoint_or_token = ?',
      [memberId, endpointOrToken.trim()]
    );
  },

  async sendPushToMembers(
    memberIds: number[],
    payload: PushNotificationPayload
  ): Promise<{ webSent: number; expoSent: number; failed: number }> {
    const uniqueIds = Array.from(new Set(memberIds.filter((id) => Number.isInteger(id) && id > 0)));
    if (uniqueIds.length === 0) {
      return { webSent: 0, expoSent: 0, failed: 0 };
    }

    const db = getDb();
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const subs = await db.query<{
      id: number;
      member_id: number;
      platform: string;
      endpoint_or_token: string;
      subscription_json: string;
    }>(
      `SELECT id, member_id, platform, endpoint_or_token, subscription_json FROM push_subscriptions WHERE member_id IN (${placeholders})`,
      uniqueIds
    );

    if (subs.length === 0) {
      return { webSent: 0, expoSent: 0, failed: 0 };
    }

    let webSent = 0;
    let expoSent = 0;
    let failed = 0;

    const webSubs = subs.filter((s) => s.platform === 'web' && s.subscription_json);
    const expoSubs = subs.filter((s) => s.platform === 'expo' && s.endpoint_or_token);

    // 1. Send Web Push (PWA / iOS 16.4+ / Android Chrome)
    if (webSubs.length > 0) {
      try {
        const vapid = await getOrCreateVapidKeys();
        const contact = (process.env.VAPID_SUBJECT || 'mailto:admin@absensi-aslab.local').trim();
        setVapidDetails(contact, vapid.publicKey, vapid.privateKey);
        const serializedPayload = JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url || '/portal?atLateConfirm=1',
          tag: payload.tag || 'at-late-alert',
          data: payload.data || {},
        });

        await Promise.all(
          webSubs.map(async (sub) => {
            try {
              const parsed = JSON.parse(sub.subscription_json);
              await sendNotification(parsed, serializedPayload, { TTL: 900 });
              webSent += 1;
            } catch (err) {
              failed += 1;
              const statusCode = (err as { statusCode?: number })?.statusCode;
              if (statusCode === 404 || statusCode === 410) {
                await db.execute('DELETE FROM push_subscriptions WHERE id = ?', [sub.id]).catch(() => {});
              }
            }
          })
        );
      } catch {
        failed += webSubs.length;
      }
    }

    // 2. Send Expo Push (Android APK)
    if (expoSubs.length > 0) {
      const messages = expoSubs
        .filter((s) => /^ExponentPushToken\[.+\]$|^ExpoPushToken\[.+\]$/.test(s.endpoint_or_token))
        .map((s) => ({
          to: s.endpoint_or_token,
          sound: 'default',
          priority: 'high',
          channelId: 'at-late-alert',
          title: payload.title,
          body: payload.body,
          data: {
            url: payload.url || '/portal?atLateConfirm=1',
            ...(payload.data || {}),
          },
        }));

      if (messages.length > 0) {
        try {
          const res = await fetch('https://exp.host/--/api/v2/push/send', {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(messages),
          });
          if (res.ok) {
            expoSent += messages.length;
          } else {
            failed += messages.length;
          }
        } catch {
          failed += messages.length;
        }
      }
    }

    return { webSent, expoSent, failed };
  },

  async saveAdminWebSubscription(params: {
    endpoint: string;
    subscriptionJson: string;
    deviceId?: string;
  }): Promise<void> {
    const cleanEndpoint = params.endpoint.trim();
    if (!cleanEndpoint || !params.subscriptionJson) return;
    const raw = await systemRepository.getSetting(ADMIN_WEB_PUSH_KEY);
    let subs: StoredAdminWebPushSub[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          subs = parsed.filter(
            (s): s is StoredAdminWebPushSub =>
              Boolean(s && typeof s === 'object' && typeof s.endpoint === 'string' && s.subscriptionJson)
          );
        }
      } catch {
        subs = [];
      }
    }
    const nowIso = new Date().toISOString();
    const filtered = subs.filter((s) => s.endpoint !== cleanEndpoint);
    filtered.unshift({
      endpoint: cleanEndpoint,
      subscriptionJson: params.subscriptionJson,
      deviceId: (params.deviceId || '').slice(0, 128),
      updatedAt: nowIso,
    });
    await systemRepository.upsertSetting(
      ADMIN_WEB_PUSH_KEY,
      JSON.stringify(filtered.slice(0, MAX_ADMIN_WEB_PUSH_SUBS))
    );
  },

  async removeAdminWebSubscription(endpoint: string): Promise<void> {
    const cleanEndpoint = endpoint.trim();
    if (!cleanEndpoint) return;
    const raw = await systemRepository.getSetting(ADMIN_WEB_PUSH_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      const filtered = parsed.filter(
        (s: StoredAdminWebPushSub) => s && typeof s.endpoint === 'string' && s.endpoint !== cleanEndpoint
      );
      await systemRepository.upsertSetting(ADMIN_WEB_PUSH_KEY, JSON.stringify(filtered));
    } catch {
      // ignore parse errors
    }
  },

  async sendPushToAdmins(
    payload: PushNotificationPayload
  ): Promise<{ webSent: number; failed: number }> {
    const raw = await systemRepository.getSetting(ADMIN_WEB_PUSH_KEY);
    if (!raw) return { webSent: 0, failed: 0 };
    let subs: StoredAdminWebPushSub[] = [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        subs = parsed.filter(
          (s): s is StoredAdminWebPushSub =>
            Boolean(s && typeof s === 'object' && typeof s.endpoint === 'string' && s.subscriptionJson)
        );
      }
    } catch {
      return { webSent: 0, failed: 0 };
    }
    if (subs.length === 0) return { webSent: 0, failed: 0 };

    let webSent = 0;
    let failed = 0;
    const staleEndpoints = new Set<string>();

    try {
      const vapid = await getOrCreateVapidKeys();
      const contact = (process.env.VAPID_SUBJECT || 'mailto:admin@absensi-aslab.local').trim();
      setVapidDetails(contact, vapid.publicKey, vapid.privateKey);
      const serializedPayload = JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url || '/',
        tag: payload.tag || 'admin-reset-alert',
        data: payload.data || {},
      });

      await Promise.all(
        subs.map(async (sub) => {
          try {
            const parsedSub = JSON.parse(sub.subscriptionJson);
            await sendNotification(parsedSub, serializedPayload, { TTL: 900 });
            webSent += 1;
          } catch (err) {
            failed += 1;
            const statusCode = (err as { statusCode?: number })?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              staleEndpoints.add(sub.endpoint);
            }
          }
        })
      );
    } catch {
      failed += subs.length;
    }

    if (staleEndpoints.size > 0) {
      const remaining = subs.filter((s) => !staleEndpoints.has(s.endpoint));
      await systemRepository
        .upsertSetting(ADMIN_WEB_PUSH_KEY, JSON.stringify(remaining))
        .catch(() => {});
    }

    return { webSent, failed };
  },
};
