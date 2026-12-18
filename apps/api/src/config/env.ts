import crypto from 'node:crypto';
import 'dotenv/config';

export type DbDialect = 'postgres' | 'sqlite';

const supabaseUrl = (
  process.env.SUPABASE_URL ||
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  ''
).trim();
const supabaseServiceRoleKey = (
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_KEY ||
  ''
).trim();
const useSupabaseApi = Boolean(supabaseUrl && supabaseServiceRoleKey);

const databaseUrl = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
const isVercel = process.env.VERCEL === '1';

function resolveDialect(): DbDialect {
  const configured = (process.env.DB_CLIENT || '').trim().toLowerCase();
  if (configured === 'sqlite') {
    return 'sqlite';
  }
  if (useSupabaseApi) {
    return 'postgres';
  }
  if (databaseUrl) {
    return 'postgres';
  }
  if (configured === 'postgres' && process.env.DB_HOST && process.env.DB_PASSWORD) {
    return 'postgres';
  }
  if (!process.env.DB_HOST || !process.env.DB_PASSWORD) {
    return 'sqlite';
  }
  return 'postgres';
}

function resolveDbSsl(): boolean {
  const raw = (process.env.DB_SSL || '').trim().toLowerCase();
  if (raw === 'true' || raw === '1' || raw === 'require') return true;
  if (raw === 'false' || raw === '0' || raw === 'disable') return false;
  if (databaseUrl) {
    if (/sslmode=disable/i.test(databaseUrl)) return false;
    if (/sslmode=(require|verify-ca|verify-full)/i.test(databaseUrl)) return true;
    if (/(supabase\.co|supabase\.com|neon\.tech|render\.com)/i.test(databaseUrl)) return true;
    if (isVercel) return true;
  }
  return false;
}

function resolveAppTimezone(): string {
  const isValidIanaTz = (tz: string): boolean => {
    if (!tz || tz.startsWith(':')) return false;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  };

  const explicitAppTz = (process.env.APP_TIMEZONE || '').trim();
  if (explicitAppTz && isValidIanaTz(explicitAppTz)) {
    return explicitAppTz;
  }

  // Vercel / AWS Lambda sets process.env.TZ = ':UTC' (invalid for Intl.DateTimeFormat)
  // and blocks overriding TZ. Ignore ':UTC' / 'UTC' system defaults and use Asia/Jakarta.
  const systemTz = (process.env.TZ || '').trim();
  if (
    !isVercel &&
    systemTz &&
    systemTz !== 'UTC' &&
    systemTz !== 'Etc/UTC' &&
    isValidIanaTz(systemTz)
  ) {
    return systemTz;
  }

  return 'Asia/Jakarta';
}

const serverSecretSeed = supabaseServiceRoleKey || databaseUrl;
const fallbackJwtSecret = serverSecretSeed
  ? crypto
      .createHmac('sha256', 'open-attendance-jwt-secret-v1')
      .update(serverSecretSeed)
      .digest('hex')
  : crypto.randomBytes(32).toString('hex');
const fallbackPinPepper = serverSecretSeed
  ? crypto
      .createHmac('sha256', 'open-attendance-pin-pepper-v1')
      .update(serverSecretSeed)
      .digest('hex')
  : crypto.randomBytes(32).toString('hex');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  isVercel,
  port: Number(process.env.API_PORT || process.env.PORT || 3000),
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || 1 : 1,
  tz: resolveAppTimezone(),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  supabase: {
    enabled: useSupabaseApi,
    url: supabaseUrl,
    serviceRoleKey: supabaseServiceRoleKey,
  },
  db: {
    dialect: resolveDialect(),
    databaseUrl,
    ssl: resolveDbSsl(),
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    name: process.env.DB_NAME || 'attendance',
    user: process.env.DB_USER || 'attendance',
    password: process.env.DB_PASSWORD || '',
    sqlitePath: process.env.SQLITE_PATH || '.data/attendance.sqlite',
  },
  security: {
    jwtSecret: (process.env.JWT_SECRET || '').trim() || fallbackJwtSecret,
    pinPepper: (process.env.PIN_PEPPER || '').trim() || fallbackPinPepper,
    hasConfiguredPepper: Boolean((process.env.PIN_PEPPER || '').trim() || serverSecretSeed),
    seedAdminUser: (process.env.SEED_ADMIN_USER || '').trim(),
    seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || '',
    tokenTtlSeconds: Number(process.env.SESSION_TTL_SECONDS || 28800), // 8 hours
  },
} as const;
