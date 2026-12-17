import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, UserCheck } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { LiveClock } from '../components/ui/LiveClock';
import { Modal } from '../components/ui/Modal';
import { PWAInstallButton } from '../components/ui/PWAInstallButton';
import { useToast } from '../components/ui/Toast';
import {
  PORTAL_PROFILE_LABELS,
  type UserProfileType,
} from '../config/userPortalConfig';
import { apiRequest, ApiError, setSessionToken, setUserSessionToken } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import { getDeviceLabel, getOrCreateDeviceId } from '../utils/deviceId';

export interface AdminUser {
  id: number;
  username: string;
}

export interface LoginPageProps {
  needsSetup: boolean;
  portalProfileType: UserProfileType;
  initialMode?: 'admin' | 'user';
  onModeSwitch?: (mode: 'admin' | 'user') => void;
  onSuccess: (admin: AdminUser) => void;
  onUserWireframeLogin: () => void;
}

const STORAGE_DEV_MODE = 'oa_dev_mode';
const STORAGE_REMEMBER_ADMIN = 'oa_remember_admin_username';
const STORAGE_REMEMBER_USER = 'oa_remember_user_identifier';

let hasPlayedSplash = false;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function LoginPage({
  needsSetup,
  portalProfileType,
  initialMode = 'admin',
  onModeSwitch,
  onSuccess,
  onUserWireframeLogin,
}: LoginPageProps) {
  const { draftTheme, orgName, orgLogo } = useTheme();
  const { pushToast } = useToast();

  const [showSplash, setShowSplash] = useState<boolean>(() => !hasPlayedSplash);
  const [devMode, setDevMode] = useState<boolean>(() => {
    const saved = readStorage(STORAGE_DEV_MODE);
    return saved === null ? true : saved === 'true';
  });

  const [loginMode, setLoginMode] = useState<'admin' | 'user'>(initialMode);

  const [username, setUsername] = useState<string>(() => {
    const remembered = readStorage(STORAGE_REMEMBER_ADMIN);
    if (remembered) return remembered;
    const savedDev = readStorage(STORAGE_DEV_MODE);
    const isDev = savedDev === null ? true : savedDev === 'true';
    return isDev ? 'admin' : '';
  });
  const [password, setPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [rememberAdmin, setRememberAdmin] = useState<boolean>(() =>
    Boolean(readStorage(STORAGE_REMEMBER_ADMIN))
  );

  const [userIdentifier, setUserIdentifier] = useState<string>(() => {
    const remembered = readStorage(STORAGE_REMEMBER_USER);
    if (remembered) return remembered;
    const savedDev = readStorage(STORAGE_DEV_MODE);
    const isDev = savedDev === null ? true : savedDev === 'true';
    return isDev ? 'user1' : '';
  });
  const [userSecret, setUserSecret] = useState('');
  const [showUserSecret, setShowUserSecret] = useState(false);
  const [rememberUser, setRememberUser] = useState<boolean>(() =>
    Boolean(readStorage(STORAGE_REMEMBER_USER))
  );

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showLockInfo, setShowLockInfo] = useState(false);

  useEffect(() => {
    if (!showSplash) return;
    const timer = window.setTimeout(() => {
      hasPlayedSplash = true;
      setShowSplash(false);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [showSplash]);

  const dismissSplash = () => {
    hasPlayedSplash = true;
    setShowSplash(false);
  };

  const toggleDevMode = () => {
    const next = !devMode;
    setDevMode(next);
    setFormError(null);
    writeStorage(STORAGE_DEV_MODE, String(next));

    if (next) {
      if (!username.trim()) setUsername('admin');
      if (!userIdentifier.trim()) setUserIdentifier('user1');
    } else {
      if (!rememberAdmin && username.trim() === 'admin') setUsername('');
      if (!rememberUser && userIdentifier.trim() === 'user1') setUserIdentifier('');
    }
  };

  const switchMode = (mode: 'admin' | 'user') => {
    setLoginMode(mode);
    setFormError(null);
    onModeSwitch?.(mode);
  };

  const isSetupFlow = devMode && needsSetup;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    if (loginMode === 'user') {
      try {
        const deviceId = getOrCreateDeviceId();
        const deviceLabel = getDeviceLabel();
        const trimmedId = userIdentifier.trim();
        const res = await apiRequest<{
          token: string;
          user: {
            memberId: number;
            username: string;
            name: string;
            code: string;
            boundDeviceLabel?: string;
          };
        }>('/user/login', {
          method: 'POST',
          authScope: 'none',
          body: {
            identifier: trimmedId,
            secret: userSecret,
            deviceId,
            deviceLabel,
          },
        });
        writeStorage(STORAGE_REMEMBER_USER, rememberUser ? trimmedId : null);
        setUserSessionToken(res.data.token);
        setUserSecret('');
        pushToast({
          type: 'success',
          title: 'Berhasil masuk Portal',
          message: `Selamat datang, ${res.data.user.name}. Akun terkunci aman pada perangkat ini.`,
        });
        onUserWireframeLogin();
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : 'ID Anggota / Username atau PIN / Password salah.';
        setFormError(msg);
        pushToast({
          type: err instanceof ApiError && (err.status === 429 || err.status === 403) ? 'warning' : 'error',
          title: err instanceof ApiError && err.status === 403 ? 'Perangkat Terkunci' : 'Login User gagal',
          message: msg,
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      const trimmedUsername = username.trim();
      const endpoint = isSetupFlow ? '/auth/setup' : '/auth/login';
      const res = await apiRequest<{ token: string; admin: AdminUser }>(endpoint, {
        method: 'POST',
        authScope: 'none',
        body: { username: trimmedUsername, password },
      });
      writeStorage(STORAGE_REMEMBER_ADMIN, rememberAdmin ? trimmedUsername : null);
      setSessionToken(res.data.token);
      setPassword('');
      pushToast({
        type: 'success',
        title: isSetupFlow ? 'Akun admin awal aktif' : 'Login berhasil',
        message: `Selamat datang di panel admin, ${res.data.admin.username}.`,
      });
      onSuccess(res.data.admin);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Gagal menghubungi server autentikasi.';
      setFormError(msg);
      pushToast({
        type: err instanceof ApiError && err.status === 429 ? 'warning' : 'error',
        title: isSetupFlow ? 'Gagal membuat admin' : 'Login gagal',
        message: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const profileLabel = PORTAL_PROFILE_LABELS[portalProfileType];

  const cardTitle =
    loginMode === 'user'
      ? `Portal ${profileLabel}`
      : isSetupFlow
        ? 'Buat Admin Awal'
        : 'Login Admin';

  const cardDescription =
    loginMode === 'user'
      ? devMode
        ? 'Masuk dengan ID Anggota + PIN (mis. EMP-002 / 2222) atau akun demo user1 / user1234.'
        : 'Masuk menggunakan ID Anggota atau username serta PIN / password Anda.'
      : isSetupFlow
        ? 'Atur username dan password awal (min. 8 karakter).'
        : 'Masuk menggunakan akun administrator Anda.';

  const splashTitle = orgName || draftTheme.orgTitle || 'Open Attendance';

  return (
    <div className="min-h-screen bg-[var(--color-surface)] text-[var(--color-text)] overflow-x-hidden">
      <AnimatePresence mode="wait">
        {showSplash ? (
          <motion.div
            key="splash"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.45, ease: 'easeOut' }}
            onClick={dismissSplash}
            className="min-h-screen flex flex-col items-center justify-center p-6 select-none cursor-pointer"
            role="status"
            aria-label={splashTitle}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-col items-center gap-4"
            >
              <div className="w-16 h-16 overflow-hidden flex items-center justify-center border border-[var(--color-border-strong)] rounded-[var(--radius-lg)] bg-[var(--color-bg)] font-mono text-xl font-bold tracking-tight text-[var(--color-text)] shadow-sm">
                {orgLogo ? (
                  <img
                    src={orgLogo}
                    alt={splashTitle}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  'OA'
                )}
              </div>
              <motion.h1
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.18, duration: 0.45, ease: 'easeOut' }}
                className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--color-text)]"
              >
                {splashTitle}
              </motion.h1>
            </motion.div>
          </motion.div>
        ) : (
          <motion.div
            key="login"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
            className="min-h-screen flex flex-col p-6"
          >
            {/* Header: Left = Highlighted Clock + Date sub-label | Right = Lock Icon + Install Icon */}
            <header className="max-w-md w-full mx-auto flex items-center justify-between gap-4">
              <LiveClock variant="header" />
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowLockInfo(true)}
                  title="Perangkat dikunci otomatis ke akun pertama yang login di browser ini"
                  aria-label="Informasi kunci perangkat"
                  className="w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
                >
                  <Lock className="w-4 h-4" aria-hidden="true" />
                </button>
                <PWAInstallButton iconOnlyTutorial />
              </div>
            </header>

            {/* Center Login Stack */}
            <div className="w-full max-w-md mx-auto my-auto py-8 space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]">
                <button
                  type="button"
                  onClick={() => switchMode('admin')}
                  className={`py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                    loginMode === 'admin'
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  Admin
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('user')}
                  className={`py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                    loginMode === 'user'
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {profileLabel}
                </button>
              </div>

              <Card title={cardTitle} description={cardDescription}>
                <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-left">
                  {loginMode === 'admin' ? (
                    <>
                      <Input
                        label="Username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={devMode ? 'admin' : 'Masukkan username'}
                        autoComplete="username"
                        required
                      />
                      <Input
                        label="Password"
                        type={showAdminPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isSetupFlow ? 'Minimal 8 karakter' : 'Masukkan password'}
                        autoComplete={isSetupFlow ? 'new-password' : 'current-password'}
                        error={formError || undefined}
                        required
                        rightSlot={
                          <button
                            type="button"
                            onClick={() => setShowAdminPassword((v) => !v)}
                            aria-label={showAdminPassword ? 'Sembunyikan password' : 'Lihat password'}
                            title={showAdminPassword ? 'Sembunyikan password' : 'Lihat password'}
                            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
                          >
                            {showAdminPassword ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        }
                      />
                      <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text-muted)] select-none cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rememberAdmin}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setRememberAdmin(checked);
                            if (!checked) writeStorage(STORAGE_REMEMBER_ADMIN, null);
                          }}
                          className="w-4 h-4 rounded border-[var(--color-border-strong)] accent-[var(--color-accent)] cursor-pointer"
                        />
                        <span>Ingat saya</span>
                      </label>
                    </>
                  ) : (
                    <>
                      <Input
                        label="ID Anggota / Username"
                        value={userIdentifier}
                        onChange={(e) => setUserIdentifier(e.target.value)}
                        placeholder={devMode ? 'EMP-002 atau user1' : 'ID Anggota atau username'}
                        autoComplete="username"
                        required
                      />
                      <Input
                        label="PIN (4 Digit) / Password"
                        type={showUserSecret ? 'text' : 'password'}
                        value={userSecret}
                        onChange={(e) => setUserSecret(e.target.value)}
                        placeholder={
                          devMode ? 'PIN 4 digit atau password (mis. user1234)' : 'Masukkan PIN atau password'
                        }
                        autoComplete="current-password"
                        error={formError || undefined}
                        required
                        rightSlot={
                          <button
                            type="button"
                            onClick={() => setShowUserSecret((v) => !v)}
                            aria-label={showUserSecret ? 'Sembunyikan password' : 'Lihat password'}
                            title={showUserSecret ? 'Sembunyikan password' : 'Lihat password'}
                            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
                          >
                            {showUserSecret ? (
                              <EyeOff className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            )}
                          </button>
                        }
                      />
                      <label className="inline-flex items-center gap-2 text-xs text-[var(--color-text-muted)] select-none cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rememberUser}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setRememberUser(checked);
                            if (!checked) writeStorage(STORAGE_REMEMBER_USER, null);
                          }}
                          className="w-4 h-4 rounded border-[var(--color-border-strong)] accent-[var(--color-accent)] cursor-pointer"
                        />
                        <span>Ingat saya</span>
                      </label>
                    </>
                  )}

                  <div className="pt-1">
                    <Button type="submit" size="lg" loading={submitting} className="w-full">
                      {loginMode === 'user' ? (
                        <>
                          <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Masuk Portal {profileLabel}
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                          {isSetupFlow ? 'Buat & Masuk' : 'Masuk'}
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </Card>

              {/* Mode Development Switch */}
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[var(--radius-md)] bg-[var(--color-bg)] border border-[var(--color-border)]">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--color-text)]">Mode Development</p>
                  <p className="text-[11px] text-[var(--color-text-subtle)] truncate">
                    {devMode
                      ? 'Aktif — buat admin awal & petunjuk akun demo tersedia'
                      : 'Nonaktif — tampilan login standar'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={devMode}
                  aria-label="Aktifkan atau nonaktifkan Mode Development"
                  onClick={toggleDevMode}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    devMode
                      ? 'bg-[var(--color-accent)] border-[var(--color-accent)]'
                      : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-xs transition-transform ${
                      devMode
                        ? 'translate-x-[17px] bg-[var(--color-accent-text)]'
                        : 'translate-x-[2px] bg-white dark:bg-slate-300'
                    }`}
                  />
                </button>
              </div>
            </div>

            <Modal
              open={showLockInfo}
              variant="info"
              onClose={() => setShowLockInfo(false)}
              title="Kunci Perangkat Otomatis"
              description="Keamanan perangkat untuk akses Portal Karyawan."
              footer={
                <Button size="sm" onClick={() => setShowLockInfo(false)}>
                  Mengerti
                </Button>
              }
            >
              <div className="space-y-2 text-xs text-[var(--color-text-muted)] text-left leading-relaxed">
                <p>
                  Perangkat ini akan dikunci otomatis ke akun {profileLabel.toLowerCase()} pertama
                  yang berhasil login pada browser ini untuk mencegah titip absen.
                </p>
                <p className="text-[var(--color-text-subtle)]">
                  Perangkat terdeteksi: <span className="font-medium text-[var(--color-text)]">{getDeviceLabel()}</span>
                </p>
              </div>
            </Modal>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
