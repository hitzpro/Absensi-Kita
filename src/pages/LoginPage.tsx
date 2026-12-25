import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, ShieldAlert, Smartphone } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { SegmentedSwitch } from '../components/ui/SegmentedSwitch';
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
  mustChangeCredentials?: boolean;
}

export interface LoginPageProps {
  mode: 'admin' | 'user';
  needsSetup: boolean;
  showDefaultAdminHint: boolean;
  portalProfileType: UserProfileType;
  aslabMode: boolean;
  onAslabModeChange: (enabled: boolean) => void;
  onSuccess: (admin: AdminUser) => void;
  onUserWireframeLogin: () => void;
}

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
  mode,
  needsSetup,
  showDefaultAdminHint,
  portalProfileType,
  aslabMode,
  onAslabModeChange,
  onSuccess,
  onUserWireframeLogin,
}: LoginPageProps) {
  const { draftTheme, orgName, orgLogo } = useTheme();
  const { pushToast } = useToast();

  const [showSplash, setShowSplash] = useState<boolean>(() => !hasPlayedSplash);

  const [username, setUsername] = useState<string>(() => {
    const remembered = readStorage(STORAGE_REMEMBER_ADMIN);
    return remembered || '';
  });
  const [password, setPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [rememberAdmin, setRememberAdmin] = useState<boolean>(() =>
    Boolean(readStorage(STORAGE_REMEMBER_ADMIN))
  );

  const [userIdentifier, setUserIdentifier] = useState<string>(() => {
    const remembered = readStorage(STORAGE_REMEMBER_USER);
    return remembered || '';
  });
  const [userSecret, setUserSecret] = useState('');
  const [showUserSecret, setShowUserSecret] = useState(false);
  const [rememberUser, setRememberUser] = useState<boolean>(() =>
    Boolean(readStorage(STORAGE_REMEMBER_USER))
  );

  // Reset password / device state (user mode)
  const [showResetForm, setShowResetForm] = useState(false);
  const [resetMode, setResetMode] = useState<'password' | 'device'>('password');
  const [resetName, setResetName] = useState('');
  const [resetPhone, setResetPhone] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitted, setResetSubmitted] = useState(false);

  // Reset device flow state
  const [deviceIdentifier, setDeviceIdentifier] = useState('');
  const [devicePassword, setDevicePassword] = useState('');
  const [showDevicePassword, setShowDevicePassword] = useState(false);
  const [deviceChecking, setDeviceChecking] = useState(false);
  const [deviceResetting, setDeviceResetting] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<{
    memberId: number;
    memberName: string;
    username: string;
    code: string;
    isLocked: boolean;
    boundDeviceLabel: string;
    boundAtLabel: string | null;
    autoResetUsed: number;
    autoResetRemaining: number;
    autoResetQuota: number;
  } | null>(null);
  const [deviceResetResult, setDeviceResetResult] = useState<{
    memberName: string;
    previousDeviceLabel: string;
    autoResetRemaining: number;
    autoResetQuota: number;
    dateLabel: string;
    timeLabel: string;
  } | null>(null);
  const [deviceManualPhone, setDeviceManualPhone] = useState('');
  const [deviceManualSubmitting, setDeviceManualSubmitting] = useState(false);
  const [deviceManualSubmitted, setDeviceManualSubmitted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setFormError(null);
    setShowResetForm(false);
    setResetMode('password');
    setResetError(null);
    setResetSubmitted(false);
    setDeviceError(null);
    setDeviceStatus(null);
    setDeviceResetResult(null);
    setDeviceManualSubmitted(false);
  }, [mode]);

  useEffect(() => {
    if (!showSplash) return;
    const timer = window.setTimeout(() => {
      hasPlayedSplash = true;
      setShowSplash(false);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [showSplash]);

  const dismissSplash = () => {
    hasPlayedSplash = true;
    setShowSplash(false);
  };

  const toggleAslabMode = () => {
    const next = !aslabMode;
    setFormError(null);
    onAslabModeChange(next);
  };

  const openResetForm = () => {
    setFormError(null);
    setResetMode('password');
    setResetError(null);
    setResetSubmitted(false);
    setDeviceError(null);
    setDeviceStatus(null);
    setDeviceResetResult(null);
    setDeviceManualSubmitted(false);
    setShowResetForm(true);
  };

  const closeResetForm = () => {
    setResetError(null);
    setResetSubmitted(false);
    setResetName('');
    setResetPhone('');
    setDeviceIdentifier('');
    setDevicePassword('');
    setDeviceError(null);
    setDeviceStatus(null);
    setDeviceResetResult(null);
    setDeviceManualPhone('');
    setDeviceManualSubmitted(false);
    setResetMode('password');
    setShowResetForm(false);
  };

  const handleResetModeChange = (next: 'password' | 'device') => {
    setResetMode(next);
    setResetError(null);
    setDeviceError(null);
  };

  const handleResetRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setResetError(null);

    const cleanName = resetName.trim();
    const cleanPhone = resetPhone.trim();
    const phoneDigits = cleanPhone.replace(/\D+/g, '');

    if (cleanName.length < 2) {
      const msg = 'Nama minimal 2 karakter.';
      setResetError(msg);
      pushToast({ type: 'warning', title: 'Permintaan ditolak', message: msg });
      return;
    }
    if (phoneDigits.length < 8 || phoneDigits.length > 15) {
      const msg = 'Masukkan nomor telepon yang valid (8–15 digit angka).';
      setResetError(msg);
      pushToast({ type: 'warning', title: 'Permintaan ditolak', message: msg });
      return;
    }

    setResetSubmitting(true);
    try {
      await apiRequest<{ submitted: boolean }>('/aslab/password-reset-requests', {
        method: 'POST',
        authScope: 'none',
        body: {
          name: cleanName,
          phone: cleanPhone,
          type: 'password',
        },
      });
      setResetSubmitted(true);
      pushToast({
        type: 'success',
        title: 'Permintaan terkirim',
        message: 'Permintaan reset password telah dikirim ke Admin.',
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Gagal mengirim permintaan reset password. Coba lagi.';
      setResetError(msg);
      pushToast({
        type: err instanceof ApiError && err.status === 429 ? 'warning' : 'error',
        title: 'Permintaan gagal',
        message: msg,
      });
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleCheckDeviceStatus = async (e: FormEvent) => {
    e.preventDefault();
    setDeviceError(null);
    const cleanName = deviceIdentifier.trim();
    if (cleanName.length < 2 || !devicePassword) {
      const msg = 'Nama / username dan password wajib diisi.';
      setDeviceError(msg);
      pushToast({ type: 'warning', title: 'Input belum lengkap', message: msg });
      return;
    }

    setDeviceChecking(true);
    try {
      const res = await apiRequest<{
        memberId: number;
        memberName: string;
        username: string;
        code: string;
        isLocked: boolean;
        boundDeviceLabel: string;
        boundAtLabel: string | null;
        autoResetUsed: number;
        autoResetRemaining: number;
        autoResetQuota: number;
      }>('/aslab/device-reset/check', {
        method: 'POST',
        authScope: 'none',
        body: {
          name: cleanName,
          password: devicePassword,
        },
      });
      setDeviceStatus(res.data);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Gagal memverifikasi akun. Periksa kembali nama dan password.';
      setDeviceError(msg);
      pushToast({
        type: err instanceof ApiError && (err.status === 429 || err.status === 401) ? 'warning' : 'error',
        title: 'Verifikasi gagal',
        message: msg,
      });
    } finally {
      setDeviceChecking(false);
    }
  };

  const handleExecuteAutoDeviceReset = async () => {
    if (!deviceStatus) return;
    setDeviceError(null);
    setDeviceResetting(true);
    try {
      const res = await apiRequest<{
        memberName: string;
        username: string;
        previousDeviceLabel: string;
        autoResetRemaining: number;
        autoResetQuota: number;
        log: { dateLabel: string; timeLabel: string };
      }>('/aslab/device-reset/auto', {
        method: 'POST',
        authScope: 'none',
        body: {
          name: deviceIdentifier.trim(),
          password: devicePassword,
        },
      });
      setDeviceResetResult({
        memberName: res.data.memberName,
        previousDeviceLabel: res.data.previousDeviceLabel,
        autoResetRemaining: res.data.autoResetRemaining,
        autoResetQuota: res.data.autoResetQuota,
        dateLabel: res.data.log.dateLabel,
        timeLabel: res.data.log.timeLabel,
      });
      setDevicePassword('');
      pushToast({
        type: 'success',
        title: 'Device berhasil direset',
        message: `Sisa kesempatan reset otomatis: ${res.data.autoResetRemaining}/${res.data.autoResetQuota}.`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Gagal mereset perangkat. Silakan coba lagi.';
      setDeviceError(msg);
      pushToast({
        type: err instanceof ApiError && (err.status === 403 || err.status === 429) ? 'warning' : 'error',
        title: 'Reset gagal',
        message: msg,
      });
      if (err instanceof ApiError && err.code === 'QUOTA_EXCEEDED') {
        setDeviceStatus((prev) => (prev ? { ...prev, autoResetRemaining: 0 } : prev));
      }
    } finally {
      setDeviceResetting(false);
    }
  };

  const handleManualDeviceRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!deviceStatus) return;
    setDeviceError(null);
    const cleanPhone = deviceManualPhone.trim();
    const digits = cleanPhone.replace(/\D+/g, '');
    if (digits.length < 8 || digits.length > 15) {
      const msg = 'Masukkan nomor telepon yang valid (8–15 digit angka).';
      setDeviceError(msg);
      pushToast({ type: 'warning', title: 'Permintaan ditolak', message: msg });
      return;
    }

    setDeviceManualSubmitting(true);
    try {
      await apiRequest<{ submitted: boolean }>('/aslab/device-reset/request', {
        method: 'POST',
        authScope: 'none',
        body: {
          name: deviceStatus.memberName,
          phone: cleanPhone,
          previousDeviceLabel: deviceStatus.boundDeviceLabel || null,
        },
      });
      setDeviceManualSubmitted(true);
      setDevicePassword('');
      pushToast({
        type: 'success',
        title: 'Permintaan terkirim',
        message: 'Permintaan reset device telah dikirim ke Admin.',
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Gagal mengirim permintaan reset device.';
      setDeviceError(msg);
      pushToast({
        type: err instanceof ApiError && err.status === 429 ? 'warning' : 'error',
        title: 'Permintaan gagal',
        message: msg,
      });
    } finally {
      setDeviceManualSubmitting(false);
    }
  };

  const isSetupFlow = needsSetup;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    if (mode === 'user') {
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
          err instanceof ApiError
            ? err.message
            : aslabMode
              ? 'Username atau password salah.'
              : 'ID Anggota / Username atau PIN / Password salah.';
        setFormError(msg);
        pushToast({
          type: err instanceof ApiError && (err.status === 429 || err.status === 403) ? 'warning' : 'error',
          title: err instanceof ApiError && err.status === 403 ? 'Perangkat Terkunci' : 'Login gagal',
          message: msg,
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    try {
      const trimmedUsername = username.trim();
      const deviceId = getOrCreateDeviceId();
      const endpoint = isSetupFlow ? '/auth/setup' : '/auth/login';
      const res = await apiRequest<{ token: string; admin: AdminUser }>(endpoint, {
        method: 'POST',
        authScope: 'none',
        body: { username: trimmedUsername, password, deviceId },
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
      const isLocked = err instanceof ApiError && err.status === 403;
      pushToast({
        type: err instanceof ApiError && (err.status === 429 || err.status === 403) ? 'warning' : 'error',
        title: isLocked ? 'Akun Admin Terkunci' : isSetupFlow ? 'Gagal membuat admin' : 'Login gagal',
        message: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const profileLabel = PORTAL_PROFILE_LABELS[portalProfileType];

  const cardTitle =
    mode === 'user'
      ? showResetForm
        ? resetMode === 'device'
          ? 'Reset Device'
          : 'Reset Password'
        : aslabMode
          ? 'Login Asisten'
          : `Portal ${profileLabel}`
      : isSetupFlow
        ? 'Buat Admin Awal'
        : 'Login Admin';

  const cardDescription =
    mode === 'user'
      ? showResetForm
        ? resetMode === 'device'
          ? 'Verifikasi akun untuk melihat perangkat terkunci. Tersedia 3x reset otomatis, selebihnya melalui persetujuan Admin.'
          : 'Masukkan nama lengkap dan nomor telepon aktif untuk mengajukan reset password ke Admin.'
        : aslabMode
          ? 'Masuk menggunakan username dan password yang terdaftar.'
          : 'Masuk menggunakan ID Anggota atau username yang terdaftar.'
      : isSetupFlow
        ? 'Atur username dan password awal (min. 8 karakter).'
        : showDefaultAdminHint
          ? 'Masuk menggunakan akun administrator (default: admin / admin1234).'
          : 'Masuk menggunakan akun administrator.';

  const splashTitle = orgName || draftTheme.orgTitle || 'Open Attendance';

  return (
    <div className="min-h-screen login-textured-bg text-[var(--color-text)] overflow-x-hidden">
      <AnimatePresence mode="wait">
        {showSplash ? (
          <motion.div
            key="splash"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.02 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            onClick={dismissSplash}
            className="min-h-screen flex flex-col items-center justify-center p-6 select-none cursor-pointer"
            role="status"
            aria-label={splashTitle}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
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
                transition={{ delay: 0.12, duration: 0.35, ease: 'easeOut' }}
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
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="min-h-screen flex items-center justify-center p-4 sm:p-6"
          >
            <div className="w-full max-w-[420px] space-y-3.5">
              {/* Single Clean Centered Login Card — curved archive folder top shape */}
              <div className="relative shadow-[0_14px_40px_-24px_rgba(26,29,70,0.22)] rounded-[22px]">
                {/* Curved folder notch cap (fixed height so curves stay crisp across all form heights) */}
                <svg
                  viewBox="0 0 420 34"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                  className="block w-full h-[34px] -mb-[1px] pointer-events-none"
                >
                  {/* Subtle recessed back tab silhouette */}
                  <path
                    d="M 16 24 C 16 14 24 6 34 6 L 396 6 C 408 6 418 15 418 26 L 418 34 L 16 34 Z"
                    className="fill-[#e0d6ca] dark:fill-[#222850] transition-colors duration-200"
                  />
                  {/* Main curved front folder top joining seamlessly into card body */}
                  <path
                    d="M 0.6 34 L 0.6 18 C 0.6 8.4 8.4 0.6 18 0.6 L 136 0.6 C 170 0.6 186 20 222 20 L 402 20 C 411.6 20 419.4 27.8 419.4 34"
                    className="fill-[var(--color-surface-elevated)] stroke-[var(--color-border)] transition-colors duration-200"
                    strokeWidth="1.2"
                  />
                </svg>

                <section className="rounded-b-[22px] bg-[var(--color-surface-elevated)] border-x border-b border-[var(--color-border)] px-6 sm:px-7 pt-3 pb-6 sm:pb-7">
                  <div className="flex flex-col items-center text-center mb-6">
                    <h1 className="text-xl font-bold tracking-tight text-[var(--color-text)] text-balance">
                      {cardTitle}
                    </h1>
                  <p className="mt-1.5 text-xs sm:text-[13px] text-[var(--color-text-muted)] leading-relaxed max-w-xs">
                    {cardDescription}
                  </p>
                </div>

                {mode === 'user' && showResetForm ? (
                  <div className="space-y-4">
                    <div className="flex justify-center">
                      <SegmentedSwitch<'password' | 'device'>
                        ariaLabel="Pilih jenis reset"
                        value={resetMode}
                        onChange={handleResetModeChange}
                        className="w-full justify-center [&>button]:flex-1 [&>button]:justify-center"
                        options={[
                          { id: 'password', label: 'Reset Password' },
                          { id: 'device', label: 'Reset Device' },
                        ]}
                      />
                    </div>

                    <div key={resetMode} className="oa-tab-panel">
                      {resetMode === 'password' ? (
                        resetSubmitted ? (
                          <div className="space-y-4 text-center">
                            <div className="rounded-[var(--radius-md)] border border-emerald-200 bg-emerald-50/70 px-4 py-4 text-left space-y-1.5">
                              <p className="text-sm font-semibold text-emerald-900">
                                Permintaan berhasil dikirim
                              </p>
                              <p className="text-xs text-emerald-800 leading-relaxed">
                                Permintaan reset password atas nama <span className="font-semibold">{resetName.trim()}</span> sudah masuk ke notifikasi Admin. Tunggu Admin mengirimkan password baru ke nomor <span className="font-mono font-medium">{resetPhone.trim()}</span>.
                              </p>
                            </div>
                            <Button type="button" size="lg" onClick={closeResetForm} className="w-full">
                              Kembali ke Login
                            </Button>
                          </div>
                        ) : (
                          <form onSubmit={(e) => void handleResetRequestSubmit(e)} className="space-y-4 text-left">
                            <Input
                              label="Nama"
                              value={resetName}
                              onChange={(e) => setResetName(e.target.value)}
                              placeholder="Masukkan nama lengkap"
                              autoComplete="name"
                              required
                            />
                            <Input
                              label="Nomor Telepon"
                              type="tel"
                              inputMode="tel"
                              value={resetPhone}
                              onChange={(e) => setResetPhone(e.target.value)}
                              placeholder="Contoh: 081234567890"
                              autoComplete="tel"
                              error={resetError || undefined}
                              required
                            />
                            <div className="pt-1 space-y-2">
                              <Button type="submit" size="lg" loading={resetSubmitting} className="w-full">
                                Kirim Permintaan
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="md"
                                onClick={closeResetForm}
                                disabled={resetSubmitting}
                                className="w-full"
                              >
                                Kembali ke Login
                              </Button>
                            </div>
                          </form>
                        )
                      ) : deviceResetResult ? (
                        <div className="space-y-4 text-left">
                          <div className="rounded-[var(--radius-md)] border border-emerald-200 bg-emerald-50/70 px-4 py-4 space-y-2">
                            <div className="flex items-start gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                              <div className="space-y-1">
                                <p className="text-sm font-semibold text-emerald-900">
                                  Perangkat berhasil direset
                                </p>
                                <p className="text-xs text-emerald-800 leading-relaxed">
                                  Kunci perangkat <span className="font-semibold">{deviceResetResult.previousDeviceLabel}</span> pada akun <span className="font-semibold">{deviceResetResult.memberName}</span> sudah dibuka. Silakan login kembali di perangkat ini.
                                </p>
                              </div>
                            </div>
                            <div className="pt-2 border-t border-emerald-200/80 flex items-center justify-between gap-2 text-[11px] text-emerald-800">
                              <span>
                                Tercatat: {deviceResetResult.dateLabel} · {deviceResetResult.timeLabel}
                              </span>
                              <span className="font-semibold tabular-nums">
                                Sisa {deviceResetResult.autoResetRemaining}/{deviceResetResult.autoResetQuota}
                              </span>
                            </div>
                          </div>
                          <Button type="button" size="lg" onClick={closeResetForm} className="w-full">
                            Kembali ke Login
                          </Button>
                        </div>
                      ) : deviceManualSubmitted && deviceStatus ? (
                        <div className="space-y-4 text-left">
                          <div className="rounded-[var(--radius-md)] border border-emerald-200 bg-emerald-50/70 px-4 py-4 space-y-1.5">
                            <p className="text-sm font-semibold text-emerald-900">
                              Permintaan reset device terkirim
                            </p>
                            <p className="text-xs text-emerald-800 leading-relaxed">
                              Permintaan reset perangkat untuk <span className="font-semibold">{deviceStatus.memberName}</span> sudah masuk ke notifikasi Admin. Setelah disetujui, kamu dapat login di perangkat baru.
                            </p>
                          </div>
                          <Button type="button" size="lg" onClick={closeResetForm} className="w-full">
                            Kembali ke Login
                          </Button>
                        </div>
                      ) : deviceStatus ? (
                        <div className="space-y-4 text-left">
                          <div className="rounded-[var(--radius-md)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[var(--color-text)] truncate">
                                  {deviceStatus.memberName}
                                </p>
                                <p className="text-[11px] font-mono text-[var(--color-text-muted)]">
                                  @{deviceStatus.username}
                                </p>
                              </div>
                              <Badge
                                variant={deviceStatus.autoResetRemaining > 0 ? 'neutral' : 'warning'}
                                label={`Sisa ${deviceStatus.autoResetRemaining}/${deviceStatus.autoResetQuota}`}
                              />
                            </div>

                            <div className="rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2.5 flex items-start gap-2.5">
                              <Smartphone className="w-4 h-4 text-[var(--color-text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-[11px] text-[var(--color-text-subtle)]">
                                  Perangkat terkunci saat ini
                                </p>
                                <p className="text-xs font-semibold text-[var(--color-text)] break-words">
                                  {deviceStatus.isLocked
                                    ? deviceStatus.boundDeviceLabel || 'Perangkat Terdaftar'
                                    : 'Belum terkunci pada perangkat mana pun'}
                                </p>
                                {deviceStatus.boundAtLabel && (
                                  <p className="text-[11px] text-[var(--color-text-muted)]">
                                    Dikunci: {deviceStatus.boundAtLabel}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>

                          {deviceStatus.autoResetRemaining > 0 ? (
                            <div className="space-y-2.5">
                              {deviceError && (
                                <p className="text-xs text-[var(--color-danger)]">{deviceError}</p>
                              )}
                              <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                                Reset otomatis tersisa <span className="font-semibold text-[var(--color-text)]">{deviceStatus.autoResetRemaining} kali</span> dari {deviceStatus.autoResetQuota}. Setiap reset otomatis tetap tercatat di log Admin.
                              </p>
                              <Button
                                type="button"
                                size="lg"
                                loading={deviceResetting}
                                onClick={() => void handleExecuteAutoDeviceReset()}
                                className="w-full"
                              >
                                Reset Device Sekarang
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="md"
                                disabled={deviceResetting}
                                onClick={() => {
                                  setDeviceStatus(null);
                                  setDeviceError(null);
                                }}
                                className="w-full"
                              >
                                Ganti Akun
                              </Button>
                            </div>
                          ) : (
                            <form
                              onSubmit={(e) => void handleManualDeviceRequestSubmit(e)}
                              className="space-y-3"
                            >
                              <div className="rounded-[var(--radius-md)] border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 flex items-start gap-2">
                                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                                <p className="text-xs text-amber-900 leading-relaxed">
                                  Kuota reset otomatis ({deviceStatus.autoResetQuota}/{deviceStatus.autoResetQuota}) sudah habis. Kirim permintaan agar Admin menyetujui reset perangkatmu.
                                </p>
                              </div>
                              <Input
                                label="Nomor Telepon Aktif"
                                type="tel"
                                inputMode="tel"
                                value={deviceManualPhone}
                                onChange={(e) => setDeviceManualPhone(e.target.value)}
                                placeholder="Contoh: 081234567890"
                                autoComplete="tel"
                                error={deviceError || undefined}
                                required
                              />
                              <Button
                                type="submit"
                                size="lg"
                                loading={deviceManualSubmitting}
                                className="w-full"
                              >
                                Kirim Permintaan ke Admin
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="md"
                                disabled={deviceManualSubmitting}
                                onClick={() => {
                                  setDeviceStatus(null);
                                  setDeviceError(null);
                                }}
                                className="w-full"
                              >
                                Ganti Akun
                              </Button>
                            </form>
                          )}
                        </div>
                      ) : (
                        <form onSubmit={(e) => void handleCheckDeviceStatus(e)} className="space-y-4 text-left">
                          <Input
                            label="Nama / Username"
                            value={deviceIdentifier}
                            onChange={(e) => setDeviceIdentifier(e.target.value)}
                            placeholder="Masukkan nama atau username"
                            autoComplete="username"
                            required
                          />
                          <Input
                            label="Password"
                            type={showDevicePassword ? 'text' : 'password'}
                            value={devicePassword}
                            onChange={(e) => setDevicePassword(e.target.value)}
                            placeholder="Masukkan password akun"
                            autoComplete="current-password"
                            error={deviceError || undefined}
                            required
                            rightSlot={
                              <button
                                type="button"
                                onClick={() => setShowDevicePassword((v) => !v)}
                                aria-label={showDevicePassword ? 'Sembunyikan password' : 'Lihat password'}
                                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
                              >
                                {showDevicePassword ? (
                                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-4 h-4" aria-hidden="true" />
                                )}
                              </button>
                            }
                          />
                          <div className="pt-1 space-y-2">
                            <Button type="submit" size="lg" loading={deviceChecking} className="w-full">
                              Cek Status Perangkat
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="md"
                              onClick={closeResetForm}
                              disabled={deviceChecking}
                              className="w-full"
                            >
                              Kembali ke Login
                            </Button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-left">
                    {mode === 'admin' ? (
                      <>
                        <Input
                          label="Username"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="Masukkan username"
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
                          label={aslabMode ? 'Username' : 'ID Anggota / Username'}
                          value={userIdentifier}
                          onChange={(e) => setUserIdentifier(e.target.value)}
                          placeholder={
                            aslabMode ? 'Masukkan username' : 'ID Anggota atau username'
                          }
                          autoComplete="username"
                          required
                        />
                        <Input
                          label={aslabMode ? 'Password' : 'PIN (4 Digit) / Password'}
                          type={showUserSecret ? 'text' : 'password'}
                          value={userSecret}
                          onChange={(e) => setUserSecret(e.target.value)}
                          placeholder={
                            aslabMode ? 'Masukkan password' : 'Masukkan PIN atau password'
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
                        <div className="flex items-center justify-between gap-2">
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
                          <button
                            type="button"
                            onClick={openResetForm}
                            className="text-xs font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
                          >
                            Reset Password / Device
                          </button>
                        </div>
                      </>
                    )}

                    <div className="pt-1">
                      <Button type="submit" size="lg" loading={submitting} className="w-full">
                        {mode === 'user'
                          ? 'Masuk'
                          : isSetupFlow
                            ? 'Buat & Masuk'
                            : 'Masuk'}
                      </Button>
                    </div>
                  </form>
                )}

                {/* Mode Aslab Switch — strictly on Admin Login (/login-admin) ONLY */}
                {mode === 'admin' && (
                  <div className="mt-5 pt-4 border-t border-[var(--color-border)] flex items-center justify-between gap-3">
                    <div className="min-w-0 text-left">
                      <p className="text-xs font-medium text-[var(--color-text)]">Mode Aslab</p>
                      <p className="text-[11px] text-[var(--color-text-subtle)]">
                        Aktifkan tema &amp; alur khusus asisten lab
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={aslabMode}
                      aria-label="Aktifkan atau nonaktifkan Mode Aslab"
                      onClick={toggleAslabMode}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                        aslabMode
                          ? 'bg-[var(--color-accent)] border-[var(--color-accent)]'
                          : 'bg-[var(--color-surface-muted)] border-[var(--color-border-strong)]/40'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-xs transition-transform ${
                          aslabMode
                            ? 'translate-x-[17px] bg-[var(--color-accent-text)]'
                            : 'translate-x-[2px] bg-white'
                        }`}
                      />
                    </button>
                  </div>
                )}
              </section>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

