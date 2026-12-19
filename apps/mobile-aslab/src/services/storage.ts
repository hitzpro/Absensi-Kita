import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY_DEVICE_ID = 'oa_aslab_device_id';
const KEY_BIO_ENABLED = 'oa_aslab_bio_enabled';
const KEY_BIO_TOKEN = 'oa_aslab_bio_token';
const KEY_BIO_USERNAME = 'oa_aslab_bio_username';
const KEY_BIO_NAME = 'oa_aslab_bio_name';
const KEY_BIO_PROMPT_DISMISSED = 'oa_aslab_bio_prompt_dismissed';
const KEY_LAST_USERNAME = 'oa_aslab_last_username';

function generateDeviceUuid(): string {
  // RFC4122-style pseudo-random ID persisted in Android Keystore via SecureStore
  const hex = '0123456789abcdef';
  let out = 'android-';
  for (let i = 0; i < 32; i++) {
    out += hex[Math.floor(Math.random() * 16)];
    if (i === 7 || i === 11 || i === 15 || i === 19) out += '-';
  }
  return out;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_DEVICE_ID);
  if (existing && existing.length >= 12) {
    return existing;
  }
  const fresh = generateDeviceUuid();
  await SecureStore.setItemAsync(KEY_DEVICE_ID, fresh, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return fresh;
}

export function getDeviceLabel(): string {
  const os = Platform.OS === 'android' ? 'Android' : 'iOS';
  const ver = String(Platform.Version || '');
  return `Aplikasi Aslab (${os} ${ver})`.trim();
}

export async function getLastUsername(): Promise<string> {
  return (await SecureStore.getItemAsync(KEY_LAST_USERNAME)) || '';
}

export async function saveLastUsername(username: string): Promise<void> {
  const clean = username.trim();
  if (!clean) {
    await SecureStore.deleteItemAsync(KEY_LAST_USERNAME);
    return;
  }
  await SecureStore.setItemAsync(KEY_LAST_USERNAME, clean);
}

export interface StoredBiometricProfile {
  enabled: boolean;
  token: string | null;
  username: string;
  displayName: string;
}

export async function getBiometricProfile(): Promise<StoredBiometricProfile> {
  const [enabledFlag, token, username, displayName] = await Promise.all([
    SecureStore.getItemAsync(KEY_BIO_ENABLED),
    SecureStore.getItemAsync(KEY_BIO_TOKEN),
    SecureStore.getItemAsync(KEY_BIO_USERNAME),
    SecureStore.getItemAsync(KEY_BIO_NAME),
  ]);
  return {
    enabled: enabledFlag === 'true' && Boolean(token),
    token: token || null,
    username: username || '',
    displayName: displayName || '',
  };
}

/**
 * Stores ONLY the server-issued device-bound biometric refresh token inside
 * Android Keystore hardware-backed SecureStore. Plaintext passwords are NEVER stored.
 */
export async function enableBiometricStorage(params: {
  biometricToken: string;
  username: string;
  displayName: string;
}): Promise<void> {
  const opts: SecureStore.SecureStoreOptions = {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  };
  await Promise.all([
    SecureStore.setItemAsync(KEY_BIO_ENABLED, 'true', opts),
    SecureStore.setItemAsync(KEY_BIO_TOKEN, params.biometricToken, opts),
    SecureStore.setItemAsync(KEY_BIO_USERNAME, params.username, opts),
    SecureStore.setItemAsync(KEY_BIO_NAME, params.displayName, opts),
    SecureStore.setItemAsync(KEY_BIO_PROMPT_DISMISSED, 'true', opts),
  ]);
}

export async function updateBiometricToken(newToken: string): Promise<void> {
  await SecureStore.setItemAsync(KEY_BIO_TOKEN, newToken, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function disableBiometricStorage(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_BIO_ENABLED),
    SecureStore.deleteItemAsync(KEY_BIO_TOKEN),
    SecureStore.deleteItemAsync(KEY_BIO_USERNAME),
    SecureStore.deleteItemAsync(KEY_BIO_NAME),
  ]);
}

export async function isBiometricPromptDismissed(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEY_BIO_PROMPT_DISMISSED)) === 'true';
}

export async function setBiometricPromptDismissed(dismissed: boolean): Promise<void> {
  if (dismissed) {
    await SecureStore.setItemAsync(KEY_BIO_PROMPT_DISMISSED, 'true');
  } else {
    await SecureStore.deleteItemAsync(KEY_BIO_PROMPT_DISMISSED);
  }
}
