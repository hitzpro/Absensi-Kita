import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { AlertBanner } from '../components/ui/AlertBanner';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/ui/Toast';
import { apiRequest, ApiError, setSessionToken, type ApiCallMeta } from '../services/api';
import type { ErrorCodeType } from './ErrorPages';

interface HealthData {
  status: string;
  database: 'postgres' | 'sqlite';
  dbLatencyMs: number;
  migrationsApplied: string[];
  tables: Record<string, number>;
  organizationName: string;
  timezone: string;
  security: {
    passwordHashing: string;
    sessionAuth: string;
    pinStorageReady: string;
    rateLimitEnabled: boolean;
    trustProxyHops: number;
    configuredPepper: boolean;
  };
  serverTime: string;
}

interface AuthStatusData {
  needsSetup: boolean;
  authenticated: boolean;
  admin: { id: number; username: string } | null;
}

interface AuditLogItem {
  id: number;
  admin_id: number | null;
  action: string;
  target: string;
  created_at: string;
}

export interface FoundationPageProps {
  activeSection: 'overview' | 'security' | 'components' | 'errors';
  onPreviewError: (code: ErrorCodeType) => void;
  onTriggerCrash: () => void;
}

export function FoundationPage({
  activeSection,
  onPreviewError,
  onTriggerCrash,
}: FoundationPageProps) {
  const { pushToast } = useToast();

  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthMeta, setHealthMeta] = useState<ApiCallMeta | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [authStatus, setAuthStatus] = useState<AuthStatusData | null>(null);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  const [probeCount, setProbeCount] = useState(0);
  const [probePending, setProbePending] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const loadHealth = useCallback(async (showToastOnSuccess = false) => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await apiRequest<HealthData>('/health');
      setHealth(res.data);
      setHealthMeta(res.meta);
      if (showToastOnSuccess) {
        pushToast({
          type: 'success',
          title: 'Kesehatan sistem terverifikasi',
          message: `Basis data ${res.data.database.toUpperCase()} merespons dalam ${res.data.dbLatencyMs} ms.`,
        });
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memeriksa kesehatan server.';
      setHealthError(msg);
      pushToast({ type: 'error', title: 'Gagal memeriksa sistem', message: msg });
    } finally {
      setHealthLoading(false);
    }
  }, [pushToast]);

  const loadAuthStatus = useCallback(async () => {
    try {
      const res = await apiRequest<AuthStatusData>('/auth/status');
      setAuthStatus(res.data);
    } catch {
      // Handled by health banner
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await apiRequest<{ logs: AuditLogItem[] }>('/system/audit-logs');
      setAuditLogs(res.data.logs);
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast({ type: 'error', title: 'Gagal memuat log audit', message: err.message });
      }
    } finally {
      setAuditLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadHealth(false);
    void loadAuthStatus();
  }, [loadHealth, loadAuthStatus]);

  useEffect(() => {
    if (authStatus?.authenticated) {
      void loadAuditLogs();
    } else {
      setAuditLogs([]);
    }
  }, [authStatus?.authenticated, loadAuditLogs]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!authStatus) return;

    setAuthSubmitting(true);
    try {
      const endpoint = authStatus.needsSetup ? '/auth/setup' : '/auth/login';
      const res = await apiRequest<{ token: string; admin: { id: number; username: string } }>(
        endpoint,
        {
          method: 'POST',
          body: { username, password },
        }
      );
      setSessionToken(res.data.token);
      setPassword('');
      setAuthStatus({
        needsSetup: false,
        authenticated: true,
        admin: res.data.admin,
      });
      pushToast({
        type: 'success',
        title: authStatus.needsSetup ? 'Admin awal berhasil dibuat' : 'Login admin berhasil',
        message: `Masuk sebagai ${res.data.admin.username} (${res.meta.responseTimeHeader || `${res.meta.clientDurationMs}ms`}).`,
      });
      void loadHealth(false);
    } catch (err) {
      if (err instanceof ApiError) {
        pushToast({
          type: err.status === 429 ? 'warning' : 'error',
          title: err.status === 429 ? 'Batas percobaan tercapai' : 'Autentikasi gagal',
          message: err.message,
        });
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    } finally {
      setSessionToken(null);
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false, admin: null } : null
      );
      pushToast({ type: 'info', title: 'Sesi admin ditutup' });
    }
  };

  const handleRateLimitProbe = async () => {
    setProbePending(true);
    try {
      await apiRequest('/system/rate-probe');
      setProbeCount((c) => c + 1);
      pushToast({
        type: 'info',
        title: `Permintaan #${probeCount + 1} diterima`,
        message: 'Klik cepat hingga >5x dalam 20 detik untuk melihat proteksi 429.',
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        pushToast({
          type: 'warning',
          title: 'Rate Limit Aktif (HTTP 429)',
          message: err.message,
        });
      } else if (err instanceof ApiError) {
        pushToast({ type: 'error', title: 'Uji gagal', message: err.message });
      }
    } finally {
      setProbePending(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--color-text-subtle)]">
            Tahap 1 · Fondasi, Keamanan, Performa & Penanganan Error
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--color-text)]">
            {health?.organizationName || 'Open Attendance'}
          </h1>
        </div>

        <Button
          variant="outline"
          size="md"
          loading={healthLoading}
          onClick={() => void loadHealth(true)}
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Periksa Kesehatan
        </Button>
      </div>

      {healthError && (
        <AlertBanner
          variant="error"
          title="Basis data atau API mengalami gangguan"
          action={
            <Button variant="outline" size="sm" onClick={() => onPreviewError(503)}>
              Lihat Layar 503
            </Button>
          }
        >
          {healthError}
        </AlertBanner>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-lg)]">
          <p className="text-xs text-[var(--color-text-muted)]">Mesin Basis Data</p>
          <p className="mt-2 text-xl font-bold font-mono tabular-nums text-[var(--color-text)]">
            {health ? (health.database === 'postgres' ? 'PostgreSQL' : 'SQLite WAL') : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
            {health ? `${Object.keys(health.tables).length} tabel terpasang` : 'Memuat skema...'}
          </p>
        </div>

        <div className="p-5 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-lg)]">
          <p className="text-xs text-[var(--color-text-muted)]">Latensi Query DB</p>
          <p className="mt-2 text-xl font-bold font-mono tabular-nums text-[var(--color-text)]">
            {health ? `${health.dbLatencyMs.toFixed(2)} ms` : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
            Pool koneksi & parameterisasi aktif
          </p>
        </div>

        <div className="p-5 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-lg)]">
          <p className="text-xs text-[var(--color-text-muted)]">Waktu Respons Server</p>
          <p className="mt-2 text-xl font-bold font-mono tabular-nums text-[var(--color-text)]">
            {healthMeta?.responseTimeHeader || '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
            Kompresi gzip + header X-Response-Time
          </p>
        </div>

        <div className="p-5 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-lg)]">
          <p className="text-xs text-[var(--color-text-muted)]">Status Keamanan</p>
          <p className="mt-2 text-xl font-bold text-[var(--color-text)]">
            {health?.security.rateLimitEnabled ? 'Terlindungi' : '—'}
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
            Scrypt · Rate Limit · Trust Proxy {health?.security.trustProxyHops ?? 1}
          </p>
        </div>
      </div>

      {/* Section: Overview / Schema Tables */}
      {(activeSection === 'overview' || activeSection === 'security') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card
            title={
              authStatus?.authenticated
                ? 'Sesi Admin Aktif & Log Audit'
                : authStatus?.needsSetup
                  ? 'Buat Akun Admin Awal'
                  : 'Login Admin (Tanpa OTP Rumit)'
            }
            description={
              authStatus?.authenticated
                ? `Masuk sebagai ${authStatus.admin?.username}. Token sesi disimpan aman di memori.`
                : authStatus?.needsSetup
                  ? 'Rute klaim satu kali sebelum admin pertama terdaftar. Otomatis terkunci setelah dibuat.'
                  : 'Autentikasi cepat dengan scrypt hash, Bearer token, dan pembatasan percobaan.'
            }
            action={
              authStatus?.authenticated ? (
                <Button variant="outline" size="sm" onClick={() => void handleLogout()}>
                  Logout
                </Button>
              ) : null
            }
          >
            {!authStatus ? (
              <p className="text-sm text-[var(--color-text-muted)]">Memeriksa status autentikasi...</p>
            ) : authStatus.authenticated ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs text-[var(--color-text-muted)]">
                    Riwayat aksi admin terbaru dari tabel audit_logs
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={auditLoading}
                    onClick={() => void loadAuditLogs()}
                  >
                    Segarkan Log
                  </Button>
                </div>

                <div className="overflow-x-auto border border-[var(--color-border)] rounded-[var(--radius-md)]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Aksi</th>
                        <th className="py-2.5 px-3 font-medium">Target</th>
                        <th className="py-2.5 px-3 font-medium text-right">Waktu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {auditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-4 px-3 text-center text-[var(--color-text-subtle)]">
                            Belum ada catatan log audit.
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-[var(--color-surface)]">
                            <td className="py-2.5 px-3 font-mono font-medium text-[var(--color-text)]">
                              {log.action}
                            </td>
                            <td className="py-2.5 px-3 text-[var(--color-text-muted)]">{log.target}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--color-text-subtle)]">
                              {new Date(log.created_at).toLocaleTimeString('id-ID')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
                <Input
                  label="Username Admin"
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
                  placeholder="Minimal 8 karakter"
                  autoComplete={authStatus.needsSetup ? 'new-password' : 'current-password'}
                  required
                />
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-[var(--color-text-subtle)]">
                    Dilindungi rate limit & timing-safe check
                  </span>
                  <Button type="submit" loading={authSubmitting}>
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    {authStatus.needsSetup ? 'Buat Admin Awal' : 'Masuk ke Panel'}
                  </Button>
                </div>
              </form>
            )}
          </Card>

          <Card
            title="Skema Database & Arsitektur Load Balancer"
            description="Tabel inti PRD (kredensial terpisah agar siap PIN ke RFID) dan proteksi proxy."
            action={
              <Button
                variant="outline"
                size="sm"
                loading={probePending}
                onClick={() => void handleRateLimitProbe()}
              >
                Uji Rate Limit ({probeCount})
              </Button>
            }
          >
            <div className="space-y-4">
              <div className="overflow-x-auto border border-[var(--color-border)] rounded-[var(--radius-md)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Tabel</th>
                      <th className="py-2.5 px-3 font-medium">Peran</th>
                      <th className="py-2.5 px-3 font-medium text-right">Baris</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {[
                      ['members', 'Data anggota aktif / nonaktif'],
                      ['credentials', 'Adapter PIN / RFID terpisah'],
                      ['attendances', 'Catatan masuk, pulang & status'],
                      ['admins', 'Akun pengelola absensi'],
                      ['settings', 'Jam kerja, toleransi & aturan shift'],
                      ['kiosk_devices', 'Perangkat kiosk terdaftar'],
                      ['audit_logs', 'Rekam jejak aksi admin'],
                    ].map(([table, role]) => (
                      <tr key={table} className="hover:bg-[var(--color-surface)]">
                        <td className="py-2 px-3 font-mono font-medium text-[var(--color-text)]">
                          {table}
                        </td>
                        <td className="py-2 px-3 text-[var(--color-text-muted)]">{role}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-[var(--color-text)]">
                          {health ? (health.tables[table] ?? 0) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="text-xs text-[var(--color-text-muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Nginx least_conn</span>
                <span aria-hidden="true">·</span>
                <span>Graceful shutdown SIGTERM</span>
                <span aria-hidden="true">·</span>
                <span>Payload cap 64 KB</span>
                <span aria-hidden="true">·</span>
                <span>Health probe /api/v1/health/live</span>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Section: UI Primitives & Error Pages */}
      {(activeSection === 'overview' ||
        activeSection === 'components' ||
        activeSection === 'errors') && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card
            title="Komponen UI Terpusat (Toast & Modal)"
            description="Semua warna, radius, dan tipografi berasal dari satu file src/theme/theme.css."
          >
            <div className="space-y-5">
              <div className="flex flex-wrap gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    pushToast({
                      type: 'success',
                      title: 'Absen Masuk Tercatat',
                      message: 'Budi Santoso · 07:58 · Tepat waktu.',
                    })
                  }
                >
                  Toast Sukses
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    pushToast({
                      type: 'error',
                      title: 'PIN Tidak Dikenali',
                      message: 'Periksa kembali 4 digit PIN Anda.',
                    })
                  }
                >
                  Toast Error
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    pushToast({
                      type: 'warning',
                      title: 'Batas Percobaan Mendekati Maksimal',
                      message: 'Tersisa 2 percobaan sebelum jeda sementara.',
                    })
                  }
                >
                  Toast Peringatan
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    pushToast({
                      type: 'info',
                      title: 'Tema Terpusat Aktif',
                      message: 'Ubah warna & font cukup dari theme.css.',
                    })
                  }
                >
                  Toast Info
                </Button>
              </div>

              <div className="pt-4 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[var(--color-text-muted)]">
                  Dialog konfirmasi aksesibel (mendukung tombol Escape)
                </span>
                <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
                  Buka Contoh Modal
                </Button>
              </div>
            </div>
          </Card>

          <Card
            title="Halaman Penanganan Error (403 · 404 · 429 · 503 · Crash)"
            description="Uji tampilan error terstandar serta ErrorBoundary untuk kegagalan runtime React."
          >
            <div className="flex flex-wrap gap-2.5">
              <Button variant="outline" size="sm" onClick={() => onPreviewError(404)}>
                Halaman 404
              </Button>
              <Button variant="outline" size="sm" onClick={() => onPreviewError(403)}>
                Halaman 403
              </Button>
              <Button variant="outline" size="sm" onClick={() => onPreviewError(429)}>
                Halaman 429
              </Button>
              <Button variant="outline" size="sm" onClick={() => onPreviewError(503)}>
                Halaman 503
              </Button>
              <Button variant="danger" size="sm" onClick={onTriggerCrash}>
                Simulasi Crash ErrorBoundary
              </Button>
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Konfirmasi Tindakan Sistem"
        description="Contoh komponen Modal standar untuk aksi penting seperti reset PIN atau koreksi absen."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)}>
              Batal
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setModalOpen(false);
                pushToast({
                  type: 'success',
                  title: 'Konfirmasi dijalankan',
                  message: 'Komponen Modal dan Toast bekerja selaras.',
                });
              }}
            >
              Ya, Lanjutkan
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
          Komponen modal ini menggunakan token dari <code className="font-mono">theme.css</code>,
          mendukung penutupan via tombol <code className="font-mono">Esc</code>, dan fokus yang jelas.
        </p>
      </Modal>
    </div>
  );
}
