import crypto from 'node:crypto';
import 'dotenv/config';

export type DbDialect = 'postgres' | 'sqlite';

function resolveDialect(): DbDialect {
  const configured = (process.env.DB_CLIENT || '').trim().toLowerCase();
  if (configured === 'postgres' && process.env.DB_HOST && process.env.DB_PASSWORD) {
    return 'postgres';
  }
  if (configured === 'sqlite' || !process.env.DB_HOST || !process.env.DB_PASSWORD) {
    return 'sqlite';
  }
  return 'postgres';
}

const ephemeralJwtSecret = crypto.randomBytes(32).toString('hex');
const ephemeralPinPepper = crypto.randomBytes(32).toString('hex');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.API_PORT || process.env.PORT || 3000),
  trustProxy: process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || 1 : 1,
  tz: process.env.TZ || 'Asia/Jakarta',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  db: {
    dialect: resolveDialect(),
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 5432),
    name: process.env.DB_NAME || 'attendance',
    user: process.env.DB_USER || 'attendance',
    password: process.env.DB_PASSWORD || '',
    sqlitePath: process.env.SQLITE_PATH || '.data/attendance.sqlite',
  },
  security: {
    jwtSecret: process.env.JWT_SECRET || ephemeralJwtSecret,
    pinPepper: process.env.PIN_PEPPER || ephemeralPinPepper,
    hasConfiguredPepper: Boolean(process.env.PIN_PEPPER),
    seedAdminUser: (process.env.SEED_ADMIN_USER || '').trim(),
    seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || '',
    tokenTtlSeconds: Number(process.env.SESSION_TTL_SECONDS || 28800), // 8 hours
  },
} as const;
