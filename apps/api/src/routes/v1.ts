import { type Request, type Response, Router } from 'express';
import { env } from '../config/env.js';
import { isValidRfidUid, normalizeRfidUid } from '../credentials/rfid.js';
import {
  ADMIN_COOKIE_NAME,
  extractAdminToken,
  requireAdminAuth,
  requireMemberAuth,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { getDb } from '../db/connection.js';
import { aslabRepository, type AslabDailyArchive, type AslabShiftMember } from '../repositories/aslabRepository.js';
import { aslabScheduleRepository } from '../repositories/aslabScheduleRepository.js';
import {
  attendanceRepository,
  getNowInAppTz,
  type AttendanceLocation,
} from '../repositories/attendanceRepository.js';
import { systemRepository } from '../repositories/systemRepository.js';
import { userPortalRepository, type RequestCategory } from '../repositories/userPortalRepository.js';
import { pushService } from '../services/pushService.js';
import {
  deleteUndoSnapshot,
  getUndoSnapshot,
  saveUndoSnapshot,
  type AnnouncementSnapshot,
  type AttendanceSnapshot,
  type MemberSnapshot,
  type ScheduleSlotSnapshot,
} from '../utils/undoStore.js';
import {
  buildScheduleTemplateBuffer,
  parseScheduleFileBuffer,
  type DayKey,
  type ParsedScheduleSlot,
  type ScheduleRole,
} from '../services/scheduleImportService.js';
import {
  generateRotatingQrToken,
  hashPassword,
  parseCookieValue,
  signBiometricToken,
  signSessionToken,
  verifyBiometricToken,
  verifyPassword,
  verifyRotatingQrToken,
  verifySessionToken,
} from '../utils/crypto.js';

export const v1Router = Router();

const MEMBER_COOKIE_NAME = 'oa_member_session';
const MEMBER_COOKIE_TTL_SECONDS = 30 * 24 * 3600; // 30 days

function isHttpsRequest(req: Request): boolean {
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return req.secure || fwdProto === 'https';
}

function setMemberSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  res.cookie(MEMBER_COOKIE_NAME, token, {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    ...(https ? { partitioned: true } : {}),
    maxAge: MEMBER_COOKIE_TTL_SECONDS * 1000,
    path: '/',
  });
}

function clearMemberSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  res.clearCookie(MEMBER_COOKIE_NAME, {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    ...(https ? { partitioned: true } : {}),
    path: '/',
  });
}

function setAdminSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  res.cookie(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    ...(https ? { partitioned: true } : {}),
    maxAge: env.security.tokenTtlSeconds * 1000,
    path: '/',
  });
}

function clearAdminSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  res.clearCookie(ADMIN_COOKIE_NAME, {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    ...(https ? { partitioned: true } : {}),
    path: '/',
  });
}

function hasValidSameOriginCheck(req: Request): boolean {
  if (req.get('x-requested-with') === 'OpenAttendance') {
    return true;
  }
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const authLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'auth',
  message: 'Terlalu banyak percobaan login. Tunggu beberapa saat sebelum mencoba lagi.',
});

const kioskLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'kiosk',
  message: 'Terlalu banyak percobaan PIN pada perangkat ini. Tunggu sebentar.',
});

const probeLimiter = createRateLimiter({
  windowMs: 20 * 1000,
  maxRequests: 5,
  keyPrefix: 'probe',
  message: 'Batas uji rate limit tercapai (maks 5 permintaan / 20 detik).',
});

const resetRequestLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 8,
  keyPrefix: 'pwreset',
  message: 'Terlalu banyak permintaan reset password / device. Tunggu beberapa menit sebelum mencoba lagi.',
});

const deviceResetLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'devreset',
  message: 'Terlalu banyak percobaan reset device. Tunggu beberapa menit sebelum mencoba lagi.',
});

// Fast liveness probe for load balancers (no DB query)
v1Router.get('/health/live', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    data: {
      status: 'alive',
      uptimeSeconds: Math.floor(process.uptime()),
      serverTime: new Date().toISOString(),
    },
    error: null,
  });
});

// Readiness & database diagnostics endpoint
v1Router.get('/health', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const snapshot = await systemRepository.getHealthSnapshot();
    const settings = await systemRepository.getSettingsMap();

    res.json({
      ok: true,
      data: {
        status: 'healthy',
        database: env.supabase.enabled ? 'supabase' : snapshot.dialect,
        dbLatencyMs: snapshot.dbLatencyMs,
        migrationsApplied: snapshot.migrations,
        tables: snapshot.tableCounts,
        organizationName: settings.organization_name || 'Open Attendance',
        timezone: env.tz,
        security: {
          passwordHashing: 'scrypt (per-user salt)',
          sessionAuth: 'HMAC-SHA256 Bearer',
          pinStorageReady: 'HMAC-SHA256 + server pepper',
          rateLimitEnabled: true,
          trustProxyHops: env.trustProxy,
          configuredPepper: env.security.hasConfiguredPepper,
        },
        serverTime: new Date().toISOString(),
      },
      error: null,
    });
  } catch (err) {
    const dbErr = Object.assign(new Error('Database health check failed'), { status: 503, cause: err });
    next(dbErr);
  }
});

// Lightweight rate-limit test endpoint for Stage 1 verification
v1Router.get('/system/rate-probe', probeLimiter, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    data: {
      message: 'Permintaan diterima oleh rate limiter.',
      timestamp: new Date().toISOString(),
    },
    error: null,
  });
});

function safeJsonParse<T>(raw: string | undefined | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// Fast combined startup bootstrap: replaces 6 separate startup API calls with 1 lightweight request
v1Router.get('/bootstrap', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId.trim().slice(0, 128) : '';
    const { token: adminToken } = extractAdminToken(req);
    const adminSession = adminToken ? verifySessionToken(adminToken) : null;
    const memberCookieToken = parseCookieValue(req.headers.cookie, MEMBER_COOKIE_NAME);
    const memberPayload =
      memberCookieToken && deviceId ? verifySessionToken(memberCookieToken) : null;
    const validMemberSession =
      memberPayload && memberPayload.role === 'member' && memberPayload.deviceId === deviceId
        ? memberPayload
        : null;

    const [hasAdmin, settingsMap, dbAdmin, restoredMember] = await Promise.all([
      systemRepository.hasAnyAdmin(),
      systemRepository.getSettingsMap(),
      adminSession && adminSession.role === 'admin'
        ? systemRepository.findAdminById(adminSession.sub)
        : Promise.resolve(null),
      validMemberSession
        ? userPortalRepository.restorePortalUserSession(validMemberSession.sub, deviceId)
        : Promise.resolve(null),
    ]);

    const showDefaultAdminHint = settingsMap.admin_force_credential_update === 'true';

    let authData: {
      needsSetup: boolean;
      showDefaultAdminHint: boolean;
      authenticated: boolean;
      token: string | null;
      admin: { id: number; username: string; mustChangeCredentials: boolean } | null;
      adminLock: Awaited<ReturnType<typeof systemRepository.getAdminLockState>> | null;
      lockBlocked?: boolean;
    } = {
      needsSetup: !hasAdmin,
      showDefaultAdminHint,
      authenticated: false,
      token: null,
      admin: null,
      adminLock: null,
    };

    if (dbAdmin) {
      const adminLock = await systemRepository.getAdminLockState(dbAdmin.id, deviceId, dbAdmin);
      if (adminLock.isLocked && !adminLock.isOwnDevice) {
        clearAdminSessionCookie(req, res);
        authData = {
          needsSetup: !hasAdmin,
          showDefaultAdminHint,
          authenticated: false,
          token: null,
          admin: null,
          adminLock,
          lockBlocked: true,
        };
      } else {
        const defaultUser = (process.env.SEED_ADMIN_USER || 'admin').trim().toLowerCase();
        const mustChangeCredentials =
          showDefaultAdminHint && dbAdmin.username.trim().toLowerCase() === defaultUser;
        const freshToken = signSessionToken({ id: dbAdmin.id, username: dbAdmin.username });
        setAdminSessionCookie(req, res, freshToken);
        authData = {
          needsSetup: !hasAdmin,
          showDefaultAdminHint,
          authenticated: true,
          token: freshToken,
          admin: { id: dbAdmin.id, username: dbAdmin.username, mustChangeCredentials },
          adminLock,
        };
      }
    }

    let userSession: {
      authenticated: boolean;
      token: string | null;
      user: typeof restoredMember;
    } = { authenticated: false, token: null, user: null };

    if (restoredMember && deviceId) {
      const preservedLoginAtMs = memberPayload?.loginAtMs ?? (memberPayload ? memberPayload.iat * 1000 : Date.now());
      const freshUserToken = signSessionToken(
        { id: restoredMember.memberId, username: restoredMember.username },
        'member',
        deviceId,
        undefined,
        preservedLoginAtMs
      );
      const refreshedCookie = signSessionToken(
        { id: restoredMember.memberId, username: restoredMember.username },
        'member',
        deviceId,
        MEMBER_COOKIE_TTL_SECONDS,
        preservedLoginAtMs
      );
      setMemberSessionCookie(req, res, refreshedCookie);
      userSession = {
        authenticated: true,
        token: freshUserToken,
        user: restoredMember,
      };
    } else if (memberCookieToken && deviceId && (!validMemberSession || !restoredMember)) {
      clearMemberSessionCookie(req, res);
    }

    const rawBundle = settingsMap.ui_theme_bundle;
    const rawLegacyTheme = settingsMap.ui_theme_config;
    const rawOrgLogo = settingsMap.organization_logo || '';
    const bundle = safeJsonParse<Record<string, unknown>>(rawBundle);
    const legacyTheme = !bundle ? safeJsonParse<Record<string, unknown>>(rawLegacyTheme) : null;

    res.json({
      ok: true,
      data: {
        auth: authData,
        userSession,
        aslabMode: settingsMap.aslab_mode !== 'false',
        userPortalConfig: safeJsonParse<Record<string, unknown>>(settingsMap.user_portal_config),
        scheduleSopConfig: safeJsonParse<Record<string, unknown>>(settingsMap.schedule_sop_config),
        theme: {
          bundle,
          legacyTheme,
          organizationName: settingsMap.organization_name || 'Open Attendance',
          organizationLogo: isValidLogoDataUrl(rawOrgLogo) ? rawOrgLogo : '',
        },
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

// Check whether initial admin setup is needed and verify current session (Bearer or HttpOnly cookie)
v1Router.get('/auth/status', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId.trim().slice(0, 128) : '';
    const { token } = extractAdminToken(req);
    const session = token ? verifySessionToken(token) : null;

    const [hasAdmin, showDefaultAdminHint, dbAdmin] = await Promise.all([
      systemRepository.hasAnyAdmin(),
      systemRepository.shouldShowDefaultAdminHint(),
      session && session.role === 'admin'
        ? systemRepository.findAdminById(session.sub)
        : Promise.resolve(null),
    ]);

    if (dbAdmin) {
      const adminLock = await systemRepository.getAdminLockState(dbAdmin.id, deviceId, dbAdmin);
      if (adminLock.isLocked && !adminLock.isOwnDevice) {
        clearAdminSessionCookie(req, res);
        res.json({
          ok: true,
          data: {
            needsSetup: !hasAdmin,
            showDefaultAdminHint,
            authenticated: false,
            token: null,
            admin: null,
            adminLock,
            lockBlocked: true,
          },
          error: null,
        });
        return;
      }

      const defaultUser = (process.env.SEED_ADMIN_USER || 'admin').trim().toLowerCase();
      const mustChangeCredentials =
        showDefaultAdminHint && dbAdmin.username.trim().toLowerCase() === defaultUser;
      const freshToken = signSessionToken({ id: dbAdmin.id, username: dbAdmin.username });
      setAdminSessionCookie(req, res, freshToken);

      res.json({
        ok: true,
        data: {
          needsSetup: !hasAdmin,
          showDefaultAdminHint,
          authenticated: true,
          token: freshToken,
          admin: { id: dbAdmin.id, username: dbAdmin.username, mustChangeCredentials },
          adminLock,
        },
        error: null,
      });
      return;
    }

    res.json({
      ok: true,
      data: {
        needsSetup: !hasAdmin,
        showDefaultAdminHint,
        authenticated: false,
        token: null,
        admin: null,
        adminLock: null,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

// One-time initial admin claim (locks permanently once first admin exists)
v1Router.post('/auth/setup', authLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as { username?: unknown; password?: unknown; deviceId?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : '';

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Username harus 3-32 karakter (huruf, angka, titik, atau underscore).',
        },
      });
      return;
    }

    if (password.length < 8 || password.length > 128) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Password minimal 8 karakter.',
        },
      });
      return;
    }

    const exists = await systemRepository.hasAnyAdmin();
    if (exists) {
      res.status(409).json({
        ok: false,
        data: null,
        error: {
          code: 'ADMIN_ALREADY_EXISTS',
          message: 'Akun admin awal sudah dibuat. Silakan login.',
        },
      });
      return;
    }

    const passwordHash = await hashPassword(password);
    const admin = await systemRepository.createInitialAdmin(username, passwordHash);
    const adminLock = await systemRepository.applyShift1AutoLockIfEligible(admin.id, deviceId);
    await systemRepository.logAudit(admin.id, 'INITIAL_ADMIN_CREATED', `admin:${admin.username}`);

    const token = signSessionToken(admin);
    setAdminSessionCookie(req, res, token);
    res.status(201).json({
      ok: true,
      data: {
        token,
        admin,
        adminLock,
      },
      error: null,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ADMIN_ALREADY_EXISTS') {
      res.status(409).json({
        ok: false,
        data: null,
        error: {
          code: 'ADMIN_ALREADY_EXISTS',
          message: 'Akun admin awal sudah dibuat. Silakan login.',
        },
      });
      return;
    }
    next(err);
  }
});

// Standard admin login (username + password + DB-backed device lock check)
v1Router.post('/auth/login', authLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as { username?: unknown; password?: unknown; deviceId?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : '';

    if (!username || !password) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Username dan password wajib diisi.',
        },
      });
      return;
    }

    const admin = await systemRepository.findAdminByUsername(username);
    const isValid = admin ? await verifyPassword(password, admin.password_hash) : false;

    if (!admin || !isValid) {
      res.status(401).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Username atau password salah.',
        },
      });
      return;
    }

    // Check DB-backed Admin Lock (auto-unlocks at 18:00 WIB or next day) using prefetched row
    const existingLock = await systemRepository.getAdminLockState(admin.id, deviceId, admin);
    if (existingLock.isLocked && !existingLock.isOwnDevice) {
      res.status(403).json({
        ok: false,
        data: null,
        error: {
          code: 'ADMIN_LOCKED',
          message:
            'Akun Admin sedang aktif & terkunci di perangkat lain (otomatis terbuka pukul 18:00 WIB). Nonaktifkan Lock Admin dari perangkat utama terlebih dahulu.',
        },
      });
      return;
    }

    // Default auto-lock when Admin first logs in during Shift 1 (07:00 - 09:30 WIB)
    const adminLock =
      !existingLock.isLocked && existingLock.isShift1Window && deviceId
        ? await systemRepository.setAdminLock(admin.id, true, deviceId)
        : existingLock;

    const token = signSessionToken({ id: admin.id, username: admin.username });
    setAdminSessionCookie(req, res, token);
    const mustChangeCredentials = await systemRepository.mustChangeInitialAdminCredentials(
      admin.username
    );

    // Auto-record daily AT self-attendance on first login of the day (non-Sunday, before 17:30)
    let autoAtResult: {
      autoCheckedIn: boolean;
      status: Awaited<ReturnType<typeof attendanceRepository.getAdminSelfAttendanceStatus>>;
      atLateTriggered: boolean;
    } | null = null;
    try {
      autoAtResult = await attendanceRepository.ensureAutoAdminSelfAttendance(admin.id);
    } catch {
      autoAtResult = null;
    }

    // Fire audit logs without blocking login response
    void systemRepository
      .logAudit(admin.id, 'ADMIN_LOGIN', `admin:${admin.username}`)
      .catch(() => {});
    if (adminLock.isLocked && !existingLock.isLocked) {
      void systemRepository
        .logAudit(admin.id, 'ADMIN_LOCK_AUTO_SHIFT1', `device:${deviceId.slice(0, 16)}`)
        .catch(() => {});
    }
    if (autoAtResult?.autoCheckedIn) {
      void systemRepository
        .logAudit(admin.id, 'ADMIN_AUTO_ATTEND', `status:${autoAtResult.status.status || 'on_time'}`)
        .catch(() => {});
    }

    res.json({
      ok: true,
      data: {
        token,
        admin: {
          id: admin.id,
          username: admin.username,
          mustChangeCredentials,
        },
        adminLock,
        atStatus: autoAtResult?.status || null,
        autoCheckedIn: Boolean(autoAtResult?.autoCheckedIn),
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

// Admin Lock status & toggle (DB-backed, prevents login on other devices while active)
v1Router.get('/admin/lock', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.admin) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi admin diperlukan.' },
      });
      return;
    }
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId.trim().slice(0, 128) : '';
    const state = await systemRepository.getAdminLockState(req.admin.sub, deviceId);
    res.json({ ok: true, data: state, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/admin/lock', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.admin) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi admin diperlukan.' },
      });
      return;
    }
    const body = (req.body || {}) as { locked?: unknown; deviceId?: unknown };
    if (typeof body.locked !== 'boolean') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Status kunci admin tidak valid.' },
      });
      return;
    }
    const deviceId =
      typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : '';
    if (body.locked && !deviceId) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'ID perangkat diperlukan untuk mengunci admin.' },
      });
      return;
    }

    const current = await systemRepository.getAdminLockState(req.admin.sub, deviceId);
    if (current.isLocked && !current.isOwnDevice) {
      res.status(403).json({
        ok: false,
        data: null,
        error: {
          code: 'ADMIN_LOCKED',
          message: 'Kunci admin hanya bisa diubah dari perangkat utama yang sedang mengunci.',
        },
      });
      return;
    }

    const updated = await systemRepository.setAdminLock(req.admin.sub, body.locked, deviceId);
    await systemRepository.logAudit(
      req.admin.sub,
      body.locked ? 'ADMIN_LOCK_ENABLED' : 'ADMIN_LOCK_DISABLED',
      `admin:${req.admin.username}`
    );
    res.json({ ok: true, data: updated, error: null });
  } catch (err) {
    next(err);
  }
});

async function listAtCandidatesForToday(): Promise<
  Array<{
    memberId: number;
    name: string;
    code: string;
    isScheduledToday: boolean;
    shiftNumbersToday: number[];
    isActive: boolean;
  }>
> {
  const db = getDb();
  const nowInfo = getNowInAppTz();
  const [y, m, d] = nowInfo.isoDate.split('-').map(Number);
  const shortDays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
  const todayDayKey = shortDays[new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay()] || 'mon';

  const members = await db.query<{
    id: number;
    name: string;
    code: string;
    is_active: number | boolean;
  }>('SELECT id, name, code, is_active FROM members WHERE is_active = ? ORDER BY name ASC', [
    db.dialect === 'postgres' ? true : 1,
  ]);

  let schedules: Array<{
    member_id: number;
    day_key: string;
    shift_number: number;
    default_role: string;
  }> = [];
  try {
    schedules = await db.query<{
      member_id: number;
      day_key: string;
      shift_number: number;
      default_role: string;
    }>('SELECT member_id, day_key, shift_number, default_role FROM aslab_schedules');
  } catch {
    schedules = [];
  }

  const atRoleMemberIds = new Set<number>();
  const todayShiftsByMember = new Map<number, Set<number>>();
  for (const s of schedules) {
    const roleUpper = String(s.default_role || '').trim().toUpperCase();
    if (roleUpper === 'AT') {
      atRoleMemberIds.add(Number(s.member_id));
    }
    if (String(s.day_key || '').toLowerCase() === todayDayKey) {
      let set = todayShiftsByMember.get(Number(s.member_id));
      if (!set) {
        set = new Set<number>();
        todayShiftsByMember.set(Number(s.member_id), set);
      }
      set.add(Number(s.shift_number));
    }
  }

  const candidates = members
    .filter((mem) => {
      const codeUpper = String(mem.code || '').trim().toUpperCase();
      return codeUpper === 'AT' || atRoleMemberIds.has(Number(mem.id));
    })
    .map((mem) => {
      const shifts = Array.from(todayShiftsByMember.get(Number(mem.id)) || []).sort((a, b) => a - b);
      return {
        memberId: Number(mem.id),
        name: String(mem.name),
        code: String(mem.code || 'AT'),
        isScheduledToday: shifts.length > 0,
        shiftNumbersToday: shifts,
        isActive: Boolean(mem.is_active),
      };
    });

  candidates.sort((a, b) => {
    if (a.isScheduledToday !== b.isScheduledToday) return a.isScheduledToday ? -1 : 1;
    return a.name.localeCompare(b.name, 'id');
  });

  return candidates;
}

// Admin (Asisten Tetap / AT) self-attendance status (auto-checks in on new day) & holder selection
v1Router.get('/admin/self-attendance', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.admin) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi admin diperlukan.' },
      });
      return;
    }
    const status = await attendanceRepository.getAdminSelfAttendanceStatus(req.admin.sub);
    const [atLateOverview, atCandidates] = await Promise.all([
      aslabScheduleRepository.getTodayAtLateOverview(),
      listAtCandidatesForToday(),
    ]);
    res.json({
      ok: true,
      data: {
        ...status,
        autoCheckedIn: false,
        atLateOverview,
        atCandidates,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/admin/at-control-logs', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const db = getDb();
    const rows = await db.query<{
      id: number;
      action: string;
      target: string;
      created_at: string;
    }>(
      `SELECT id, action, target, created_at
       FROM audit_logs
       WHERE action IN ('ADMIN_HOLDER_NAMED', 'ADMIN_HOLDER_UNSCHEDULED', 'ADMIN_COMPENSATION_MODE', 'ADMIN_AT_RECLAIMED_CONTROL')
       ORDER BY id DESC
       LIMIT 50`
    );
    res.json({
      ok: true,
      data: rows.map((r) => ({
        id: Number(r.id),
        action: String(r.action),
        target: String(r.target || ''),
        scheduled: r.action === 'ADMIN_HOLDER_NAMED' || r.action === 'ADMIN_AT_RECLAIMED_CONTROL',
        createdAt: String(r.created_at),
      })),
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/admin/self-attendance/holder', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.admin) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi admin diperlukan.' },
      });
      return;
    }
    const body = (req.body || {}) as {
      holderName?: unknown;
      memberId?: unknown;
      confirmedUnscheduled?: unknown;
      compensationMode?: unknown;
      location?: {
        lat?: unknown;
        lng?: unknown;
        accuracy?: unknown;
        capturedAt?: unknown;
      } | null;
    };
    const holderName =
      typeof body.holderName === 'string'
        ? body.holderName.trim().replace(/\s+/g, ' ').slice(0, 80)
        : '';
    const requestedMemberId =
      typeof body.memberId === 'number' && Number.isInteger(body.memberId) && body.memberId > 0
        ? body.memberId
        : null;
    const confirmedUnscheduled = Boolean(body.confirmedUnscheduled);
    const requestedCompensation = Boolean(body.compensationMode);

    let validatedLocation: AttendanceLocation | null = null;
    const rawLoc = body.location;
    if (rawLoc && typeof rawLoc === 'object') {
      const lat = Number(rawLoc.lat);
      const lng = Number(rawLoc.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        const rawAcc = Number(rawLoc.accuracy);
        const accuracy = Number.isFinite(rawAcc) && rawAcc >= 0 && rawAcc <= 50000 ? rawAcc : null;
        const capturedAt =
          typeof rawLoc.capturedAt === 'string' && !Number.isNaN(Date.parse(rawLoc.capturedAt))
            ? new Date(rawLoc.capturedAt).toISOString()
            : new Date().toISOString();
        validatedLocation = { lat, lng, accuracy, capturedAt };
      }
    }

    const db = getDb();
    const nowInfo = getNowInAppTz();
    const [deadline, settingsMap, atCandidates] = await Promise.all([
      attendanceRepository.getTodayAtLateDeadline(),
      systemRepository.getSettingsMap(),
      listAtCandidatesForToday(),
    ]);
    const atSelfScannedToday = settingsMap['at_self_scanned_date'] === nowInfo.isoDate;

    const matchedCandidate = requestedMemberId
      ? atCandidates.find((c) => c.memberId === requestedMemberId) || null
      : atCandidates.find((c) => c.name.toLowerCase() === holderName.toLowerCase()) || null;

    // Compensation mode: allowed when past late threshold (or explicitly requested when AT hasn't arrived).
    // NEVER marks any AT as present (hadir) — they remain absent until personally scanning QR via the assistant app!
    if (requestedCompensation || (deadline.isPastLateThreshold && !atSelfScannedToday)) {
      const displayLabel = matchedCandidate?.name || holderName || 'Mode Kompensasi (AT Belum Hadir)';
      const { member: linkedAdminMember } = await attendanceRepository.findLinkedMemberForAdmin(
        req.admin.sub,
        false
      );
      if (linkedAdminMember) {
        await db
          .execute(
            `DELETE FROM attendances WHERE member_id = ? AND date = ? AND note LIKE '%Auto-absen login%'`,
            [linkedAdminMember.id, nowInfo.isoDate]
          )
          .catch(() => {});
      }

      await Promise.all([
        systemRepository.upsertSetting('at_control_mode', 'compensation'),
        systemRepository.upsertSetting('at_control_date', nowInfo.isoDate),
        systemRepository.upsertSetting(
          'at_control_pending_member_id',
          matchedCandidate ? String(matchedCandidate.memberId) : ''
        ),
        systemRepository.upsertSetting('at_holder_name', displayLabel),
        systemRepository.upsertSetting('at_holder_date', nowInfo.isoDate),
      ]);

      await aslabScheduleRepository.createOrSyncAtLateEvent({
        date: nowInfo.isoDate,
        atHolderName: displayLabel,
        checkInMinutes: nowInfo.minutesSinceMidnight,
        atMemberId: matchedCandidate?.memberId ?? null,
      });

      await systemRepository.logAudit(
        req.admin.sub,
        'ADMIN_COMPENSATION_MODE',
        `${displayLabel} (AT belum hadir · wajib scan QR via app asisten)`
      );

      const [status, atLateOverview, nextCandidates] = await Promise.all([
        attendanceRepository.getAdminSelfAttendanceStatus(req.admin.sub),
        aslabScheduleRepository.getTodayAtLateOverview(),
        listAtCandidatesForToday(),
      ]);

      res.json({
        ok: true,
        data: {
          ...status,
          activeHolderName: displayLabel,
          attendanceRecorded: false,
          compensationActivated: true,
          atLateOverview,
          atCandidates: nextCandidates,
        },
        error: null,
      });
      return;
    }

    if (holderName.length < 2) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama pemegang akun Asisten Tetap (AT) minimal 2 karakter wajib diisi.',
        },
      });
      return;
    }

    const isScheduledToday = matchedCandidate ? matchedCandidate.isScheduledToday : false;

    // If an AT is selected who is NOT scheduled today and not yet confirmed, ask for confirmation first
    if (!isScheduledToday && !confirmedUnscheduled) {
      res.status(409).json({
        ok: false,
        data: {
          requiresConfirmation: true,
          holderName: matchedCandidate?.name || holderName,
          isScheduledToday: false,
        },
        error: {
          code: 'UNSCHEDULED_AT_CONFIRM_REQUIRED',
          message: `${matchedCandidate?.name || holderName} tidak terdaftar pada jadwal hari ini. Konfirmasi terlebih dahulu untuk melanjutkan.`,
        },
      });
      return;
    }

    if (isScheduledToday && matchedCandidate) {
      // Scheduled AT selected BEFORE late threshold: set holder name AND record them as present (hadir)
      await Promise.all([
        systemRepository.upsertSetting('at_holder_name', matchedCandidate.name),
        systemRepository.upsertSetting('at_holder_date', nowInfo.isoDate),
        systemRepository.upsertSetting('at_control_mode', 'active'),
        systemRepository.upsertSetting('at_control_date', nowInfo.isoDate),
        systemRepository.upsertSetting('at_control_pending_member_id', ''),
      ]);
      const existingAtt = await db.query<{ id: number; location_lat: number | null }>(
        'SELECT id, location_lat FROM attendances WHERE member_id = ? AND date = ? LIMIT 1',
        [matchedCandidate.memberId, nowInfo.isoDate]
      );
      if (existingAtt.length === 0) {
        await attendanceRepository.recordAttendanceForMember(
          {
            id: matchedCandidate.memberId,
            name: matchedCandidate.name,
            code: matchedCandidate.code,
            isActive: true,
          },
          'qr',
          `[Pemegang Akun AT] ${matchedCandidate.name}`,
          validatedLocation
        );
      } else if (existingAtt[0].location_lat === null && validatedLocation) {
        await db.execute(
          `UPDATE attendances
           SET location_lat = ?, location_lng = ?, location_accuracy = ?, location_captured_at = ?
           WHERE id = ?`,
          [
            validatedLocation.lat,
            validatedLocation.lng,
            validatedLocation.accuracy ?? null,
            validatedLocation.capturedAt ?? new Date().toISOString(),
            existingAtt[0].id,
          ]
        );
      }
      await systemRepository.logAudit(
        req.admin.sub,
        'ADMIN_HOLDER_NAMED',
        `${matchedCandidate.name} (terjadwal)`
      );
      const { aslabScheduleRepository: schedRepo } = await import(
        '../repositories/aslabScheduleRepository.js'
      );
      await schedRepo.updateEventHolderName(nowInfo.isoDate, matchedCandidate.name);
      const [status, atLateOverview, nextCandidates] = await Promise.all([
        attendanceRepository.getAdminSelfAttendanceStatus(req.admin.sub),
        aslabScheduleRepository.getTodayAtLateOverview(),
        listAtCandidatesForToday(),
      ]);
      res.json({
        ok: true,
        data: {
          ...status,
          activeHolderName: matchedCandidate.name,
          checkedIn: true,
          attendanceRecorded: true,
          atLateOverview,
          atCandidates: nextCandidates,
        },
        error: null,
      });
      return;
    }

    // Confirmed UNSCHEDULED AT: do NOT record attendance (tidak hadir di absensi),
    // clean up any placeholder auto-login attendance row for today, and DO write an audit log entry.
    const resolvedName = matchedCandidate?.name || holderName;
    const { member: linkedAdminMember } = await attendanceRepository.findLinkedMemberForAdmin(
      req.admin.sub,
      false
    );
    if (linkedAdminMember) {
      await db
        .execute(
          `DELETE FROM attendances WHERE member_id = ? AND date = ? AND note LIKE '%Auto-absen login%'`,
          [linkedAdminMember.id, nowInfo.isoDate]
        )
        .catch(() => {});
    }
    await Promise.all([
      systemRepository.upsertSetting('at_holder_name', resolvedName),
      systemRepository.upsertSetting('at_holder_date', nowInfo.isoDate),
    ]);
    await systemRepository.logAudit(
      req.admin.sub,
      'ADMIN_HOLDER_UNSCHEDULED',
      `${resolvedName} (tidak terjadwal · tanpa absen)`
    );
    const { aslabScheduleRepository: schedRepo } = await import(
      '../repositories/aslabScheduleRepository.js'
    );
    await schedRepo.updateEventHolderName(nowInfo.isoDate, resolvedName);

    const [status, atLateOverview, nextCandidates] = await Promise.all([
      attendanceRepository.getAdminSelfAttendanceStatus(req.admin.sub),
      aslabScheduleRepository.getTodayAtLateOverview(),
      listAtCandidatesForToday(),
    ]);
    res.json({
      ok: true,
      data: {
        ...status,
        activeHolderName: resolvedName,
        attendanceRecorded: false,
        atLateOverview,
        atCandidates: nextCandidates,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/admin/self-attend', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.admin) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi admin diperlukan.' },
      });
      return;
    }
    const body = (req.body || {}) as {
      holderName?: unknown;
      location?: {
        lat?: unknown;
        lng?: unknown;
        accuracy?: unknown;
        capturedAt?: unknown;
      } | null;
    };
    const holderName =
      typeof body.holderName === 'string'
        ? body.holderName.trim().replace(/\s+/g, ' ').slice(0, 80)
        : '';

    let validatedLocation: AttendanceLocation | null = null;
    const rawLoc = body.location;
    if (rawLoc && typeof rawLoc === 'object') {
      const lat = Number(rawLoc.lat);
      const lng = Number(rawLoc.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        const rawAcc = Number(rawLoc.accuracy);
        const accuracy = Number.isFinite(rawAcc) && rawAcc >= 0 && rawAcc <= 50000 ? rawAcc : null;
        const capturedAt =
          typeof rawLoc.capturedAt === 'string' && !Number.isNaN(Date.parse(rawLoc.capturedAt))
            ? new Date(rawLoc.capturedAt).toISOString()
            : new Date().toISOString();
        validatedLocation = { lat, lng, accuracy, capturedAt };
      }
    }

    if (holderName.length < 2) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama pemegang akun Asisten Tetap (AT) minimal 2 karakter wajib diisi.',
        },
      });
      return;
    }

    const result = await attendanceRepository.recordAdminSelfAttendance(
      req.admin.sub,
      holderName,
      validatedLocation
    );
    await systemRepository.logAudit(
      req.admin.sub,
      'ADMIN_SELF_ATTEND',
      `${result.member.code}:${holderName}`
    );
    const status = await attendanceRepository.getAdminSelfAttendanceStatus(req.admin.sub);
    res.json({ ok: true, data: { result, status }, error: null });
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'ALREADY_COMPLETED') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'ALREADY_COMPLETED', message: (err as Error).message },
      });
      return;
    }
    if (code === 'KIOSK_CLOSED') {
      res.status(403).json({
        ok: false,
        data: null,
        error: { code: 'KIOSK_CLOSED', message: (err as Error).message },
      });
      return;
    }
    next(err);
  }
});

v1Router.put('/auth/credentials', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.admin) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi admin diperlukan.' },
      });
      return;
    }

    const body = (req.body || {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Username baru harus 3-32 karakter (huruf, angka, titik, atau underscore).',
        },
      });
      return;
    }

    if (password.length < 8 || password.length > 128) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Password baru minimal 8 karakter.',
        },
      });
      return;
    }

    const passwordHash = await hashPassword(password);
    const updated = await systemRepository.updateAdminCredentials(
      req.admin.sub,
      username,
      passwordHash
    );
    await systemRepository.logAudit(
      updated.id,
      'ADMIN_CREDENTIALS_UPDATED',
      `admin:${updated.username}`
    );
    const freshToken = signSessionToken(updated);
    setAdminSessionCookie(req, res, freshToken);

    res.json({
      ok: true,
      data: {
        token: freshToken,
        admin: {
          id: updated.id,
          username: updated.username,
          mustChangeCredentials: false,
        },
      },
      error: null,
    });
  } catch (err) {
    if ((err as Error).message === 'USERNAME_TAKEN') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'USERNAME_TAKEN', message: 'Username tersebut sudah digunakan admin lain.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.post('/auth/logout', async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!hasValidSameOriginCheck(req)) {
      res.status(403).json({
        ok: false,
        data: null,
        error: { code: 'CSRF_CHECK_FAILED', message: 'Asal permintaan tidak valid.' },
      });
      return;
    }
    const { token } = extractAdminToken(req);
    const session = token ? verifySessionToken(token) : null;
    if (session && session.role === 'admin') {
      await systemRepository.logAudit(session.sub, 'ADMIN_LOGOUT', `admin:${session.username}`);
    }
    clearAdminSessionCookie(req, res);
    res.json({
      ok: true,
      data: { loggedOut: true },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/system/audit-logs', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const logs = await systemRepository.getRecentAuditLogs(15);
    res.json({
      ok: true,
      data: { logs },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const MAX_LOGO_DATA_URL_LENGTH = 260_000;

function isValidHex(val: unknown): val is string {
  return typeof val === 'string' && HEX_COLOR_RE.test(val.trim());
}

function isValidLogoDataUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  if (val === '') return true;
  return val.length <= MAX_LOGO_DATA_URL_LENGTH && SAFE_LOGO_DATA_URL_RE.test(val);
}

v1Router.get('/theme', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const rawBundle = await systemRepository.getSetting('ui_theme_bundle');
    const rawLegacyTheme = await systemRepository.getSetting('ui_theme_config');
    const orgName = (await systemRepository.getSetting('organization_name')) || 'Open Attendance';
    const rawOrgLogo = (await systemRepository.getSetting('organization_logo')) || '';
    const organizationLogo = isValidLogoDataUrl(rawOrgLogo) ? rawOrgLogo : '';

    let bundle: Record<string, unknown> | null = null;
    if (rawBundle) {
      try {
        bundle = JSON.parse(rawBundle) as Record<string, unknown>;
      } catch {
        bundle = null;
      }
    }

    let legacyTheme: Record<string, unknown> | null = null;
    if (!bundle && rawLegacyTheme) {
      try {
        legacyTheme = JSON.parse(rawLegacyTheme) as Record<string, unknown>;
      } catch {
        legacyTheme = null;
      }
    }

    res.json({
      ok: true,
      data: {
        bundle,
        legacyTheme,
        organizationName: orgName,
        organizationLogo,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/theme', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const payload = req.body as
      | { activeVersionId?: unknown; versions?: Array<Record<string, unknown>> }
      | undefined;

    if (
      !payload ||
      typeof payload !== 'object' ||
      typeof payload.activeVersionId !== 'string' ||
      !Array.isArray(payload.versions) ||
      payload.versions.length === 0 ||
      payload.versions.length > 25
    ) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Format daftar versi tema tidak valid (minimal 1, maksimal 25 versi).',
        },
      });
      return;
    }

    const colorKeys = [
      'accent',
      'bg',
      'surface',
      'headingPrimary',
      'headingSection',
      'headingSub',
    ] as const;

    for (const ver of payload.versions) {
      const cfg = (ver?.config || {}) as Record<string, unknown>;
      const colors = (cfg.colors || {}) as Record<string, unknown>;
      for (const k of colorKeys) {
        if (colors[k] !== undefined && !isValidHex(colors[k])) {
          res.status(400).json({
            ok: false,
            data: null,
            error: {
              code: 'VALIDATION_ERROR',
              message: `Format warna '${k}' harus berupa hex 6 digit (contoh: #0F172A).`,
            },
          });
          return;
        }
      }
    }

    const activeVersion =
      payload.versions.find((v) => v.id === payload.activeVersionId) || payload.versions[0];
    const activeConfig = (activeVersion?.config || {}) as Record<string, unknown>;
    const orgTitle =
      typeof activeConfig.orgTitle === 'string'
        ? activeConfig.orgTitle.trim().slice(0, 60)
        : 'Open Attendance';

    await systemRepository.upsertSetting('ui_theme_bundle', JSON.stringify(payload));
    if (orgTitle) {
      await systemRepository.upsertSetting('organization_name', orgTitle);
    }

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'THEME_BUNDLE_UPDATED',
        `active:${String(activeVersion?.name || payload.activeVersionId).slice(0, 48)}`
      );
    }

    res.json({
      ok: true,
      data: { saved: true, bundle: payload },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

const ALLOWED_PROFILES = new Set(['employee', 'student', 'university']);

v1Router.get('/user-portal', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const raw = await systemRepository.getSetting('user_portal_config');
    let config: Record<string, unknown> | null = null;
    if (raw) {
      try {
        config = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        config = null;
      }
    }
    res.json({
      ok: true,
      data: { config },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/user-portal', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { profileType?: unknown; features?: unknown } | undefined;
    const profileType = typeof body?.profileType === 'string' ? body.profileType : '';

    if (!ALLOWED_PROFILES.has(profileType)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Tipe profil user harus employee, student, atau university.',
        },
      });
      return;
    }

    const rawFeatures = body?.features;
    if (!rawFeatures || typeof rawFeatures !== 'object' || Array.isArray(rawFeatures)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Daftar fitur harus berupa objek boolean.',
        },
      });
      return;
    }

    const sanitizedFeatures: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(rawFeatures as Record<string, unknown>)) {
      if (/^[a-z0-9_]{2,48}$/.test(k) && typeof v === 'boolean') {
        sanitizedFeatures[k] = v;
      }
    }

    const configToSave = {
      profileType,
      features: sanitizedFeatures,
    };

    await systemRepository.upsertSetting('user_portal_config', JSON.stringify(configToSave));
    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'USER_PORTAL_CONFIG_UPDATED',
        `profile:${profileType}`
      );
    }

    res.json({
      ok: true,
      data: { saved: true, config: configToSave },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});


const TIME_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const SOP_CATEGORIES = new Set(['late', 'absent', 'missing_checkout', 'custom']);

v1Router.get('/schedule-sop', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const raw = await systemRepository.getSetting('schedule_sop_config');
    let config: Record<string, unknown> | null = null;
    if (raw) {
      try {
        config = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        config = null;
      }
    }
    res.json({
      ok: true,
      data: { config },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/schedule-sop', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { schedule?: unknown; sopRules?: unknown } | undefined;
    const rawSchedule = body?.schedule as Record<string, unknown> | undefined;
    const rawRules = body?.sopRules;

    if (!rawSchedule || typeof rawSchedule !== 'object' || !Array.isArray(rawRules)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Format jadwal operasional dan daftar SOP tidak valid.',
        },
      });
      return;
    }

    const openTime = typeof rawSchedule.openTime === 'string' ? rawSchedule.openTime.trim() : '';
    const workStartTime =
      typeof rawSchedule.workStartTime === 'string' ? rawSchedule.workStartTime.trim() : '';
    const closeTime = typeof rawSchedule.closeTime === 'string' ? rawSchedule.closeTime.trim() : '';

    if (
      !TIME_HHMM_RE.test(openTime) ||
      !TIME_HHMM_RE.test(workStartTime) ||
      !TIME_HHMM_RE.test(closeTime)
    ) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Format jam operasional harus HH:MM (contoh 08:00).',
        },
      });
      return;
    }

    const tol = Number(rawSchedule.lateToleranceMinutes);
    if (!Number.isFinite(tol) || tol < 0 || tol > 240) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Toleransi keterlambatan harus antara 0 hingga 240 menit.',
        },
      });
      return;
    }

    const rawDays = (rawSchedule.activeDays || {}) as Record<string, unknown>;
    const activeDays: Record<string, boolean> = {};
    for (const dayKey of WEEKDAY_KEYS) {
      activeDays[dayKey] = Boolean(rawDays[dayKey]);
    }

    if (rawRules.length > 30) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Maksimal 30 aturan SOP diperbolehkan.',
        },
      });
      return;
    }

    const sanitizedRules: Array<{
      id: string;
      title: string;
      category: string;
      threshold: string;
      sanction: string;
      points: number;
      active: boolean;
    }> = [];
    for (const r of rawRules) {
      if (!r || typeof r !== 'object') continue;
      const item = r as Record<string, unknown>;
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 80) : '';
      const category =
        typeof item.category === 'string' && SOP_CATEGORIES.has(item.category)
          ? item.category
          : 'custom';
      const threshold =
        typeof item.threshold === 'string' ? item.threshold.trim().slice(0, 120) : '';
      const sanction =
        typeof item.sanction === 'string' ? item.sanction.trim().slice(0, 120) : '';
      const pointsRaw = Number(item.points ?? 0);
      const points = Number.isFinite(pointsRaw)
        ? Math.max(0, Math.min(1000, Math.round(pointsRaw)))
        : 0;
      const id =
        typeof item.id === 'string' && /^[a-zA-Z0-9_-]{2,48}$/.test(item.id)
          ? item.id
          : `sop-${sanitizedRules.length + 1}`;

      if (!title) continue;
      sanitizedRules.push({
        id,
        title,
        category,
        threshold,
        sanction,
        points,
        active: Boolean(item.active),
      });
    }

    const configToSave = {
      schedule: {
        activeDays,
        openTime,
        workStartTime,
        lateToleranceMinutes: Math.round(tol),
        closeTime,
        isHolidayOverride: Boolean(rawSchedule.isHolidayOverride),
        holidayNote:
          typeof rawSchedule.holidayNote === 'string'
            ? rawSchedule.holidayNote.trim().slice(0, 120)
            : 'Hari Libur Operasional',
        enforceClosedState: Boolean(rawSchedule.enforceClosedState),
      },
      sopRules: sanitizedRules,
    };

    await systemRepository.upsertSetting('schedule_sop_config', JSON.stringify(configToSave));
    await Promise.all([
      systemRepository.upsertSetting('work_start_time', configToSave.schedule.workStartTime),
      systemRepository.upsertSetting('work_end_time', configToSave.schedule.closeTime),
      systemRepository.upsertSetting(
        'late_tolerance_minutes',
        String(configToSave.schedule.lateToleranceMinutes)
      ),
    ]);
    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'SCHEDULE_SOP_UPDATED',
        `rules:${sanitizedRules.length};holiday:${configToSave.schedule.isHolidayOverride}`
      );
    }

    res.json({
      ok: true,
      data: { saved: true, config: configToSave },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================
// STAGE 3: KIOSK PIN 4-DIGIT & CORE ATTENDANCE ROUTES
// ============================================================

v1Router.post('/kiosk/attend', kioskLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { pin?: unknown } | undefined;
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';

    if (!/^\d{4}$/.test(pin)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'PIN harus berupa 4 digit angka.',
        },
      });
      return;
    }

    const result = await attendanceRepository.recordKioskPinAttendance(pin);
    res.json({
      ok: true,
      data: result,
      error: null,
    });
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'KIOSK_CLOSED') {
      res.status(403).json({
        ok: false,
        data: null,
        error: {
          code: 'KIOSK_CLOSED',
          message: (err as Error).message,
        },
      });
      return;
    }
    if (code === 'INVALID_PIN') {
      res.status(401).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_PIN',
          message: 'PIN tidak dikenali atau tidak aktif.',
        },
      });
      return;
    }
    if (code === 'ALREADY_COMPLETED') {
      res.status(409).json({
        ok: false,
        data: null,
        error: {
          code: 'ALREADY_COMPLETED',
          message: (err as Error).message,
        },
      });
      return;
    }
    next(err);
  }
});

v1Router.get('/kiosk/qr-token', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const qr = generateRotatingQrToken();
  res.json({
    ok: true,
    data: qr,
    error: null,
  });
});

v1Router.post('/kiosk/rfid', kioskLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { uid?: unknown } | undefined;
    const uid = typeof body?.uid === 'string' ? normalizeRfidUid(body.uid) : '';

    if (!isValidRfidUid(uid)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_RFID',
          message: 'Format kartu RFID tidak valid.',
        },
      });
      return;
    }

    const result = await attendanceRepository.recordKioskRfidAttendance(uid);
    res.json({
      ok: true,
      data: result,
      error: null,
    });
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'KIOSK_CLOSED') {
      res.status(403).json({
        ok: false,
        data: null,
        error: { code: 'KIOSK_CLOSED', message: (err as Error).message },
      });
      return;
    }
    if (code === 'INVALID_RFID') {
      res.status(401).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_RFID',
          message: 'Kartu RFID tidak dikenali atau belum terdaftar.',
        },
      });
      return;
    }
    if (code === 'ALREADY_COMPLETED') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'ALREADY_COMPLETED', message: (err as Error).message },
      });
      return;
    }
    next(err);
  }
});

v1Router.post('/kiosk/rfid-report', kioskLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | { memberCode?: unknown; lastUid?: unknown; note?: unknown }
      | undefined;
    const memberCode =
      typeof body?.memberCode === 'string' ? body.memberCode.trim().slice(0, 40) : '';
    const lastUid = typeof body?.lastUid === 'string' ? body.lastUid.trim().slice(0, 60) : '';
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 350) : '';

    if (memberCode.length < 1) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nomor Induk / Kode Anggota wajib diisi untuk melaporkan kartu bermasalah.',
        },
      });
      return;
    }

    const report = await userPortalRepository.createRfidIssueReport({
      memberCode,
      lastUid,
      note,
    });
    res.status(201).json({ ok: true, data: { request: report }, error: null });
  } catch (err) {
    if ((err as Error).message === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: {
          code: 'NOT_FOUND',
          message: 'Nomor Induk / Kode Anggota tidak ditemukan.',
        },
      });
      return;
    }
    next(err);
  }
});

v1Router.get('/dashboard', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const snapshot = await attendanceRepository.getDashboardSnapshot();
    res.json({
      ok: true,
      data: snapshot,
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/attendances', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';
    const status =
      statusParam === 'on_time' || statusParam === 'late' ? statusParam : 'all';
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 10);

    const data = await attendanceRepository.getAttendancesPaginated({
      search,
      status,
      date,
      page,
      pageSize,
    });
    res.json({ ok: true, data, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/members', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 10);

    const data = await attendanceRepository.getMembersPaginated({
      search,
      page,
      pageSize,
    });
    res.json({ ok: true, data, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/members', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | { name?: unknown; code?: unknown; pin?: unknown; rfidUid?: unknown }
      | undefined;
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const code = typeof body?.code === 'string' ? body.code.trim().slice(0, 40) : '';
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
    const rfidUid = typeof body?.rfidUid === 'string' ? normalizeRfidUid(body.rfidUid) : '';

    if (name.length < 2 || !/^\d{4}$/.test(pin)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama (min. 2 huruf) dan PIN 4 digit angka wajib diisi.',
        },
      });
      return;
    }

    if (rfidUid && !isValidRfidUid(rfidUid)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Format UID RFID tidak valid (min. 3 karakter huruf/angka).',
        },
      });
      return;
    }

    const member = await attendanceRepository.createMember({
      name,
      code: code || undefined,
      pin,
      rfidUid: rfidUid || undefined,
    });
    if (req.admin) {
      await systemRepository.logAudit(req.admin.sub, 'MEMBER_CREATED', `${member.code}:${member.name}`);
    }
    res.status(201).json({ ok: true, data: { member }, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'DUPLICATE_MEMBER_CODE') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_MEMBER_CODE', message: 'Kode / nomor induk sudah terdaftar.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_PIN') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_PIN', message: 'PIN 4 digit sudah dipakai anggota lain.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_RFID') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_RFID', message: 'Kartu RFID sudah terdaftar pada anggota lain.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.patch('/members/:id/pin', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const memberId = Number(req.params.id);
    const body = req.body as { pin?: unknown } | undefined;
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';

    if (!Number.isInteger(memberId) || memberId <= 0 || !/^\d{4}$/.test(pin)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'PIN baru harus 4 digit angka.' },
      });
      return;
    }

    await attendanceRepository.resetMemberPin(memberId, pin);
    if (req.admin) {
      await systemRepository.logAudit(req.admin.sub, 'MEMBER_PIN_RESET', `member:${memberId}`);
    }
    res.json({ ok: true, data: { updated: true }, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Anggota tidak ditemukan.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_PIN') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_PIN', message: 'PIN 4 digit sudah dipakai anggota lain.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.patch('/members/:id/status', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const memberId = Number(req.params.id);
    const body = req.body as { isActive?: unknown } | undefined;

    if (!Number.isInteger(memberId) || memberId <= 0 || typeof body?.isActive !== 'boolean') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Status anggota tidak valid.' },
      });
      return;
    }

    await attendanceRepository.setMemberActive(memberId, body.isActive);
    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'MEMBER_STATUS_UPDATED',
        `member:${memberId}:${body.isActive ? 'active' : 'inactive'}`
      );
    }
    res.json({ ok: true, data: { updated: true }, error: null });
  } catch (err) {
    if ((err as Error).message === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Anggota tidak ditemukan.' },
      });
      return;
    }
    next(err);
  }
});

// ============================================================
// STAGE 4: MEMBER EDIT/DELETE, MANUAL CORRECTIONS, SETTINGS & REPORTS
// ============================================================

v1Router.get('/members/options', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const items = await attendanceRepository.listMemberOptions();
    res.json({ ok: true, data: { items }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.patch('/members/:id', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const memberId = Number(req.params.id);
    const body = req.body as
      | { name?: unknown; code?: unknown; pin?: unknown; rfidUid?: unknown }
      | undefined;
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const code = typeof body?.code === 'string' ? body.code.trim().slice(0, 40) : '';
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
    const hasRfidField = body !== undefined && 'rfidUid' in body;
    const rfidUid = typeof body?.rfidUid === 'string' ? normalizeRfidUid(body.rfidUid) : '';

    if (!Number.isInteger(memberId) || memberId <= 0 || name.length < 2 || code.length < 1) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama (min. 2 huruf) dan kode/nomor induk wajib diisi.',
        },
      });
      return;
    }

    if (pin && !/^\d{4}$/.test(pin)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'PIN baru harus 4 digit angka.',
        },
      });
      return;
    }

    if (hasRfidField && rfidUid && !isValidRfidUid(rfidUid)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Format UID RFID tidak valid.',
        },
      });
      return;
    }

    const member = await attendanceRepository.updateMember(memberId, {
      name,
      code,
      pin: pin || undefined,
      rfidUid: hasRfidField ? rfidUid : undefined,
    });
    if (req.admin) {
      await systemRepository.logAudit(req.admin.sub, 'MEMBER_UPDATED', `${member.code}:${member.name}`);
    }
    res.json({ ok: true, data: { member }, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Anggota tidak ditemukan.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_MEMBER_CODE') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_MEMBER_CODE', message: 'Kode / nomor induk sudah dipakai anggota lain.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_PIN') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_PIN', message: 'PIN 4 digit sudah dipakai anggota lain.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_RFID') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_RFID', message: 'Kartu RFID sudah dipakai anggota lain.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.post(
  '/members/:id/reset-device',
  requireAdminAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const memberId = Number(req.params.id);
      if (!Number.isInteger(memberId) || memberId <= 0) {
        res.status(400).json({
          ok: false,
          data: null,
          error: { code: 'VALIDATION_ERROR', message: 'ID anggota tidak valid.' },
        });
        return;
      }

      await userPortalRepository.resetMemberDeviceLock(memberId);
      if (req.admin) {
        await systemRepository.logAudit(
          req.admin.sub,
          'MEMBER_DEVICE_RESET',
          `member:${memberId}`
        );
      }
      res.json({ ok: true, data: { reset: true }, error: null });
    } catch (err) {
      if ((err as Error).message === 'MEMBER_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Anggota tidak ditemukan.' },
        });
        return;
      }
      next(err);
    }
  }
);

v1Router.delete('/members/:id', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'ID anggota tidak valid.' },
      });
      return;
    }

    let undoToken: string | null = null;
    if (req.admin) {
      const db = getDb();
      try {
        const mRows = await db.query<MemberSnapshot['member']>(
          'SELECT id, name, code, is_active, created_at FROM members WHERE id = ? LIMIT 1',
          [memberId]
        );
        if (mRows[0]) {
          const safeQuery = async <T>(sql: string) => {
            try {
              return await db.query<T>(sql, [memberId]);
            } catch {
              return [] as T[];
            }
          };
          const [accounts, credentials, schedules, attendances, requests, notifications] =
            await Promise.all([
              safeQuery<Record<string, unknown>>('SELECT * FROM member_accounts WHERE member_id = ?'),
              safeQuery<Record<string, unknown>>('SELECT * FROM credentials WHERE member_id = ?'),
              safeQuery<ScheduleSlotSnapshot>('SELECT * FROM aslab_schedules WHERE member_id = ?'),
              safeQuery<AttendanceSnapshot>('SELECT * FROM attendances WHERE member_id = ?'),
              safeQuery<Record<string, unknown>>('SELECT * FROM member_requests WHERE member_id = ?'),
              safeQuery<Record<string, unknown>>('SELECT * FROM member_notifications WHERE member_id = ?'),
            ]);
          undoToken = await saveUndoSnapshot(req.admin.sub, {
            kind: 'member',
            data: {
              member: mRows[0],
              accounts,
              credentials,
              schedules,
              attendances,
              requests,
              notifications,
            },
          });
        }
      } catch {
        // non-blocking snapshot
      }
    }

    const deleted = await attendanceRepository.deleteMember(memberId);
    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'MEMBER_DELETED',
        `${deleted.code}:${deleted.name}`
      );
    }
    res.json({ ok: true, data: { deleted: true, undoToken }, error: null });
  } catch (err) {
    if ((err as Error).message === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Anggota tidak ditemukan.' },
      });
      return;
    }
    next(err);
  }
});

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

v1Router.post('/attendances/manual', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | {
          memberId?: unknown;
          date?: unknown;
          checkInTime?: unknown;
          checkOutTime?: unknown;
          status?: unknown;
          note?: unknown;
        }
      | undefined;

    const memberId = Number(body?.memberId);
    const date = typeof body?.date === 'string' ? body.date.trim() : '';
    const checkInTime = typeof body?.checkInTime === 'string' ? body.checkInTime.trim() : '';
    const rawCheckOut =
      typeof body?.checkOutTime === 'string' ? body.checkOutTime.trim() : '';
    const checkOutTime = rawCheckOut ? rawCheckOut : null;
    const status = body?.status === 'late' ? 'late' : body?.status === 'on_time' ? 'on_time' : null;
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 200) : '';

    if (
      !Number.isInteger(memberId) ||
      memberId <= 0 ||
      !ISO_DATE_RE.test(date) ||
      !TIME_HHMM_RE.test(checkInTime) ||
      (checkOutTime !== null && !TIME_HHMM_RE.test(checkOutTime)) ||
      !status ||
      note.length < 3
    ) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message:
            'Anggota, tanggal (YYYY-MM-DD), jam masuk (HH:MM), status, dan catatan koreksi (min. 3 karakter) wajib diisi.',
        },
      });
      return;
    }

    const row = await attendanceRepository.createManualAttendance({
      memberId,
      date,
      checkInTime,
      checkOutTime,
      status,
      note,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'ATTENDANCE_MANUAL_CREATED',
        `${row.memberCode}:${row.date}`
      );
    }
    res.status(201).json({ ok: true, data: { attendance: row }, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Anggota tidak ditemukan.' },
      });
      return;
    }
    if (msg === 'INVALID_TIME_RANGE') {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_TIME_RANGE',
          message: 'Jam pulang tidak boleh lebih awal dari jam masuk.',
        },
      });
      return;
    }
    if (msg === 'ATTENDANCE_ALREADY_EXISTS') {
      res.status(409).json({
        ok: false,
        data: null,
        error: {
          code: 'ATTENDANCE_ALREADY_EXISTS',
          message: 'Anggota sudah memiliki catatan absensi pada tanggal tersebut. Gunakan Koreksi pada baris terkait.',
        },
      });
      return;
    }
    next(err);
  }
});

v1Router.patch('/attendances/:id', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const attendanceId = Number(req.params.id);
    const body = req.body as
      | {
          checkInTime?: unknown;
          checkOutTime?: unknown;
          status?: unknown;
          note?: unknown;
        }
      | undefined;

    const checkInTime = typeof body?.checkInTime === 'string' ? body.checkInTime.trim() : '';
    const rawCheckOut =
      typeof body?.checkOutTime === 'string' ? body.checkOutTime.trim() : '';
    const checkOutTime = rawCheckOut ? rawCheckOut : null;
    const status = body?.status === 'late' ? 'late' : body?.status === 'on_time' ? 'on_time' : null;
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 200) : '';

    if (
      !Number.isInteger(attendanceId) ||
      attendanceId <= 0 ||
      !TIME_HHMM_RE.test(checkInTime) ||
      (checkOutTime !== null && !TIME_HHMM_RE.test(checkOutTime)) ||
      !status ||
      note.length < 3
    ) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message:
            'Jam masuk (HH:MM), status, dan alasan koreksi (min. 3 karakter) wajib diisi.',
        },
      });
      return;
    }

    const row = await attendanceRepository.updateAttendanceCorrection(attendanceId, {
      checkInTime,
      checkOutTime,
      status,
      note,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'ATTENDANCE_MANUAL_UPDATED',
        `att:${attendanceId}:${row.memberCode}:${row.date}`
      );
    }
    res.json({ ok: true, data: { attendance: row }, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'ATTENDANCE_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Catatan absensi tidak ditemukan.' },
      });
      return;
    }
    if (msg === 'INVALID_TIME_RANGE') {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_TIME_RANGE',
          message: 'Jam pulang tidak boleh lebih awal dari jam masuk.',
        },
      });
      return;
    }
    next(err);
  }
});

v1Router.delete('/attendances/:id', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const attendanceId = Number(req.params.id);
    if (!Number.isInteger(attendanceId) || attendanceId <= 0) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'ID absensi tidak valid.' },
      });
      return;
    }

    let undoToken: string | null = null;
    if (req.admin) {
      try {
        const db = getDb();
        const rows = await db.query<AttendanceSnapshot>(
          'SELECT * FROM attendances WHERE id = ? LIMIT 1',
          [attendanceId]
        );
        if (rows[0]) {
          undoToken = await saveUndoSnapshot(req.admin.sub, { kind: 'attendance', row: rows[0] });
        }
      } catch {
        // non-blocking snapshot
      }
    }

    await attendanceRepository.deleteAttendance(attendanceId);
    if (req.admin) {
      await systemRepository.logAudit(req.admin.sub, 'ATTENDANCE_DELETED', `att:${attendanceId}`);
    }
    res.json({ ok: true, data: { deleted: true, undoToken }, error: null });
  } catch (err) {
    if ((err as Error).message === 'ATTENDANCE_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Catatan absensi tidak ditemukan.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.get('/settings', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const settings = await attendanceRepository.getOperationalSettings();
    res.json({ ok: true, data: { settings }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/settings', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const existing = await attendanceRepository.getOperationalSettings();
    const body = req.body as
      | {
          organizationName?: unknown;
          organizationLogo?: unknown;
          workStartTime?: unknown;
          workEndTime?: unknown;
          lateToleranceMinutes?: unknown;
          allowMultipleShifts?: unknown;
          enforceTimeWindow?: unknown;
          checkInCutoffTime?: unknown;
        }
      | undefined;

    const organizationName =
      typeof body?.organizationName === 'string'
        ? body.organizationName.trim().slice(0, 60)
        : existing.organizationName;

    const hasLogoField = body !== undefined && 'organizationLogo' in body;
    const rawLogo = hasLogoField ? body.organizationLogo : existing.organizationLogo;
    if (!isValidLogoDataUrl(rawLogo)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Format gambar icon tidak valid (gunakan PNG/JPG/WebP/GIF maks. 250KB).',
        },
      });
      return;
    }

    const workStartTime =
      typeof body?.workStartTime === 'string' && body.workStartTime.trim()
        ? body.workStartTime.trim()
        : existing.workStartTime;
    const workEndTime =
      typeof body?.workEndTime === 'string' && body.workEndTime.trim()
        ? body.workEndTime.trim()
        : existing.workEndTime;
    const checkInCutoffTime =
      typeof body?.checkInCutoffTime === 'string' && body.checkInCutoffTime.trim()
        ? body.checkInCutoffTime.trim()
        : existing.checkInCutoffTime;
    const lateToleranceMinutes =
      body?.lateToleranceMinutes !== undefined
        ? Number(body.lateToleranceMinutes)
        : existing.lateToleranceMinutes;

    if (
      organizationName.length < 2 ||
      !TIME_HHMM_RE.test(workStartTime) ||
      !TIME_HHMM_RE.test(workEndTime) ||
      !TIME_HHMM_RE.test(checkInCutoffTime) ||
      !Number.isFinite(lateToleranceMinutes) ||
      lateToleranceMinutes < 0 ||
      lateToleranceMinutes > 240
    ) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Format nama organisasi (min. 2 karakter) atau jam kerja tidak valid.',
        },
      });
      return;
    }

    const updated = await attendanceRepository.updateOperationalSettings({
      organizationName,
      organizationLogo: rawLogo,
      workStartTime,
      workEndTime,
      lateToleranceMinutes: Math.round(lateToleranceMinutes),
      allowMultipleShifts:
        body?.allowMultipleShifts !== undefined
          ? Boolean(body.allowMultipleShifts)
          : existing.allowMultipleShifts,
      enforceTimeWindow:
        body?.enforceTimeWindow !== undefined
          ? Boolean(body.enforceTimeWindow)
          : existing.enforceTimeWindow,
      checkInCutoffTime,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'SETTINGS_UPDATED',
        `org:${updated.organizationName};logo:${updated.organizationLogo ? 'custom' : 'default'}`
      );
    }

    res.json({ ok: true, data: { settings: updated }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/reports', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const period = req.query.period === 'monthly' ? 'monthly' : 'daily';
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;

    const summary = await attendanceRepository.getReportSummary({ period, date, month });
    res.json({ ok: true, data: summary, error: null });
  } catch (err) {
    next(err);
  }
});

// ============================================================
// STAGE 5: EXPORTS (CSV/XLSX), USER PORTAL AUTH, REQUESTS & ANNOUNCEMENTS
// ============================================================

v1Router.get('/reports/export', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const period = req.query.period === 'monthly' ? 'monthly' : 'daily';
    const date = typeof req.query.date === 'string' ? req.query.date : undefined;
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;

    const file = await userPortalRepository.buildReportExport({ format, period, date, month });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.body);
  } catch (err) {
    next(err);
  }
});

v1Router.get('/members/accounts', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const accounts = await userPortalRepository.getMemberAccountMap();
    res.json({ ok: true, data: { accounts }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/members/:id/account', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const memberId = Number(req.params.id);
    const body = req.body as
      | {
          username?: unknown;
          password?: unknown;
          leaveQuota?: unknown;
          classOrDept?: unknown;
          advisorOrSupervisor?: unknown;
        }
      | undefined;

    const username = typeof body?.username === 'string' ? body.username.trim().slice(0, 48) : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const leaveQuota = body?.leaveQuota !== undefined ? Number(body.leaveQuota) : 12;
    const classOrDept = typeof body?.classOrDept === 'string' ? body.classOrDept : '';
    const advisorOrSupervisor =
      typeof body?.advisorOrSupervisor === 'string' ? body.advisorOrSupervisor : '';

    if (!Number.isInteger(memberId) || memberId <= 0 || !/^[a-zA-Z0-9._-]{3,48}$/.test(username)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Username portal harus 3–48 karakter (huruf, angka, titik, garis bawah/strip).',
        },
      });
      return;
    }

    if (password && password.length < 6) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Password baru minimal 6 karakter.',
        },
      });
      return;
    }

    const account = await userPortalRepository.provisionMemberPortalAccount(memberId, {
      username,
      password: password || undefined,
      leaveQuota: Number.isFinite(leaveQuota) ? leaveQuota : 12,
      classOrDept,
      advisorOrSupervisor,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'MEMBER_PORTAL_ACCOUNT_SAVED',
        `member:${memberId}:${account.username}`
      );
    }

    res.json({ ok: true, data: { account }, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Anggota tidak ditemukan.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_USERNAME') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_USERNAME', message: 'Username portal sudah dipakai anggota lain.' },
      });
      return;
    }
    if (msg === 'PASSWORD_REQUIRED') {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Password awal (min. 6 karakter) wajib diisi saat membuat akun baru.',
        },
      });
      return;
    }
    next(err);
  }
});

v1Router.post('/user/login', authLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | {
          identifier?: unknown;
          secret?: unknown;
          username?: unknown;
          password?: unknown;
          deviceId?: unknown;
          deviceLabel?: unknown;
        }
      | undefined;

    const identifier =
      typeof body?.identifier === 'string'
        ? body.identifier.trim()
        : typeof body?.username === 'string'
          ? body.username.trim()
          : '';
    const secret =
      typeof body?.secret === 'string'
        ? body.secret
        : typeof body?.password === 'string'
          ? body.password
          : '';
    const deviceId = typeof body?.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : '';
    const deviceLabel =
      typeof body?.deviceLabel === 'string' ? body.deviceLabel.trim().slice(0, 120) : '';

    if (!identifier || !secret) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'ID Anggota / Username dan PIN / Password wajib diisi.',
        },
      });
      return;
    }

    const user = await userPortalRepository.authenticatePortalUser(
      identifier,
      secret,
      deviceId,
      deviceLabel
    );
    if (!user) {
      res.status(401).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'ID Anggota / Username atau PIN / Password salah.',
        },
      });
      return;
    }

    const loginAtMs = Date.now();
    const token = signSessionToken(
      { id: user.memberId, username: user.username },
      'member',
      deviceId || undefined,
      undefined,
      loginAtMs
    );

    let biometricToken: string | null = null;
    if (deviceId) {
      const persistentCookieToken = signSessionToken(
        { id: user.memberId, username: user.username },
        'member',
        deviceId,
        MEMBER_COOKIE_TTL_SECONDS,
        loginAtMs
      );
      setMemberSessionCookie(req, res, persistentCookieToken);
      biometricToken = signBiometricToken(
        { id: user.memberId, username: user.username },
        deviceId,
        MEMBER_COOKIE_TTL_SECONDS
      );
    }

    res.json({
      ok: true,
      data: {
        token,
        ...(biometricToken ? { biometricToken } : {}),
        user,
      },
      error: null,
    });
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'DEVICE_LOCKED_TO_OTHER' || code === 'ACCOUNT_LOCKED_TO_OTHER_DEVICE') {
      res.status(403).json({
        ok: false,
        data: null,
        error: {
          code,
          message: (err as Error).message,
        },
      });
      return;
    }
    next(err);
  }
});

// Mobile native (Android) biometric session renewal using device-bound token stored in SecureStore
v1Router.post('/user/biometric/refresh', authLimiter, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { biometricToken?: unknown; deviceId?: unknown } | undefined;
    const biometricToken =
      typeof body?.biometricToken === 'string' ? body.biometricToken.trim() : '';
    const deviceId =
      typeof body?.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : '';

    if (!biometricToken || !deviceId) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Token biometrik dan ID perangkat wajib dikirim.',
        },
      });
      return;
    }

    const payload = verifyBiometricToken(biometricToken);
    if (!payload || payload.deviceId !== deviceId) {
      res.status(401).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_BIOMETRIC_TOKEN',
          message: 'Sesi biometrik kedaluwarsa atau tidak cocok dengan perangkat ini. Silakan login manual.',
        },
      });
      return;
    }

    const user = await userPortalRepository.restorePortalUserSession(payload.sub, deviceId);
    if (!user) {
      res.status(401).json({
        ok: false,
        data: null,
        error: {
          code: 'DEVICE_UNBOUND',
          message: 'Perangkat ini tidak lagi terhubung dengan akun. Silakan login manual kembali.',
        },
      });
      return;
    }

    const freshToken = signSessionToken(
      { id: user.memberId, username: user.username },
      'member',
      deviceId
    );
    const rotatedBiometricToken = signBiometricToken(
      { id: user.memberId, username: user.username },
      deviceId,
      MEMBER_COOKIE_TTL_SECONDS
    );

    res.json({
      ok: true,
      data: {
        token: freshToken,
        biometricToken: rotatedBiometricToken,
        user,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/user/session', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const cookieToken = parseCookieValue(req.headers.cookie, MEMBER_COOKIE_NAME);
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim().slice(0, 128) : '';

    if (!cookieToken || !deviceId) {
      res.json({
        ok: true,
        data: { authenticated: false, token: null, user: null },
        error: null,
      });
      return;
    }

    const payload = verifySessionToken(cookieToken);
    if (!payload || payload.role !== 'member' || payload.deviceId !== deviceId) {
      clearMemberSessionCookie(req, res);
      res.json({
        ok: true,
        data: { authenticated: false, token: null, user: null },
        error: null,
      });
      return;
    }

    const user = await userPortalRepository.restorePortalUserSession(payload.sub, deviceId);
    if (!user) {
      clearMemberSessionCookie(req, res);
      res.json({
        ok: true,
        data: { authenticated: false, token: null, user: null },
        error: null,
      });
      return;
    }

    const freshToken = signSessionToken(
      { id: user.memberId, username: user.username },
      'member',
      deviceId
    );
    const refreshedCookie = signSessionToken(
      { id: user.memberId, username: user.username },
      'member',
      deviceId,
      MEMBER_COOKIE_TTL_SECONDS
    );
    setMemberSessionCookie(req, res, refreshedCookie);

    res.json({
      ok: true,
      data: {
        authenticated: true,
        token: freshToken,
        user,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/user/logout', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasValidSameOriginCheck(req)) {
    res.status(403).json({
      ok: false,
      data: null,
      error: { code: 'FORBIDDEN_ORIGIN', message: 'Permintaan logout ditolak.' },
    });
    return;
  }
  clearMemberSessionCookie(req, res);
  res.json({ ok: true, data: { loggedOut: true }, error: null });
});

v1Router.get('/user/portal', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const snapshot = await userPortalRepository.getUserPortalSnapshot(req.memberUser!.sub, month);
    res.json({ ok: true, data: snapshot, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/user/preview', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const demoMemberId = await userPortalRepository.getFirstDemoMemberId();
    if (!demoMemberId) {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Belum ada data anggota untuk pratinjau.' },
      });
      return;
    }
    const snapshot = await userPortalRepository.getUserPortalSnapshot(demoMemberId, month);
    res.json({ ok: true, data: snapshot, error: null });
  } catch (err) {
    next(err);
  }
});

const ALLOWED_REQ_CATEGORIES = new Set<RequestCategory>([
  'leave',
  'sick',
  'annual_leave',
  'correction',
  'overtime',
  'session_leave',
]);

v1Router.post('/user/requests', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | {
          category?: unknown;
          title?: unknown;
          targetDate?: unknown;
          requestedTime?: unknown;
          courseName?: unknown;
          reason?: unknown;
          attachmentName?: unknown;
        }
      | undefined;

    const category =
      typeof body?.category === 'string' && ALLOWED_REQ_CATEGORIES.has(body.category as RequestCategory)
        ? (body.category as RequestCategory)
        : 'leave';
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 100) : '';
    const targetDate = typeof body?.targetDate === 'string' ? body.targetDate.trim() : '';
    const requestedTime =
      typeof body?.requestedTime === 'string' ? body.requestedTime.trim().slice(0, 24) : '';
    const courseName =
      typeof body?.courseName === 'string' ? body.courseName.trim().slice(0, 100) : '';
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 400) : '';
    const attachmentName =
      typeof body?.attachmentName === 'string'
        ? body.attachmentName.replace(/[\\/]/g, '').trim().slice(0, 120)
        : '';

    if (!title || !ISO_DATE_RE.test(targetDate) || reason.length < 3) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Jenis pengajuan, tanggal (YYYY-MM-DD), dan alasan (min. 3 karakter) wajib diisi.',
        },
      });
      return;
    }

    const created = await userPortalRepository.createUserRequest(req.memberUser!.sub, {
      category,
      title,
      targetDate,
      requestedTime,
      courseName,
      reason,
      attachmentName,
    });

    res.status(201).json({ ok: true, data: { request: created }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/user/qr-attend', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | {
          token?: unknown;
          deviceId?: unknown;
          scanStartedAt?: unknown;
          location?: {
            lat?: unknown;
            lng?: unknown;
            accuracy?: unknown;
            capturedAt?: unknown;
          } | null;
        }
      | undefined;
    const qrToken = typeof body?.token === 'string' ? body.token.trim() : '';
    const deviceId =
      typeof body?.deviceId === 'string' && body.deviceId.trim()
        ? body.deviceId.trim()
        : req.memberUser?.deviceId;
    const rawScanStartedAt = Number(body?.scanStartedAt);

    let validatedLocation: AttendanceLocation | null = null;
    const rawLoc = body?.location;
    if (rawLoc && typeof rawLoc === 'object') {
      const lat = Number(rawLoc.lat);
      const lng = Number(rawLoc.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        const rawAcc = Number(rawLoc.accuracy);
        const accuracy = Number.isFinite(rawAcc) && rawAcc >= 0 && rawAcc <= 50000 ? rawAcc : null;
        const capturedAt =
          typeof rawLoc.capturedAt === 'string' && !Number.isNaN(Date.parse(rawLoc.capturedAt))
            ? new Date(rawLoc.capturedAt).toISOString()
            : new Date().toISOString();
        validatedLocation = { lat, lng, accuracy, capturedAt };
      }
    }

    await userPortalRepository.verifyMemberDeviceBinding(req.memberUser!.sub, deviceId);

    const check = verifyRotatingQrToken(qrToken);
    if (!check.valid) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'INVALID_QR_TOKEN',
          message: 'Barcode / QR Code sudah kedaluwarsa atau tidak valid. Scan ulang QR terbaru di Kiosk.',
        },
      });
      return;
    }

    const serverNowMs = Date.now();
    const result = await attendanceRepository.recordMemberQrAttendance(
      req.memberUser!.sub,
      validatedLocation
    );

    // Slow-network backup condition:
    // If attendance arrived past the late threshold (status === 'late'),
    // check whether the user's server-signed loginAtMs (or validated scanStartedAt
    // bounded by loginAtMs..serverNowMs) occurred on the same day BEFORE/AT the late deadline.
    let lateAppealCreated = false;
    if (result.action === 'check_in' && result.status === 'late') {
      try {
        const formatTzDateAndMin = (ms: number) => {
          const d = new Date(ms);
          const isoDate = new Intl.DateTimeFormat('en-CA', {
            timeZone: env.tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(d);
          const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: env.tz,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).formatToParts(d);
          const h = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN) % 24;
          const m = Number(parts.find((p) => p.type === 'minute')?.value ?? NaN);
          return {
            isoDate,
            minutes: h * 60 + m,
            hhmm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
          };
        };

        const submitInfo = formatTzDateAndMin(serverNowMs);
        const deadlineInfo = await attendanceRepository.getMemberShiftDeadlineInfo(
          req.memberUser!.sub,
          submitInfo.isoDate
        );

        if (deadlineInfo) {
          const tokenLoginMs =
            typeof req.memberUser?.loginAtMs === 'number' && Number.isFinite(req.memberUser.loginAtMs)
              ? req.memberUser.loginAtMs
              : req.memberUser!.iat * 1000;

          // Validate client scanStartedAt strictly within [tokenLoginMs, serverNowMs] and max 15m lag
          const hasValidScanStart =
            Number.isFinite(rawScanStartedAt) &&
            rawScanStartedAt >= tokenLoginMs &&
            rawScanStartedAt <= serverNowMs &&
            serverNowMs - rawScanStartedAt <= 15 * 60 * 1000;

          const loginInfo = formatTzDateAndMin(tokenLoginMs);
          const candidateScanInfo = hasValidScanStart ? formatTzDateAndMin(rawScanStartedAt) : null;

          // Prefer scanStartedAt if valid & same-day & before deadline; otherwise check server-signed loginAtMs (same-day, <= deadline, and within 30 min of deadline)
          const loginEligible =
            loginInfo.isoDate === submitInfo.isoDate &&
            loginInfo.minutes <= deadlineInfo.deadlineMin &&
            submitInfo.minutes - deadlineInfo.deadlineMin <= 30;
          const scanEligible = Boolean(
            candidateScanInfo &&
              candidateScanInfo.isoDate === submitInfo.isoDate &&
              candidateScanInfo.minutes <= deadlineInfo.deadlineMin
          );

          if (scanEligible || loginEligible) {
            const refInfo = scanEligible && candidateScanInfo ? candidateScanInfo : loginInfo;
            const delayMinutes = Math.max(1, submitInfo.minutes - deadlineInfo.deadlineMin);
            const reasonPrefix = scanEligible ? 'Mulai scan' : 'Login';
            await aslabRepository.createLateConfirmationRequest({
              attendanceId: result.attendanceId,
              memberId: result.member.id,
              memberName: result.member.name,
              memberCode: result.member.code,
              username: req.memberUser!.username,
              date: submitInfo.isoDate,
              shiftNumber: deadlineInfo.shiftNumber,
              shiftLabel: deadlineInfo.shiftLabel,
              deadlineLabel: deadlineInfo.deadlineLabel,
              loginTimeLabel: refInfo.hhmm,
              submitTimeLabel: submitInfo.hhmm,
              delayMinutes,
              reason: `${reasonPrefix} pukul ${refInfo.hhmm} (sebelum batas ${deadlineInfo.deadlineLabel}), namun submit tercatat pukul ${submitInfo.hhmm} (${delayMinutes} menit lewat batas, indikasi jaringan lambat).`,
            });
            lateAppealCreated = true;

            void pushService
              .sendPushToAdmins({
                title: 'Konfirmasi Keterlambatan (Jaringan Lambat)',
                body: `${result.member.name}: ${reasonPrefix} ${refInfo.hhmm} · Submit ${submitInfo.hhmm} (Batas ${deadlineInfo.deadlineLabel})`,
                tag: `late-appeal-${result.attendanceId}`,
                url: '/login-admin',
              })
              .catch(() => {});
          }
        }
      } catch {
        // Non-blocking fallback so attendance recording never fails
      }
    }

    // If the scanning member is an AT while compensation mode is active (or late & not yet self-scanned),
    // record their real presence and let them reclaim admin control.
    let reclaimedAtControl = false;
    if (result.action === 'check_in') {
      try {
        reclaimedAtControl = await attendanceRepository.reclaimAtControlOnQrScan(result.member);
        if (reclaimedAtControl) {
          void systemRepository
            .logAudit(
              null,
              'ADMIN_AT_RECLAIMED_CONTROL',
              `${result.member.name} (scan QR via app asisten · ambil alih kendali)`
            )
            .catch(() => {});
        }
      } catch {
        reclaimedAtControl = false;
      }
    }

    res.json({ ok: true, data: { ...result, lateAppealCreated, reclaimedAtControl }, error: null });
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'DEVICE_MISMATCH' || code === 'KIOSK_CLOSED' || code === 'MEMBER_INACTIVE') {
      res.status(403).json({
        ok: false,
        data: null,
        error: { code, message: (err as Error).message },
      });
      return;
    }
    if (code === 'ALREADY_COMPLETED') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code, message: (err as Error).message },
      });
      return;
    }
    next(err);
  }
});

v1Router.patch('/user/security', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | { newUsername?: unknown; newPassword?: unknown; newPin?: unknown }
      | undefined;
    const newUsername = typeof body?.newUsername === 'string' ? body.newUsername.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const newPin = typeof body?.newPin === 'string' ? body.newPin.trim() : '';

    if (!newUsername && !newPassword && !newPin) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Isi username, password baru, atau PIN 4 digit baru untuk diperbarui.',
        },
      });
      return;
    }

    if (newUsername && !/^[a-zA-Z0-9._-]{3,48}$/.test(newUsername)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Username harus 3–48 karakter (huruf, angka, titik, atau strip).',
        },
      });
      return;
    }

    if (newPassword && newPassword.length < 6) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Password baru minimal 6 karakter.',
        },
      });
      return;
    }

    if (newPin && !/^\d{4}$/.test(newPin)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'PIN baru harus 4 digit angka.',
        },
      });
      return;
    }

    const result = await userPortalRepository.updateUserSecurity(req.memberUser!.sub, {
      newUsername: newUsername || undefined,
      newPassword: newPassword || undefined,
      newPin: newPin || undefined,
    });

    res.json({ ok: true, data: result, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'DUPLICATE_PIN') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_PIN', message: 'PIN 4 digit sudah dipakai anggota lain.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_USERNAME') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code: 'DUPLICATE_USERNAME', message: 'Username sudah digunakan anggota lain.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.patch(
  '/user/notifications/read',
  requireMemberAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      await userPortalRepository.markUserNotificationsRead(req.memberUser!.sub);
      res.json({ ok: true, data: { updated: true }, error: null });
    } catch (err) {
      next(err);
    }
  }
);

v1Router.get('/user/export', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const month = typeof req.query.month === 'string' ? req.query.month : undefined;
    const file = await userPortalRepository.exportPersonalCsv(req.memberUser!.sub, month);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.csv);
  } catch (err) {
    next(err);
  }
});

v1Router.get('/requests/pending-count', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const pendingCount = await userPortalRepository.getPendingAlertsCount();
    res.json({ ok: true, data: { pendingCount }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/requests', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';
    const status =
      statusParam === 'pending' || statusParam === 'approved' || statusParam === 'rejected'
        ? statusParam
        : 'all';
    const page = Number(req.query.page || 1);
    const pageSize = Number(req.query.pageSize || 10);

    const data = await userPortalRepository.listAdminRequests({ status, page, pageSize });
    res.json({ ok: true, data, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.patch('/requests/:id/review', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const requestId = Number(req.params.id);
    const body = req.body as
      | { status?: unknown; adminNote?: unknown; applyToAttendance?: unknown }
      | undefined;
    const status =
      body?.status === 'approved' ? 'approved' : body?.status === 'rejected' ? 'rejected' : null;
    const adminNote = typeof body?.adminNote === 'string' ? body.adminNote.trim().slice(0, 200) : '';
    const applyToAttendance = body?.applyToAttendance !== false;

    if (!Number.isInteger(requestId) || requestId <= 0 || !status) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'ID pengajuan dan status persetujuan (approved / rejected) wajib valid.',
        },
      });
      return;
    }

    const updated = await userPortalRepository.reviewAdminRequest(requestId, req.admin!.sub, {
      status,
      adminNote,
      applyToAttendance,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        status === 'approved' ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED',
        `req:${requestId}:${updated.memberCode || updated.memberId}`
      );
    }

    res.json({ ok: true, data: { request: updated }, error: null });
  } catch (err) {
    if ((err as Error).message === 'REQUEST_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Pengajuan tidak ditemukan.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.get('/announcements', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const items = await userPortalRepository.listAnnouncements(false);
    res.json({ ok: true, data: { items }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/announcements', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { title?: unknown; body?: unknown } | undefined;
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 140) : '';
    const text = typeof body?.body === 'string' ? body.body.trim().slice(0, 500) : '';

    if (title.length < 3 || text.length < 3) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Judul dan isi pengumuman (min. 3 karakter) wajib diisi.',
        },
      });
      return;
    }

    const created = await userPortalRepository.createAnnouncement(req.admin!.sub, {
      title,
      body: text,
    });
    await systemRepository.logAudit(req.admin!.sub, 'ANNOUNCEMENT_CREATED', created.title.slice(0, 60));
    res.status(201).json({ ok: true, data: { announcement: created }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.patch('/announcements/:id', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    const body = req.body as { isActive?: unknown } | undefined;
    if (!Number.isInteger(id) || id <= 0 || typeof body?.isActive !== 'boolean') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Parameter pengumuman tidak valid.' },
      });
      return;
    }
    await userPortalRepository.setAnnouncementActive(id, body.isActive);
    res.json({ ok: true, data: { updated: true }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.delete('/announcements/:id', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'ID pengumuman tidak valid.' },
      });
      return;
    }
    let undoToken: string | null = null;
    if (req.admin) {
      try {
        const db = getDb();
        const rows = await db.query<AnnouncementSnapshot>(
          'SELECT * FROM announcements WHERE id = ? LIMIT 1',
          [id]
        );
        if (rows[0]) {
          undoToken = await saveUndoSnapshot(req.admin.sub, { kind: 'announcement', row: rows[0] });
        }
      } catch {
        // non-blocking snapshot
      }
    }
    await userPortalRepository.deleteAnnouncement(id);
    res.json({ ok: true, data: { deleted: true, undoToken }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/messages', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const items = await userPortalRepository.listAdminMessages();
    res.json({ ok: true, data: { items }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/messages', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { target?: unknown; title?: unknown; body?: unknown } | undefined;
    const targetRaw = body?.target;
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 140) : '';
    const text = typeof body?.body === 'string' ? body.body.trim().slice(0, 400) : '';

    const target: 'all' | number =
      targetRaw === 'all'
        ? 'all'
        : Number.isInteger(Number(targetRaw)) && Number(targetRaw) > 0
          ? Number(targetRaw)
          : -1;

    if (target === -1 || title.length < 2 || text.length < 3) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Penerima, judul (min. 2 huruf), dan isi pesan (min. 3 huruf) wajib diisi.',
        },
      });
      return;
    }

    const result = await userPortalRepository.sendAdminMessage(req.admin!.sub, {
      target,
      title,
      body: text,
    });
    await systemRepository.logAudit(
      req.admin!.sub,
      'ADMIN_MESSAGE_SENT',
      `${result.targetName}:${title.slice(0, 40)}`
    );
    res.status(201).json({ ok: true, data: result, error: null });
  } catch (err) {
    if ((err as Error).message === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Anggota tujuan tidak ditemukan.' },
      });
      return;
    }
    next(err);
  }
});

// --- Mode Aslab (Asisten Lab) Endpoints ---

v1Router.get('/aslab/mode', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const enabled = await aslabRepository.getAslabMode();
    res.json({ ok: true, data: { enabled }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/aslab/mode', async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { enabled?: unknown } | undefined;
    const enabled = Boolean(body?.enabled);
    await aslabRepository.setAslabMode(enabled);
    res.json({ ok: true, data: { enabled }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/aslab/day', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const requestedDate = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
    const state = await aslabRepository.getDayState(requestedDate);
    res.json({ ok: true, data: state, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/aslab/settings', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as
      | {
          lateLimitMinutes?: unknown;
          defaultRowsCount?: unknown;
          maxAssignPerShift?: unknown;
          atLateGraceMinutes?: unknown;
          completedShifts?: unknown;
        }
      | undefined;
    const saved = await aslabRepository.saveSettings({
      lateLimitMinutes:
        body?.lateLimitMinutes !== undefined ? Number(body.lateLimitMinutes) : undefined,
      defaultRowsCount:
        body?.defaultRowsCount !== undefined ? Number(body.defaultRowsCount) : undefined,
      maxAssignPerShift:
        body?.maxAssignPerShift !== undefined ? Number(body.maxAssignPerShift) : undefined,
      atLateGraceMinutes:
        body?.atLateGraceMinutes !== undefined ? Number(body.atLateGraceMinutes) : undefined,
      completedShifts:
        body?.completedShifts &&
        typeof body.completedShifts === 'object' &&
        !Array.isArray(body.completedShifts)
          ? (body.completedShifts as Record<string, boolean>)
          : undefined,
    });
    if (req.admin) {
      const completedCount = Object.keys(saved.completedShifts || {}).length;
      await systemRepository.logAudit(
        req.admin.sub,
        'ASLAB_SETTINGS_UPDATED',
        `late=${saved.lateLimitMinutes}m,rows=${saved.defaultRowsCount},max=${saved.maxAssignPerShift},grace=${saved.atLateGraceMinutes}m,jamkos=${completedCount}`
      );
    }
    res.json({ ok: true, data: { settings: saved }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.put('/aslab/shifts/:shiftNumber', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const shiftNumber = Number(req.params.shiftNumber);
    if (![1, 2, 3, 4, 5].includes(shiftNumber)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Nomor shift tidak valid (1–5).' },
      });
      return;
    }

    const body = req.body as
      | { date?: unknown; rowsCount?: unknown; members?: unknown; standbyMemberIds?: unknown }
      | undefined;
    const date =
      typeof body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
        ? body.date.trim()
        : aslabRepository.getTodayDate();
    const rowsCount = Number(body?.rowsCount) || 5;
    const members = Array.isArray(body?.members) ? (body.members as AslabShiftMember[]) : [];
    const standbyMemberIds = Array.isArray(body?.standbyMemberIds)
      ? body.standbyMemberIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0)
      : undefined;

    const archive = await aslabRepository.saveShift({
      date,
      shiftNumber,
      rowsCount,
      members,
      standbyMemberIds,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'ASLAB_SHIFT_ASSIGNED',
        `${date}:shift-${shiftNumber}:${members.length}`
      );
    }

    res.json({ ok: true, data: { archive }, error: null });
  } catch (err) {
    const msg = (err as Error).message;
    if (msg === 'SHIFT_IS_JAM_KOS') {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'SHIFT_IS_JAM_KOS',
          message: 'Shift ini berstatus Jam Kos / sudah tidak memiliki pertemuan lagi.',
        },
      });
      return;
    }
    if (msg === 'MAX_ONE_PJ') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'MAX_ONE_PJ', message: 'PJ hanya boleh 1 orang per sesi.' },
      });
      return;
    }
    if (msg === 'MAX_ONE_PJL') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'MAX_ONE_PJL', message: 'PJL hanya boleh 1 orang per sesi.' },
      });
      return;
    }
    if (msg === 'DUPLICATE_DAILY_PJL') {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'DUPLICATE_DAILY_PJL',
          message: 'Asisten yang sudah menjadi PJL di sesi lain hari ini tidak dapat menjadi PJL lagi.',
        },
      });
      return;
    }
    next(err);
  }
});

v1Router.delete('/aslab/shifts/:shiftNumber', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const shiftNumber = Number(req.params.shiftNumber);
    const date =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date.trim())
        ? req.query.date.trim()
        : aslabRepository.getTodayDate();
    const archive = await aslabRepository.deleteShift(date, shiftNumber);
    res.json({ ok: true, data: { archive }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/aslab/archives', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const archives = await aslabRepository.listArchives();
    res.json({ ok: true, data: { archives }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/aslab/archives/:date', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const date = String(req.params.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Format tanggal arsip harus YYYY-MM-DD.' },
      });
      return;
    }
    const archive = await aslabRepository.getArchive(date);
    if (!archive) {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Arsip harian tidak ditemukan.' },
      });
      return;
    }
    res.json({ ok: true, data: { archive }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/aslab/archives/import', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as Partial<AslabDailyArchive> | undefined;
    const archive = await aslabRepository.importArchive(body || {});
    if (req.admin) {
      await systemRepository.logAudit(req.admin.sub, 'ASLAB_ARCHIVE_IMPORTED', archive.date);
    }
    res.status(201).json({ ok: true, data: { archive }, error: null });
  } catch (err) {
    if ((err as Error).message === 'INVALID_ARCHIVE_DATE') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Format file JSON arsip tidak valid.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.post('/aslab/assistants', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as { name?: unknown; password?: unknown } | undefined;
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (name.length < 2 || password.length < 4) {
      res.status(400).json({
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama (min. 2 huruf) dan password (min. 4 karakter) wajib diisi.',
        },
      });
      return;
    }

    const assistant = await aslabRepository.createSimpleAssistant({ name, password });
    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'ASLAB_ASSISTANT_CREATED',
        `${assistant.code}:${assistant.name}`
      );
    }
    res.status(201).json({ ok: true, data: { assistant }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.put(
  '/aslab/assistants/:memberId/password',
  requireAdminAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const memberId = Number(req.params.memberId);
      const body = req.body as { password?: unknown } | undefined;
      const password = typeof body?.password === 'string' ? body.password : '';

      if (!Number.isSafeInteger(memberId) || memberId <= 0 || password.length < 4) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Password baru minimal 4 karakter wajib diisi.',
          },
        });
        return;
      }

      const updated = await aslabRepository.updateAssistantPassword(memberId, password);
      if (req.admin) {
        await systemRepository.logAudit(
          req.admin.sub,
          'ASLAB_ASSISTANT_PASSWORD_UPDATED',
          `${updated.code}:${updated.name}`
        );
      }

      const notifTitle = 'Password Akun Diperbarui';
      const notifBody =
        'Password akun Anda telah direset oleh Admin. Silakan login kembali dengan password baru Anda.';

      try {
        await userPortalRepository.sendAdminMessage(req.admin?.sub ?? 1, {
          target: memberId,
          title: notifTitle,
          body: notifBody,
        });
      } catch {
        // non-blocking if notification insert fails
      }

      let pushStats = { webSent: 0, expoSent: 0, failed: 0 };
      try {
        pushStats = await pushService.sendPushToMembers([memberId], {
          title: notifTitle,
          body: notifBody,
          url: '/portal',
          tag: `password-reset-${memberId}`,
          data: {
            type: 'password_reset',
            memberId,
          },
        });
      } catch {
        // non-blocking if push delivery fails
      }

      res.json({
        ok: true,
        data: {
          assistant: updated,
          pushSentCount: pushStats.webSent + pushStats.expoSent,
          pushStats,
        },
        error: null,
      });
    } catch (err) {
      if ((err as Error).message === 'ASSISTANT_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Asisten tidak ditemukan.' },
        });
        return;
      }
      next(err);
    }
  }
);

v1Router.put(
  '/aslab/assistants/:memberId/name',
  requireAdminAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const memberId = Number(req.params.memberId);
      const body = req.body as { name?: unknown } | undefined;
      const name = typeof body?.name === 'string' ? body.name.trim() : '';

      if (!Number.isSafeInteger(memberId) || memberId <= 0 || name.length < 2) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Nama baru minimal 2 karakter wajib diisi.',
          },
        });
        return;
      }

      const updated = await aslabRepository.updateAssistantName(memberId, name);
      if (req.admin) {
        await systemRepository.logAudit(
          req.admin.sub,
          'ASLAB_ASSISTANT_RENAMED',
          `${updated.code}:${updated.name}`
        );
      }
      res.json({ ok: true, data: { assistant: updated }, error: null });
    } catch (err) {
      if ((err as Error).message === 'ASSISTANT_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Asisten tidak ditemukan.' },
        });
        return;
      }
      next(err);
    }
  }
);

v1Router.put(
  '/aslab/assistants/:memberId/admin-role',
  requireAdminAuth,
  async (_req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(403).json({
      ok: false,
      data: null,
      error: {
        code: 'SINGLE_ADMIN_ONLY',
        message: 'Sistem hanya menggunakan 1 akun Admin (Asisten Tetap) dengan fitur Lock Admin.',
      },
    });
  }
);

// Public endpoint: Assistant submits a password or device reset request (Nama + Nomor Telepon)
v1Router.post(
  '/aslab/password-reset-requests',
  resetRequestLimiter,
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as {
        name?: unknown;
        phone?: unknown;
        type?: unknown;
        previousDeviceLabel?: unknown;
      } | undefined;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : '';
      const phone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 24) : '';
      const phoneDigits = phone.replace(/\D+/g, '');
      const reqType = body?.type === 'device' ? 'device' : 'password';
      const previousDeviceLabel =
        typeof body?.previousDeviceLabel === 'string'
          ? body.previousDeviceLabel.trim().slice(0, 140)
          : null;

      if (name.length < 2) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Nama minimal 2 karakter wajib diisi.',
          },
        });
        return;
      }

      if (phoneDigits.length < 8 || phoneDigits.length > 15) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Masukkan nomor telepon yang valid (8–15 digit angka).',
          },
        });
        return;
      }

      const created = await aslabRepository.createPasswordResetRequest({
        name,
        phone,
        type: reqType,
        previousDeviceLabel,
      });

      void pushService
        .sendPushToAdmins({
          title:
            reqType === 'device'
              ? 'Permintaan Reset Device'
              : 'Permintaan Reset Password',
          body:
            reqType === 'device'
              ? `${created.matchedMemberName || name} meminta persetujuan reset perangkat.`
              : `${created.matchedMemberName || name} meminta reset password (${phone}).`,
          url: '/',
          tag: reqType === 'device' ? 'admin-device-reset' : 'admin-password-reset',
          data: { type: reqType, requestId: created.id },
        })
        .catch(() => {});

      res.status(201).json({
        ok: true,
        data: { submitted: true, type: reqType },
        error: null,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Public endpoint: Verify assistant credentials & inspect locked device + remaining auto-reset quota
v1Router.post(
  '/aslab/device-reset/check',
  deviceResetLimiter,
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as { name?: unknown; password?: unknown } | undefined;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : '';
      const password = typeof body?.password === 'string' ? body.password : '';

      if (name.length < 2 || password.length < 1 || password.length > 128) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Nama / username dan password wajib diisi.',
          },
        });
        return;
      }

      const result = await aslabRepository.checkMemberDeviceReset({ name, password });
      res.json({ ok: true, data: result, error: null });
    } catch (err) {
      if ((err as Error).message === 'INVALID_CREDENTIALS') {
        res.status(401).json({
          ok: false,
          data: null,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Nama / username atau password tidak sesuai.',
          },
        });
        return;
      }
      next(err);
    }
  }
);

// Public endpoint: Execute self-service automatic device reset (max 3x lifetime per member) + log it
v1Router.post(
  '/aslab/device-reset/auto',
  deviceResetLimiter,
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as { name?: unknown; password?: unknown } | undefined;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : '';
      const password = typeof body?.password === 'string' ? body.password : '';

      if (name.length < 2 || password.length < 1 || password.length > 128) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Nama / username dan password wajib diisi.',
          },
        });
        return;
      }

      const result = await aslabRepository.autoResetMemberDevice({ name, password });

      void pushService
        .sendPushToAdmins({
          title: 'Reset Device Otomatis',
          body: `${result.memberName} mereset perangkat (${result.previousDeviceLabel}) · sisa kuota ${result.autoResetRemaining}/${result.autoResetQuota}.`,
          url: '/',
          tag: 'admin-device-auto-reset',
          data: { type: 'device_auto_reset', logId: result.log.id },
        })
        .catch(() => {});

      res.json({ ok: true, data: result, error: null });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg === 'INVALID_CREDENTIALS') {
        res.status(401).json({
          ok: false,
          data: null,
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Nama / username atau password tidak sesuai.',
          },
        });
        return;
      }
      if (msg === 'QUOTA_EXCEEDED') {
        res.status(403).json({
          ok: false,
          data: null,
          error: {
            code: 'QUOTA_EXCEEDED',
            message: 'Kuota reset otomatis (3/3) sudah habis. Kirim permintaan reset ke Admin.',
          },
        });
        return;
      }
      next(err);
    }
  }
);

// Public endpoint: Manual device reset request when automatic quota (3/3) is exhausted
v1Router.post(
  '/aslab/device-reset/request',
  resetRequestLimiter,
  async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as {
        name?: unknown;
        phone?: unknown;
        previousDeviceLabel?: unknown;
      } | undefined;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : '';
      const phone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 24) : '';
      const phoneDigits = phone.replace(/\D+/g, '');
      const previousDeviceLabel =
        typeof body?.previousDeviceLabel === 'string'
          ? body.previousDeviceLabel.trim().slice(0, 140)
          : null;

      if (name.length < 2) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Nama minimal 2 karakter wajib diisi.',
          },
        });
        return;
      }
      if (phoneDigits.length < 8 || phoneDigits.length > 15) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Masukkan nomor telepon yang valid (8–15 digit angka).',
          },
        });
        return;
      }

      const created = await aslabRepository.createPasswordResetRequest({
        name,
        phone,
        type: 'device',
        previousDeviceLabel,
      });

      void pushService
        .sendPushToAdmins({
          title: 'Permintaan Reset Device',
          body: `${created.matchedMemberName || name} meminta persetujuan reset perangkat (kuota otomatis habis).`,
          url: '/',
          tag: 'admin-device-reset',
          data: { type: 'device', requestId: created.id },
        })
        .catch(() => {});

      res.status(201).json({
        ok: true,
        data: { submitted: true, type: 'device' },
        error: null,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Admin endpoint: Approve manual device reset request and record audit log
v1Router.post(
  '/aslab/device-reset-requests/:id/resolve',
  requireAdminAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const requestId = String(req.params.id || '').trim();
      const body = req.body as { memberId?: unknown } | undefined;
      const memberId = Number(body?.memberId);

      if (
        !requestId ||
        requestId.length > 80 ||
        !Number.isSafeInteger(memberId) ||
        memberId <= 0
      ) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Pilih akun asisten yang valid untuk menyetujui reset device.',
          },
        });
        return;
      }

      const result = await aslabRepository.resolveDeviceResetRequest({
        requestId,
        memberId,
      });

      if (req.admin) {
        await systemRepository.logAudit(
          req.admin.sub,
          'ASLAB_DEVICE_RESET_APPROVED',
          `${result.member.code}:${result.member.name} (${result.log.previousDeviceLabel})`
        );
      }

      res.json({ ok: true, data: result, error: null });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg === 'RESET_REQUEST_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Permintaan reset device tidak ditemukan.' },
        });
        return;
      }
      if (msg === 'ASSISTANT_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Asisten tidak ditemukan.' },
        });
        return;
      }
      next(err);
    }
  }
);

// Admin endpoint: List incoming password & device reset requests + device reset logs
v1Router.get(
  '/aslab/password-reset-requests',
  requireAdminAuth,
  async (_req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const data = await aslabRepository.listPasswordResetRequests();
      res.json({ ok: true, data, error: null });
    } catch (err) {
      next(err);
    }
  }
);

// Admin endpoint: Reset assistant password and mark notification request resolved
v1Router.post(
  '/aslab/password-reset-requests/:id/resolve',
  requireAdminAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const requestId = String(req.params.id || '').trim();
      const body = req.body as { memberId?: unknown; password?: unknown } | undefined;
      const memberId = Number(body?.memberId);
      const password = typeof body?.password === 'string' ? body.password : '';

      if (
        !requestId ||
        requestId.length > 80 ||
        !Number.isSafeInteger(memberId) ||
        memberId <= 0 ||
        password.length < 4 ||
        password.length > 128
      ) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Pilih asisten yang valid dan masukkan password baru (min. 4 karakter).',
          },
        });
        return;
      }

      const result = await aslabRepository.resolvePasswordResetRequest({
        requestId,
        memberId,
        newPassword: password,
      });

      if (req.admin) {
        await systemRepository.logAudit(
          req.admin.sub,
          'ASLAB_PASSWORD_RESET_RESOLVED',
          `${result.member.code}:${result.member.name}`
        );
      }

      res.json({ ok: true, data: result, error: null });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg === 'RESET_REQUEST_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Permintaan reset password tidak ditemukan.' },
        });
        return;
      }
      if (msg === 'ASSISTANT_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Asisten tidak ditemukan.' },
        });
        return;
      }
      next(err);
    }
  }
);

// Admin endpoint: Approve or reject slow-network late confirmation request
v1Router.post(
  '/aslab/late-confirmations/:id/resolve',
  requireAdminAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const requestId = String(req.params.id || '').trim();
      const body = req.body as { decision?: unknown } | undefined;
      const decision = body?.decision === 'approve' ? 'approve' : body?.decision === 'reject' ? 'reject' : null;

      if (!requestId || requestId.length > 80 || !decision) {
        res.status(400).json({
          ok: false,
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Keputusan konfirmasi keterlambatan tidak valid (approve atau reject).',
          },
        });
        return;
      }

      const updated = await aslabRepository.resolveLateConfirmationRequest({
        requestId,
        decision,
      });

      if (req.admin) {
        await systemRepository.logAudit(
          req.admin.sub,
          decision === 'approve' ? 'ASLAB_LATE_APPEAL_APPROVED' : 'ASLAB_LATE_APPEAL_REJECTED',
          `${updated.memberCode}:${updated.memberName}:${updated.date}`
        );
      }

      res.json({ ok: true, data: { request: updated }, error: null });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg === 'LATE_REQUEST_NOT_FOUND') {
        res.status(404).json({
          ok: false,
          data: null,
          error: { code: 'NOT_FOUND', message: 'Permintaan konfirmasi keterlambatan tidak ditemukan.' },
        });
        return;
      }
      next(err);
    }
  }
);

// =========================================================================
// Excel (.xlsx) / CSV OFFLINE Schedule Import & Manual Schedule Management
// =========================================================================
v1Router.get('/aslab/schedules', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const data = await aslabScheduleRepository.getAllSchedules();
    res.json({ ok: true, data, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/aslab/schedules/preview', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as {
      fileName?: unknown;
      contentBase64?: unknown;
      sheetIndex?: unknown;
    };
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const contentBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64.trim() : '';
    const sheetIndex =
      typeof body.sheetIndex === 'number' && Number.isInteger(body.sheetIndex)
        ? body.sheetIndex
        : undefined;

    if (!fileName || !contentBase64) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Pilih file Excel (.xlsx) atau CSV terlebih dahulu.' },
      });
      return;
    }

    const base64Clean = contentBase64.includes(',') ? contentBase64.split(',')[1] : contentBase64;
    const buffer = Buffer.from(base64Clean, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Ukuran file tidak valid (maksimal 5 MB).' },
      });
      return;
    }

    const preview = await parseScheduleFileBuffer({
      fileName,
      buffer,
      requestedSheetIndex: sheetIndex,
    });
    res.json({ ok: true, data: preview, error: null });
  } catch (err) {
    res.status(400).json({
      ok: false,
      data: null,
      error: {
        code: 'PARSE_ERROR',
        message: err instanceof Error ? err.message : 'Gagal membaca file jadwal. Pastikan format .xlsx/.csv sesuai template.',
      },
    });
  }
});

v1Router.post('/aslab/schedules/import', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as {
      slots?: unknown;
      defaultPassword?: unknown;
      resetExistingPasswords?: unknown;
      replaceExisting?: unknown;
    };

    const rawSlots = Array.isArray(body.slots) ? (body.slots as ParsedScheduleSlot[]) : [];
    const defaultPassword =
      typeof body.defaultPassword === 'string' && body.defaultPassword.trim()
        ? body.defaultPassword.trim()
        : 'asisten';

    if (rawSlots.length === 0) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Tidak ada jadwal OFFLINE yang dapat di-import.' },
      });
      return;
    }

    const result = await aslabScheduleRepository.applyImportedSchedule({
      slots: rawSlots,
      defaultPassword,
      resetExistingPasswords: Boolean(body.resetExistingPasswords),
      replaceExisting: body.replaceExisting !== false,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'ASLAB_SCHEDULE_IMPORTED',
        `newUsers=${result.createdUsers.length},existing=${result.existingUsers.length},skippedAdmins=${result.skippedAdmins.length},slots=${result.totalSlotsSaved}`
      );
    }

    const scheduleState = await aslabScheduleRepository.getAllSchedules();
    res.json({ ok: true, data: { ...result, scheduleState }, error: null });
  } catch (err) {
    if ((err as Error).message === 'IMPORT_LOCKED') {
      res.status(409).json({
        ok: false,
        data: null,
        error: {
          code: 'IMPORT_LOCKED',
          message:
            'Jadwal Excel sudah pernah di-import. Hapus semua jadwal & data asisten terlebih dahulu sebelum melakukan import ulang.',
        },
      });
      return;
    }
    if ((err as Error).message === 'PASSWORD_TOO_SHORT') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Password bawaan asisten minimal 4 karakter.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.get('/aslab/schedules/template', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const buffer = await buildScheduleTemplateBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="template-jadwal-aslab.xlsx"');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

v1Router.put('/aslab/schedules/day/:dayKey', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const dayKey = String(req.params.dayKey || '') as DayKey;
    if (!['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].includes(dayKey)) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Hari jadwal tidak valid.' },
      });
      return;
    }

    const body = (req.body || {}) as {
      labName?: unknown;
      defaultPassword?: unknown;
      resetExistingPasswords?: unknown;
      shifts?: unknown;
    };

    const rawShifts = Array.isArray(body.shifts)
      ? (body.shifts as Array<{
          shiftNumber?: unknown;
          labName?: unknown;
          members?: unknown;
        }>)
      : [];

    const normalizedShifts = rawShifts
      .map((s) => {
        const sn = Number(s?.shiftNumber);
        const members = Array.isArray(s?.members)
          ? (s.members as Array<{ name?: unknown; role?: unknown }>)
              .map((m) => ({
                name: typeof m?.name === 'string' ? m.name.trim() : '',
                role: (typeof m?.role === 'string' ? m.role : 'PENILAI') as ScheduleRole,
              }))
              .filter((m) => m.name.length >= 2)
          : [];
        return {
          shiftNumber: sn,
          labName: typeof s?.labName === 'string' ? s.labName : undefined,
          members,
        };
      })
      .filter((s) => Number.isInteger(s.shiftNumber) && s.shiftNumber >= 1 && s.shiftNumber <= 5);

    const defaultPassword =
      typeof body.defaultPassword === 'string' && body.defaultPassword.trim()
        ? body.defaultPassword.trim()
        : 'asisten';

    const result = await aslabScheduleRepository.replaceDaySchedule({
      dayKey,
      labName: typeof body.labName === 'string' ? body.labName : undefined,
      defaultPassword,
      resetExistingPasswords: Boolean(body.resetExistingPasswords),
      shifts: normalizedShifts,
    });

    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'ASLAB_SCHEDULE_DAY_UPDATED',
        `day=${dayKey},newUsers=${result.createdUsers.length},existing=${result.existingUsers.length},slots=${result.totalSlotsSaved}`
      );
    }

    const scheduleState = await aslabScheduleRepository.getAllSchedules();
    res.json({ ok: true, data: { ...result, scheduleState }, error: null });
  } catch (err) {
    if ((err as Error).message === 'PASSWORD_TOO_SHORT') {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Password bawaan asisten minimal 4 karakter.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.post('/aslab/schedules/slot', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as {
      memberId?: unknown;
      dayKey?: unknown;
      shiftNumber?: unknown;
      labName?: unknown;
      courseInfo?: unknown;
      defaultRole?: unknown;
    };
    const memberId = Number(body.memberId);
    const shiftNumber = Number(body.shiftNumber);
    const dayKey = String(body.dayKey || '') as DayKey;
    if (
      !Number.isInteger(memberId) ||
      memberId <= 0 ||
      !Number.isInteger(shiftNumber) ||
      shiftNumber < 1 ||
      shiftNumber > 5 ||
      !['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].includes(dayKey)
    ) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Data slot jadwal tidak valid.' },
      });
      return;
    }

    const created = await aslabScheduleRepository.addScheduleSlot({
      memberId,
      dayKey,
      shiftNumber,
      labName: typeof body.labName === 'string' ? body.labName : undefined,
      courseInfo: typeof body.courseInfo === 'string' ? body.courseInfo : undefined,
      defaultRole: typeof body.defaultRole === 'string' ? (body.defaultRole as ScheduleRole) : undefined,
    });
    res.status(201).json({ ok: true, data: created, error: null });
  } catch (err) {
    if ((err as Error).message === 'MEMBER_NOT_FOUND') {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Asisten tidak ditemukan.' },
      });
      return;
    }
    next(err);
  }
});

v1Router.put('/aslab/schedules/slot/:id/move', requireAdminAuth, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    const body = (req.body || {}) as { shiftNumber?: unknown };
    const shiftNumber = Number(body.shiftNumber);
    if (
      !Number.isInteger(id) ||
      id <= 0 ||
      !Number.isInteger(shiftNumber) ||
      shiftNumber < 1 ||
      shiftNumber > 5
    ) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'ID slot atau nomor shift tidak valid.' },
      });
      return;
    }
    const moved = await aslabScheduleRepository.moveScheduleSlot(id, shiftNumber);
    if (!moved) {
      res.status(404).json({
        ok: false,
        data: null,
        error: { code: 'NOT_FOUND', message: 'Slot jadwal tidak ditemukan.' },
      });
      return;
    }
    const scheduleState = await aslabScheduleRepository.getAllSchedules();
    res.json({ ok: true, data: { moved: true, scheduleState }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.delete('/aslab/schedules/all', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    let undoToken: string | null = null;
    if (req.admin) {
      try {
        const db = getDb();
        const slots = await db.query<ScheduleSlotSnapshot>('SELECT * FROM aslab_schedules');
        if (slots.length > 0) {
          undoToken = await saveUndoSnapshot(req.admin.sub, { kind: 'schedule_all', slots });
        }
      } catch {
        // non-blocking snapshot
      }
    }
    const result = await aslabScheduleRepository.deleteAllSchedulesOnly();
    if (req.admin) {
      await systemRepository.logAudit(
        req.admin.sub,
        'ASLAB_SCHEDULES_CLEARED',
        `schedules=${result.deletedSchedules},assistants_preserved=true`
      );
    }
    const scheduleState = await aslabScheduleRepository.getAllSchedules();
    res.json({ ok: true, data: { ...result, scheduleState, undoToken }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/aslab/factory-reset', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!hasValidSameOriginCheck(req)) {
      res.status(403).json({
        ok: false,
        data: null,
        error: { code: 'CSRF_CHECK_FAILED', message: 'Asal permintaan tidak valid.' },
      });
      return;
    }

    // 1. Collect complete JSON backup before destroying anything
    const schedulesSnapshot = await aslabScheduleRepository.getAllSchedules();
    const archiveSummaries = await aslabRepository.listArchives();
    const fullArchives: AslabDailyArchive[] = [];
    for (const summary of archiveSummaries) {
      const arch = await aslabRepository.getArchive(summary.date);
      if (arch) fullArchives.push(arch);
    }

    const backupPayload = {
      version: 'factory-reset-backup-v1',
      exportedAt: new Date().toISOString(),
      schedules: schedulesSnapshot,
      archives: fullArchives,
    };

    // 2. Delete all schedules & non-admin assistants
    await aslabScheduleRepository.deleteAllAssistantsAndSchedules();

    // 3. Wipe archives/attendances/logs and reset admin account to admin / admin1234
    const defaultPasswordHash = await hashPassword('admin1234');
    const adminId = req.admin?.sub ?? 1;
    await systemRepository.factoryResetAdminAndData(adminId, defaultPasswordHash);

    clearAdminSessionCookie(req, res);

    res.json({
      ok: true,
      data: {
        reset: true,
        adminUsername: 'admin',
        backup: backupPayload,
      },
      error: null,
    });
  } catch (err) {
    next(err);
  }
});

v1Router.delete('/aslab/schedules/slot/:id', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'ID slot jadwal tidak valid.' },
      });
      return;
    }
    let undoToken: string | null = null;
    if (req.admin) {
      try {
        const db = getDb();
        const rows = await db.query<ScheduleSlotSnapshot>(
          'SELECT * FROM aslab_schedules WHERE id = ? LIMIT 1',
          [id]
        );
        if (rows[0]) {
          undoToken = await saveUndoSnapshot(req.admin.sub, { kind: 'schedule_slot', slot: rows[0] });
        }
      } catch {
        // non-blocking snapshot
      }
    }
    const deleted = await aslabScheduleRepository.deleteScheduleSlot(id);
    res.json({ ok: true, data: { deleted, undoToken }, error: null });
  } catch (err) {
    next(err);
  }
});

/** Restores a recently deleted record from the admin-scoped Undo snapshot store. */
v1Router.post('/undo/:token', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const token = String(req.params.token || '').trim();
    if (!token || !req.admin) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'INVALID_UNDO_TOKEN', message: 'Token urungkan tidak valid.' },
      });
      return;
    }

    const payload = await getUndoSnapshot(token, req.admin.sub);
    if (!payload) {
      res.status(404).json({
        ok: false,
        data: null,
        error: {
          code: 'UNDO_EXPIRED',
          message: 'Batas waktu urungkan telah habis atau data sudah dikembalikan.',
        },
      });
      return;
    }

    const db = getDb();
    let restoredCount = 0;

    if (payload.kind === 'schedule_slot') {
      const s = payload.slot;
      await db.execute(
        `INSERT INTO aslab_schedules (member_id, day_key, shift_number, time_range, lab_name, course_info, assistant_name, default_role)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          s.member_id,
          s.day_key,
          s.shift_number,
          s.time_range,
          s.lab_name,
          s.course_info,
          s.assistant_name,
          s.default_role || 'PENILAI',
        ]
      );
      restoredCount = 1;
    } else if (payload.kind === 'schedule_all') {
      for (const s of payload.slots) {
        await db.execute(
          `INSERT INTO aslab_schedules (member_id, day_key, shift_number, time_range, lab_name, course_info, assistant_name, default_role)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            s.member_id,
            s.day_key,
            s.shift_number,
            s.time_range,
            s.lab_name,
            s.course_info,
            s.assistant_name,
            s.default_role || 'PENILAI',
          ]
        );
        restoredCount += 1;
      }
    } else if (payload.kind === 'attendance') {
      const r = payload.row;
      await db.execute(
        `INSERT INTO attendances (member_id, date, check_in_at, check_out_at, status, source, note, location_lat, location_lng, location_accuracy, location_captured_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.member_id,
          r.date,
          r.check_in_at,
          r.check_out_at ?? null,
          r.status,
          r.source,
          r.note ?? null,
          r.location_lat ?? null,
          r.location_lng ?? null,
          r.location_accuracy ?? null,
          r.location_captured_at ?? null,
        ]
      );
      restoredCount = 1;
    } else if (payload.kind === 'announcement') {
      const a = payload.row;
      await db.execute(
        `INSERT INTO announcements (title, body, tone, is_active, created_by, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          a.title,
          a.body,
          a.tone,
          db.dialect === 'postgres' ? Boolean(a.is_active) : a.is_active ? 1 : 0,
          a.created_by ?? null,
          a.created_at,
          a.expires_at ?? null,
        ]
      );
      restoredCount = 1;
    } else if (payload.kind === 'member') {
      const d = payload.data;
      const m = d.member;
      await db.execute(
        `INSERT INTO members (id, name, code, is_active, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        [
          m.id,
          m.name,
          m.code,
          db.dialect === 'postgres' ? Boolean(m.is_active) : m.is_active ? 1 : 0,
          m.created_at,
        ]
      );
      for (const acc of d.accounts) {
        try {
          await db.execute(
            `INSERT INTO member_accounts (member_id, username, password_hash, leave_quota, class_or_dept, advisor_or_supervisor, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (member_id) DO NOTHING`,
            [
              acc.member_id,
              acc.username,
              acc.password_hash,
              Number(acc.leave_quota ?? 12),
              String(acc.class_or_dept ?? ''),
              String(acc.advisor_or_supervisor ?? ''),
              acc.created_at ?? new Date().toISOString(),
            ]
          );
        } catch {
          // skip optional mismatch
        }
      }
      for (const cred of d.credentials) {
        try {
          await db.execute(
            `INSERT INTO credentials (member_id, type, secret_hash, is_active, created_at)
             VALUES (?, ?, ?, ?, ?)`,
            [
              cred.member_id,
              cred.type,
              cred.secret_hash,
              db.dialect === 'postgres' ? Boolean(cred.is_active) : cred.is_active ? 1 : 0,
              cred.created_at ?? new Date().toISOString(),
            ]
          );
        } catch {
          // skip optional mismatch
        }
      }
      for (const s of d.schedules) {
        try {
          await db.execute(
            `INSERT INTO aslab_schedules (member_id, day_key, shift_number, time_range, lab_name, course_info, assistant_name, default_role)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              s.member_id,
              s.day_key,
              s.shift_number,
              s.time_range,
              s.lab_name,
              s.course_info,
              s.assistant_name,
              s.default_role || 'PENILAI',
            ]
          );
        } catch {
          // skip
        }
      }
      for (const r of d.attendances) {
        try {
          await db.execute(
            `INSERT INTO attendances (member_id, date, check_in_at, check_out_at, status, source, note, location_lat, location_lng, location_accuracy, location_captured_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              r.member_id,
              r.date,
              r.check_in_at,
              r.check_out_at ?? null,
              r.status,
              r.source,
              r.note ?? null,
              r.location_lat ?? null,
              r.location_lng ?? null,
              r.location_accuracy ?? null,
              r.location_captured_at ?? null,
            ]
          );
        } catch {
          // skip
        }
      }
      restoredCount = 1;
    }

    await deleteUndoSnapshot(token);

    if (payload.kind === 'member' && db.dialect === 'postgres') {
      try {
        await db.execRaw(
          `SELECT setval(pg_get_serial_sequence('members', 'id'), COALESCE((SELECT MAX(id) FROM members), 1));`
        );
      } catch {
        // non-blocking sequence sync
      }
    }

    await systemRepository.logAudit(
      req.admin.sub,
      'UNDO_RESTORED',
      `${payload.kind}:${restoredCount}`
    );

    res.json({ ok: true, data: { kind: payload.kind, restoredCount }, error: null });
  } catch (err) {
    next(err);
  }
});

// =========================================================================
// AT-Late Grace Window Overview & Assistant Compensation Confirmation
// =========================================================================
v1Router.get('/admin/at-late/today', requireAdminAuth, async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const overview = await aslabScheduleRepository.getTodayAtLateOverview();
    res.json({ ok: true, data: overview, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/admin/at-late/revoke/:memberId', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'ID asisten tidak valid.' },
      });
      return;
    }
    const overview = await aslabScheduleRepository.revokeAtLateConfirmation(memberId);
    if (req.admin) {
      await systemRepository.logAudit(req.admin.sub, 'AT_LATE_DISPENSATION_REVOKED', `member:${memberId}`);
    }
    res.json({ ok: true, data: overview, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.get('/user/at-late-status', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.memberUser) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi asisten diperlukan.' },
      });
      return;
    }
    const status = await aslabScheduleRepository.getAtLateStatusForMember(req.memberUser.sub);
    res.json({ ok: true, data: status, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/user/at-late-confirm', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.memberUser) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi asisten diperlukan.' },
      });
      return;
    }
    const status = await aslabScheduleRepository.confirmAtLateForMember(req.memberUser.sub);
    res.json({ ok: true, data: status, error: null });
  } catch (err) {
    const code = (err as Error & { code?: string }).code;
    if (code === 'NOT_ELIGIBLE' || code === 'EXPIRED' || code === 'REVOKED') {
      res.status(409).json({
        ok: false,
        data: null,
        error: { code, message: (err as Error).message },
      });
      return;
    }
    next(err);
  }
});

// =========================================================================
// Push Notifications (Web Push VAPID for PWA/iOS & Expo Push for Android)
// =========================================================================
v1Router.get('/push/vapid-public-key', async (_req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const publicKey = await pushService.getVapidPublicKey();
    res.json({ ok: true, data: { publicKey }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/user/push-subscription', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.memberUser) {
      res.status(401).json({
        ok: false,
        data: null,
        error: { code: 'UNAUTHORIZED', message: 'Sesi asisten diperlukan.' },
      });
      return;
    }
    const body = (req.body || {}) as {
      platform?: unknown;
      token?: unknown;
      subscription?: unknown;
      deviceId?: unknown;
    };
    const platform = body.platform === 'expo' ? 'expo' : body.platform === 'web' ? 'web' : null;
    if (!platform) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Platform push tidak valid.' },
      });
      return;
    }

    if (platform === 'expo') {
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      if (!token) {
        res.status(400).json({
          ok: false,
          data: null,
          error: { code: 'VALIDATION_ERROR', message: 'Token Expo Push wajib diisi.' },
        });
        return;
      }
      await pushService.upsertSubscription({
        memberId: req.memberUser.sub,
        platform: 'expo',
        endpointOrToken: token,
        deviceId: typeof body.deviceId === 'string' ? body.deviceId : '',
      });
    } else {
      const subObj = body.subscription as { endpoint?: unknown } | undefined;
      const endpoint = typeof subObj?.endpoint === 'string' ? subObj.endpoint.trim() : '';
      if (!endpoint) {
        res.status(400).json({
          ok: false,
          data: null,
          error: { code: 'VALIDATION_ERROR', message: 'Endpoint Web Push tidak valid.' },
        });
        return;
      }
      await pushService.upsertSubscription({
        memberId: req.memberUser.sub,
        platform: 'web',
        endpointOrToken: endpoint,
        subscriptionJson: JSON.stringify(body.subscription),
        deviceId: typeof body.deviceId === 'string' ? body.deviceId : '',
      });
    }

    res.json({ ok: true, data: { subscribed: true }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.delete('/user/push-subscription', requireMemberAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    if (!req.memberUser) {
      res.status(401).json({ ok: false, data: null, error: { code: 'UNAUTHORIZED', message: 'Sesi asisten diperlukan.' } });
      return;
    }
    const body = (req.body || {}) as { endpointOrToken?: unknown };
    const val = typeof body.endpointOrToken === 'string' ? body.endpointOrToken : '';
    if (val) {
      await pushService.removeSubscription(req.memberUser.sub, val);
    }
    res.json({ ok: true, data: { removed: true }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.post('/admin/push-subscription', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as {
      subscription?: unknown;
      deviceId?: unknown;
    };
    const subObj = body.subscription as { endpoint?: unknown } | undefined;
    const endpoint = typeof subObj?.endpoint === 'string' ? subObj.endpoint.trim() : '';
    if (!endpoint) {
      res.status(400).json({
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: 'Endpoint Web Push admin tidak valid.' },
      });
      return;
    }
    await pushService.saveAdminWebSubscription({
      endpoint,
      subscriptionJson: JSON.stringify(body.subscription),
      deviceId: typeof body.deviceId === 'string' ? body.deviceId : '',
    });
    res.json({ ok: true, data: { subscribed: true }, error: null });
  } catch (err) {
    next(err);
  }
});

v1Router.delete('/admin/push-subscription', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as { endpoint?: unknown };
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    if (endpoint) {
      await pushService.removeAdminWebSubscription(endpoint);
    }
    res.json({ ok: true, data: { removed: true }, error: null });
  } catch (err) {
    next(err);
  }
});
