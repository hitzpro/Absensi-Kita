import { apiRequest, type ApiCallMeta } from './api';

interface CachedEntry<T> {
  data: T;
  updatedAt: number;
}

const STORAGE_PREFIX = 'oa_cache_v1:';
const memoryCache = new Map<string, CachedEntry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

function readSessionEntry<T>(key: string): CachedEntry<T> | null {
  try {
    const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry<T>;
    if (!parsed || typeof parsed.updatedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionEntry<T>(key: string, entry: CachedEntry<T>): void {
  try {
    window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
  } catch {
    // ignore quota errors
  }
}

function removeSessionEntry(key: string): void {
  try {
    window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch {
    // ignore
  }
}

export function getCachedData<T>(key: string, maxAgeMs = 5 * 60_000): T | null {
  let entry = memoryCache.get(key) as CachedEntry<T> | undefined;
  if (!entry) {
    const fromSession = readSessionEntry<T>(key);
    if (fromSession) {
      memoryCache.set(key, fromSession);
      entry = fromSession;
    }
  }
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > maxAgeMs) return null;
  return entry.data;
}

export function isCacheFresh(key: string, staleTimeMs = 20_000): boolean {
  const entry = memoryCache.get(key);
  if (!entry) return false;
  return Date.now() - entry.updatedAt < staleTimeMs;
}

export function setCachedData<T>(key: string, data: T, persistSession = true): void {
  const entry: CachedEntry<T> = { data, updatedAt: Date.now() };
  memoryCache.set(key, entry);
  if (persistSession) {
    writeSessionEntry(key, entry);
  }
}

export function invalidateCache(key: string): void {
  memoryCache.delete(key);
  removeSessionEntry(key);
}

export function invalidateCachePrefix(prefix: string): void {
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
  try {
    const fullPrefix = `${STORAGE_PREFIX}${prefix}`;
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        window.sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function clearAllClientCache(): void {
  memoryCache.clear();
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        window.sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Deduplicated GET fetch with instant cache write-through.
 * Multiple components requesting the same key simultaneously share one network call.
 */
export async function fetchAndCache<T>(
  cacheKey: string,
  path: string,
  options: {
    authScope?: 'admin' | 'user' | 'none';
    retries?: number;
    persistSession?: boolean;
    force?: boolean;
    staleTimeMs?: number;
  } = {}
): Promise<{ data: T; meta?: ApiCallMeta }> {
  const staleTimeMs = options.staleTimeMs ?? 20_000;
  if (!options.force && isCacheFresh(cacheKey, staleTimeMs)) {
    const fresh = getCachedData<T>(cacheKey, staleTimeMs);
    if (fresh !== null) {
      return { data: fresh };
    }
  }

  const existing = inFlight.get(cacheKey);
  if (existing && !options.force) {
    return existing as Promise<{ data: T; meta?: ApiCallMeta }>;
  }

  const req = apiRequest<T>(path, {
    method: 'GET',
    authScope: options.authScope,
    retries: options.retries,
  })
    .then((res) => {
      setCachedData(cacheKey, res.data, options.persistSession ?? true);
      return res;
    })
    .finally(() => {
      inFlight.delete(cacheKey);
    });

  inFlight.set(cacheKey, req);
  return req;
}
