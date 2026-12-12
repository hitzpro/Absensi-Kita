import { useState, type FormEvent } from 'react';
import { Lock, Monitor, ShieldCheck, UserCheck } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { LiveClock } from '../components/ui/LiveClock';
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
  onOpenKioskPreview: () => void;
}

export function LoginPage({
  needsSetup,
  portalProfileType,
  initialMode = 'admin',
  onModeSwitch,
  onSuccess,
  onUserWireframeLogin,
  onOpenKioskPreview,
}: LoginPageProps) {
  const { draftTheme } = useTheme();
  const { pushToast } = useToast();

  const [loginMode, setLoginMode] = useState<'admin' | 'user'>(initialMode);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [userIdentifier, setUserIdentifier] = useState('user1');
  const [userSecret, setUserSecret] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const switchMode = (mode: 'admin' | 'user') => {
    setLoginMode(mode);
    setFormError(null);
    onModeSwitch?.(mode);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmitting(true);

    if (loginMode === 'user') {
      try {
        const deviceId = getOrCreateDeviceId();
        const deviceLabel = getDeviceLabel();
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
            identifier: userIdentifier.trim(),
            secret: userSecret,
            deviceId,
            deviceLabel,
          },
        });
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
      const endpoint = needsSetup ? '/auth/setup' : '/auth/login';
      const res = await apiRequest<{ token: string; admin: AdminUser }>(endpoint, {
        method: 'POST',
        authScope: 'none',
        body: { username, password },
      });
      setSessionToken(res.data.token);
      setPassword('');
      pushToast({
        type: 'success',
        title: needsSetup ? 'Akun admin awal aktif' : 'Login berhasil',
        message: `Selamat datang di panel admin, ${res.data.admin.username}.`,
      });
      onSuccess(res.data.admin);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Gagal menghubungi server autentikasi.';
      setFormError(msg);
      pushToast({
        type: err instanceof ApiError && err.status === 429 ? 'warning' : 'error',
        title: needsSetup ? 'Gagal membuat admin' : 'Login gagal',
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
      : needsSetup
        ? 'Buat Admin Awal'
        : 'Login Admin';

  const cardDescription =
    loginMode === 'user'
      ? 'Masuk dengan ID Anggota + PIN (mis. EMP-002 / 2222) atau akun demo user1 / user1234.'
      : needsSetup
        ? 'Atur username dan password awal (min. 8 karakter).'
        : undefined;

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[var(--color-surface)] text-[var(--color-text)] p-6">
      <div className="max-w-md w-full mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {draftTheme.showOrgLogo && (
            <div className="w-9 h-9 flex items-center justify-center border border-[var(--color-border-strong)] rounded-[var(--radius-md)] bg-[var(--color-bg)] font-mono text-xs font-bold">
              OA
            </div>
          )}
          <div>
            <p className="text-sm font-semibold text-[var(--color-text)]">{draftTheme.orgTitle}</p>
            <p className="text-xs text-[var(--color-text-subtle)]">{draftTheme.orgSubtitle}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {loginMode === 'user' && <PWAInstallButton compact />}
          <LiveClock compact />
        </div>
      </div>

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
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {loginMode === 'admin' ? (
              <>
                <Input
                  label="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  autoComplete="username"
                  required
                />
                <Input
                  label="Password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsSetup ? 'Minimal 8 karakter' : 'Password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  error={formError || undefined}
                  required
                />
              </>
            ) : (
              <>
                <Input
                  label="ID Anggota / Username"
                  value={userIdentifier}
                  onChange={(e) => setUserIdentifier(e.target.value)}
                  placeholder="EMP-002 atau user1"
                  autoComplete="off"
                  required
                />
                <Input
                  label="PIN (4 Digit) / Password"
                  type="password"
                  value={userSecret}
                  onChange={(e) => setUserSecret(e.target.value)}
                  placeholder="PIN 4 digit atau password"
                  autoComplete="off"
                  error={formError || undefined}
                  required
                />
                <div className="flex items-center gap-2 px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--color-surface)] border border-[var(--color-border)] text-[11px] text-[var(--color-text-muted)]">
                  <Lock className="w-3.5 h-3.5 shrink-0 text-[var(--color-text-subtle)]" aria-hidden="true" />
                  <span>Perangkat dikunci otomatis ke akun pertama yang login di browser ini.</span>
                </div>
              </>
            )}

            <div className="pt-2 flex flex-col gap-2.5">
              <Button type="submit" size="lg" loading={submitting} className="w-full">
                {loginMode === 'user' ? (
                  <>
                    <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Masuk Portal {profileLabel}
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {needsSetup ? 'Buat & Masuk' : 'Masuk'}
                  </>
                )}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={onOpenKioskPreview}
                className="w-full"
              >
                <Monitor className="w-4 h-4 shrink-0" aria-hidden="true" />
                Pratinjau Kiosk
              </Button>
            </div>
          </form>
        </Card>
      </div>

      <p className="text-center text-xs text-[var(--color-text-subtle)]">
        Open Attendance
      </p>
    </div>
  );
}
