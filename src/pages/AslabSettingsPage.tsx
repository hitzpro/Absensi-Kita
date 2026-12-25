import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { ArchiveSimulationModal } from '../components/ArchiveSimulationModal';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { SegmentedSwitch } from '../components/ui/SegmentedSwitch';
import {
  NoInternetState,
  SettingsSkeleton,
  useOfflineTimeout,
} from '../components/ui/Skeleton';
import { StoryIllustration } from '../components/ui/StoryIllustration';
import { useToast } from '../components/ui/Toast';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type {
  AslabArchiveSummary,
  AslabDailyArchive,
  AslabSettings,
} from '../config/aslabConfig';
import { apiRequest, ApiError } from '../services/api';
import {
  fetchAndCache,
  getCachedData,
  invalidateCache,
  invalidateCachePrefix,
  setCachedData,
} from '../services/clientCache';
import { getOrCreateDeviceId } from '../utils/deviceId';

interface AdminLockState {
  isLocked: boolean;
  lockedDeviceId: string;
  lockedDate: string;
  lockedAt: string | null;
  isOwnDevice: boolean;
  autoUnlockTime: string;
  isShift1Window: boolean;
}

interface AslabDaySettingsResponse {
  todayDate: string;
  settings: AslabSettings;
}

export interface AslabSettingsPageProps {
  isSplitPane?: boolean;
  onOpenArchiveDate?: (date: string) => void;
  onFactoryResetComplete?: () => void;
}

interface MathChallenge {
  question: string;
  answer: number;
}

const MATH_TIME_LIMIT_SECONDS = 30;

function generateMathChallenge(): MathChallenge {
  const ops = ['+', '-', '×', '÷'] as const;
  const op = ops[Math.floor(Math.random() * ops.length)];
  if (op === '+') {
    const a = 12 + Math.floor(Math.random() * 48);
    const b = 11 + Math.floor(Math.random() * 39);
    return { question: `${a} + ${b}`, answer: a + b };
  }
  if (op === '-') {
    const b = 11 + Math.floor(Math.random() * 35);
    const diff = 9 + Math.floor(Math.random() * 40);
    return { question: `${b + diff} - ${b}`, answer: diff };
  }
  if (op === '×') {
    const a = 3 + Math.floor(Math.random() * 10);
    const b = 4 + Math.floor(Math.random() * 9);
    return { question: `${a} × ${b}`, answer: a * b };
  }
  const divisor = 3 + Math.floor(Math.random() * 9);
  const quotient = 3 + Math.floor(Math.random() * 12);
  return { question: `${divisor * quotient} ÷ ${divisor}`, answer: quotient };
}

const CACHE_KEY_LOCK = 'aslab_admin_lock';
const CACHE_KEY_SETTINGS = 'aslab_settings_snapshot';
const CACHE_KEY_ARCHIVES = 'aslab_archives_list';
const BACKUP_PAGE_SIZE = 6;

export function AslabSettingsPage({
  isSplitPane = false,
  onFactoryResetComplete,
}: AslabSettingsPageProps) {
  const { pushToast } = useToast();
  const isOnline = useOnlineStatus();
  const offlineTimedOut = useOfflineTimeout(isOnline, 5000);

  const [adminLock, setAdminLock] = useState<AdminLockState | null>(() =>
    getCachedData<AdminLockState>(CACHE_KEY_LOCK)
  );
  const [togglingLock, setTogglingLock] = useState(false);

  const cachedSettings = getCachedData<AslabSettings>(CACHE_KEY_SETTINGS);
  const [lateLimitInput, setLateLimitInput] = useState(() =>
    String(cachedSettings?.lateLimitMinutes ?? 10)
  );
  const [defaultRowsInput, setDefaultRowsInput] = useState(() =>
    String(cachedSettings?.defaultRowsCount ?? 5)
  );
  const [maxAssignInput, setMaxAssignInput] = useState(() =>
    String(cachedSettings?.maxAssignPerShift ?? 6)
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const [archives, setArchives] = useState<AslabArchiveSummary[]>(
    () => getCachedData<AslabArchiveSummary[]>(CACHE_KEY_ARCHIVES) || []
  );
  const [loadingArchives, setLoadingArchives] = useState(() => !getCachedData(CACHE_KEY_ARCHIVES));
  const [archivePage, setArchivePage] = useState(1);

  // Fullscreen custom simulation modal state
  const [simModalOpen, setSimModalOpen] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simArchive, setSimArchive] = useState<AslabDailyArchive | null>(null);

  const importFileRef = useRef<HTMLInputElement | null>(null);

  const totalArchivePages = Math.max(1, Math.ceil(archives.length / BACKUP_PAGE_SIZE));

  useEffect(() => {
    if (archivePage > totalArchivePages) {
      setArchivePage(totalArchivePages);
    }
  }, [archivePage, totalArchivePages]);

  const paginatedArchives = useMemo(() => {
    const start = (archivePage - 1) * BACKUP_PAGE_SIZE;
    return archives.slice(start, start + BACKUP_PAGE_SIZE);
  }, [archivePage, archives]);

  const loadSettingsData = useCallback(async () => {
    const deviceId = getOrCreateDeviceId();
    const [lockRes, dayRes, archRes] = await Promise.allSettled([
      fetchAndCache<AdminLockState>(
        CACHE_KEY_LOCK,
        `/admin/lock?deviceId=${encodeURIComponent(deviceId)}`
      ),
      apiRequest<AslabDaySettingsResponse>('/aslab/day'),
      fetchAndCache<{ archives: AslabArchiveSummary[] }>(CACHE_KEY_ARCHIVES, '/aslab/archives'),
    ]);

    if (lockRes.status === 'fulfilled') {
      setAdminLock(lockRes.value.data);
    }
    if (dayRes.status === 'fulfilled') {
      const s = dayRes.value.data.settings;
      setCachedData(CACHE_KEY_SETTINGS, s);
      setLateLimitInput(String(s.lateLimitMinutes));
      setDefaultRowsInput(String(s.defaultRowsCount));
      setMaxAssignInput(String(s.maxAssignPerShift));
    }
    if (archRes.status === 'fulfilled') {
      const list = archRes.value.data.archives || [];
      setArchives(list);
      setCachedData(CACHE_KEY_ARCHIVES, list);
    }
    setLoadingArchives(false);
  }, []);

  useEffect(() => {
    void loadSettingsData();
  }, [loadSettingsData]);

  const handleToggleAdminLock = async () => {
    if (togglingLock) return;
    const nextLocked = !(adminLock?.isLocked ?? false);
    setTogglingLock(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const res = await apiRequest<AdminLockState>('/admin/lock', {
        method: 'PUT',
        body: { locked: nextLocked, deviceId },
      });
      setAdminLock(res.data);
      setCachedData(CACHE_KEY_LOCK, res.data);
      pushToast({
        type: nextLocked ? 'success' : 'info',
        title: nextLocked ? 'Lock Admin diaktifkan' : 'Lock Admin dinonaktifkan',
        message: nextLocked
          ? 'Perangkat lain diblokir login hingga pukul 18:00 WIB atau kunci dimatikan.'
          : 'Akun admin kini dapat digunakan dari perangkat lain.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengubah Lock Admin',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setTogglingLock(false);
    }
  };

  const handleSaveRules = async () => {
    setSavingSettings(true);
    try {
      const globalLateMinutes = Math.max(0, Number(lateLimitInput) || 0);
      const res = await apiRequest<{ settings: AslabSettings }>('/aslab/settings', {
        method: 'PUT',
        body: {
          lateLimitMinutes: globalLateMinutes,
          atLateGraceMinutes: Math.max(1, globalLateMinutes),
          defaultRowsCount: Number(defaultRowsInput),
          maxAssignPerShift: Number(maxAssignInput),
        },
      });
      setCachedData(CACHE_KEY_SETTINGS, res.data.settings);
      invalidateCachePrefix('aslab_day:');
      pushToast({
        type: 'success',
        title: 'Pengaturan disimpan',
        message: `Batas keterlambatan global (AT & asisten): ${res.data.settings.lateLimitMinutes} menit.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan pengaturan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDownloadJson = (archive: AslabDailyArchive) => {
    const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aslab-assign-${archive.date}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadArchiveByDate = async (date: string) => {
    try {
      const res = await apiRequest<{ archive: AslabDailyArchive }>(`/aslab/archives/${date}`);
      handleDownloadJson(res.data.archive);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengunduh JSON',
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const handleOpenSimulation = async (date: string) => {
    setSimModalOpen(true);
    setSimLoading(true);
    setSimError(null);
    setSimArchive(null);
    try {
      const res = await apiRequest<{ archive: AslabDailyArchive }>(`/aslab/archives/${date}`);
      setSimArchive(res.data.archive);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memuat data arsip.';
      setSimError(msg);
      pushToast({
        type: 'error',
        title: 'Gagal memuat arsip',
        message: msg,
      });
    } finally {
      setSimLoading(false);
    }
  };

  const handleImportJsonFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<AslabDailyArchive>;
      const res = await apiRequest<{ archive: AslabDailyArchive }>('/aslab/archives/import', {
        method: 'POST',
        body: parsed,
      });
      invalidateCache(CACHE_KEY_ARCHIVES);
      invalidateCachePrefix('aslab_day:');
      setArchivePage(1);
      pushToast({
        type: 'success',
        title: 'Arsip JSON berhasil diimpor',
        message: `Data tanggal ${res.data.archive.date} tersimpan.`,
      });
      await loadSettingsData();
      setSimArchive(res.data.archive);
      setSimError(null);
      setSimLoading(false);
      setSimModalOpen(true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengimpor JSON',
        message: err instanceof ApiError ? err.message : 'Pastikan file JSON valid.',
      });
    }
  };

  const [activeTab, setActiveTab] = useState<'general' | 'rules' | 'backup' | 'danger'>('general');

  // Factory Reset (Area Berbahaya) + 30s Math Verification Modal state
  const [destroyModalOpen, setDestroyModalOpen] = useState(false);
  const [mathChallenge, setMathChallenge] = useState<MathChallenge>(() => generateMathChallenge());
  const [mathAnswerInput, setMathAnswerInput] = useState('');
  const [mathError, setMathError] = useState<string | null>(null);
  const [mathSecondsLeft, setMathSecondsLeft] = useState(MATH_TIME_LIMIT_SECONDS);
  const [mathTimedOutOnce, setMathTimedOutOnce] = useState(false);
  const [destroyingAll, setDestroyingAll] = useState(false);

  const openDestroyModal = () => {
    setMathChallenge(generateMathChallenge());
    setMathAnswerInput('');
    setMathError(null);
    setMathSecondsLeft(MATH_TIME_LIMIT_SECONDS);
    setMathTimedOutOnce(false);
    setDestroyModalOpen(true);
  };

  useEffect(() => {
    if (!destroyModalOpen || destroyingAll) return;
    if (mathSecondsLeft <= 0) {
      setMathChallenge(generateMathChallenge());
      setMathAnswerInput('');
      setMathError(null);
      setMathTimedOutOnce(true);
      setMathSecondsLeft(MATH_TIME_LIMIT_SECONDS);
      return;
    }
    const timer = window.setTimeout(() => {
      setMathSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [destroyModalOpen, destroyingAll, mathSecondsLeft]);

  const handleConfirmDestroy = async (e: FormEvent) => {
    e.preventDefault();
    if (destroyingAll) return;
    const raw = mathAnswerInput.trim();
    if (!raw || !/^-?\d+$/.test(raw)) {
      setMathError('Masukkan jawaban angka bulat yang valid.');
      return;
    }
    if (Number(raw) !== mathChallenge.answer) {
      setMathError('Jawaban belum tepat. Periksa kembali perhitunganmu.');
      return;
    }

    setMathError(null);
    setDestroyingAll(true);
    try {
      const res = await apiRequest<{
        reset: boolean;
        adminUsername: string;
        backup: Record<string, unknown>;
      }>('/aslab/factory-reset', { method: 'POST' });

      // Automatically trigger download of the full JSON backup snapshot
      const dateStr = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(res.data.backup, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-reset-pabrik-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setDestroyModalOpen(false);
      pushToast({
        type: 'success',
        title: 'Reset pabrik berhasil',
        message: 'Backup otomatis diunduh. Silakan login ulang dengan username "admin" dan password "admin1234".',
      });
      onFactoryResetComplete?.();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menjalankan reset pabrik.';
      setMathError(msg);
      pushToast({
        type: 'error',
        title: 'Gagal mereset data',
        message: msg,
      });
    } finally {
      setDestroyingAll(false);
    }
  };

  const rangeStart = archives.length === 0 ? 0 : (archivePage - 1) * BACKUP_PAGE_SIZE + 1;
  const rangeEnd = Math.min(archivePage * BACKUP_PAGE_SIZE, archives.length);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pengaturan</h1>
      </div>

      {offlineTimedOut ? (
        <NoInternetState
          onReload={() => {
            if (navigator.onLine) {
              void loadSettingsData();
            } else {
              window.location.reload();
            }
          }}
        />
      ) : (loadingArchives && archives.length === 0) || !isOnline ? (
        <SettingsSkeleton isSplitPane={isSplitPane} />
      ) : (
        <div className="space-y-5">
          {/* Top Tab Navbar (only active tab content renders below) */}
          <SegmentedSwitch<'general' | 'rules' | 'backup' | 'danger'>
            ariaLabel="Tab Pengaturan"
            variant="underline"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { id: 'general', label: 'General' },
              { id: 'rules', label: 'Aturan Keterlambatan' },
              { id: 'backup', label: 'Backup Data' },
              { id: 'danger', label: 'Area Berbahaya' },
            ]}
          />

          <Card>
            {activeTab === 'general' && (
              <section key="tab-general" className="oa-tab-panel space-y-6 text-left">
                <div className="space-y-1 pb-3 border-b border-[var(--color-border)]">
                  <h2 className="text-base font-semibold text-[var(--color-text)]">General</h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Pengaturan keamanan akses akun admin pada perangkat ini.
                  </p>
                </div>

                <div className="flex items-start sm:items-center justify-between gap-6 py-1">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-[var(--color-text)]">Lock Admin</p>
                    <p className="text-xs text-[var(--color-text-muted)] leading-relaxed max-w-xl">
                      Kunci akun admin pada perangkat ini agar tidak dapat login di perangkat lain. Aktif otomatis saat login Shift 1 dan nonaktif pukul 18:00 WIB.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(adminLock?.isLocked)}
                    aria-label="Aktifkan atau nonaktifkan Lock Admin"
                    disabled={togglingLock || (Boolean(adminLock?.isLocked) && !adminLock?.isOwnDevice)}
                    onClick={() => void handleToggleAdminLock()}
                    className={`oa-press relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                      adminLock?.isLocked
                        ? 'bg-[var(--color-accent)] border-[var(--color-accent)]'
                        : 'bg-[var(--color-surface-muted)] border-[var(--color-border-strong)]/40'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full shadow-xs transition-transform ${
                        adminLock?.isLocked
                          ? 'translate-x-[22px] bg-[var(--color-accent-text)]'
                          : 'translate-x-[3px] bg-white'
                      }`}
                    />
                  </button>
                </div>
              </section>
            )}

            {activeTab === 'rules' && (
              <section key="tab-rules" className="oa-tab-panel space-y-6 text-left">
                <div className="space-y-1 pb-3 border-b border-[var(--color-border)]">
                  <h2 className="text-base font-semibold text-[var(--color-text)]">
                    Aturan Keterlambatan
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Batas keterlambatan berlaku global untuk asisten maupun batas konfirmasi saat AT terlambat.
                  </p>
                </div>

                {isSplitPane ? (
                  <div className="space-y-5">
                    <Input
                      label="Batas Keterlambatan AT & Asisten (Menit)"
                      type="number"
                      min={1}
                      max={120}
                      value={lateLimitInput}
                      onChange={(e) => setLateLimitInput(e.target.value)}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Input
                        label="Maksimal Assign per Sesi"
                        type="number"
                        min={2}
                        max={10}
                        value={maxAssignInput}
                        onChange={(e) => setMaxAssignInput(e.target.value)}
                      />
                      <Input
                        label="Jumlah Baris Default"
                        type="number"
                        min={1}
                        max={6}
                        value={defaultRowsInput}
                        onChange={(e) => setDefaultRowsInput(e.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                    <Input
                      label="Batas Keterlambatan AT & Asisten (Menit)"
                      type="number"
                      min={1}
                      max={120}
                      value={lateLimitInput}
                      onChange={(e) => setLateLimitInput(e.target.value)}
                    />
                    <Input
                      label="Maksimal Assign per Sesi"
                      type="number"
                      min={2}
                      max={10}
                      value={maxAssignInput}
                      onChange={(e) => setMaxAssignInput(e.target.value)}
                    />
                    <Input
                      label="Jumlah Baris Default"
                      type="number"
                      min={1}
                      max={6}
                      value={defaultRowsInput}
                      onChange={(e) => setDefaultRowsInput(e.target.value)}
                    />
                  </div>
                )}

                <div className="flex justify-end pt-2 border-t border-[var(--color-border)]">
                  <Button
                    size="sm"
                    loading={savingSettings}
                    onClick={() => void handleSaveRules()}
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Simpan Pengaturan
                  </Button>
                </div>
              </section>
            )}

            {activeTab === 'backup' && (
              <section key="tab-backup" className="oa-tab-panel space-y-6 text-left">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-[var(--color-border)]">
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-[var(--color-text)]">Backup Data</h2>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Setiap hasil assign harian tersimpan otomatis dalam format JSON. Ditampilkan 6 data per halaman (1 minggu hari masuk).
                    </p>
                  </div>
                  <div className="shrink-0">
                    <input
                      ref={importFileRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={(e) => void handleImportJsonFile(e)}
                      className="hidden"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => importFileRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Impor JSON
                    </Button>
                  </div>
                </div>

                {loadingArchives && archives.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--color-text-muted)]">
                    Memuat daftar arsip...
                  </p>
                ) : archives.length === 0 ? (
                  <div className="py-8 flex flex-col items-center text-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/40">
                    <StoryIllustration variant="empty" className="w-36" />
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Belum ada arsip penugasan yang tersimpan.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)]">
                      <table className="w-full text-left text-sm border-collapse">
                        <thead className="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Hari</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Tanggal</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Shift</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Penugasan</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap text-right">
                              Aksi
                            </th>
                          </tr>
                        </thead>
                        <tbody key={archivePage} className="divide-y divide-[var(--color-border)] bg-[var(--color-bg)]">
                          {paginatedArchives.map((item, idx) => (
                            <tr
                              key={item.date}
                              style={{ animationDelay: `${Math.min(idx * 25, 200)}ms` }}
                              className="oa-row-stagger hover:bg-[var(--color-surface-muted)] transition-colors"
                            >
                              <td className="py-3 px-4 font-medium text-[var(--color-text)] whitespace-nowrap">
                                {item.dayLabel}
                              </td>
                              <td className="py-3 px-4 font-mono text-xs tabular-nums text-[var(--color-text-muted)] whitespace-nowrap">
                                {item.date}
                              </td>
                              <td className="py-3 px-4 text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                                {item.shiftCount} shift
                              </td>
                              <td className="py-3 px-4 text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                                {item.assignedCount} penugasan
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleOpenSimulation(item.date)}
                                  >
                                    <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    Muat Data
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleDownloadArchiveByDate(item.date)}
                                    title="Unduh JSON"
                                    aria-label={`Unduh JSON ${item.date}`}
                                  >
                                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Pagination bar (6 items per page = 1 work week) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
                      <span>
                        Menampilkan <strong className="font-mono text-[var(--color-text)]">{rangeStart}–{rangeEnd}</strong> dari{' '}
                        <strong className="font-mono text-[var(--color-text)]">{archives.length}</strong> data · Halaman{' '}
                        <strong className="font-mono text-[var(--color-text)]">{archivePage}</strong> / {totalArchivePages}
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={archivePage <= 1}
                          onClick={() => setArchivePage((p) => Math.max(1, p - 1))}
                          aria-label="Halaman sebelumnya"
                        >
                          <ChevronLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Sebelumnya
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={archivePage >= totalArchivePages}
                          onClick={() => setArchivePage((p) => Math.min(totalArchivePages, p + 1))}
                          aria-label="Halaman berikutnya"
                        >
                          Berikutnya
                          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            )}

            {activeTab === 'danger' && (
              <section key="tab-danger" className="oa-tab-panel space-y-6 text-left">
                <div className="space-y-1 pb-3 border-b border-[var(--color-danger-border)]/70">
                  <h2 className="text-base font-semibold text-[var(--color-danger)] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Area Berbahaya
                  </h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Tindakan permanen untuk mengosongkan seluruh data dan memulai ulang sistem dari awal.
                  </p>
                </div>

                <div className="rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)]/60 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-sm font-semibold text-[var(--color-text)]">
                      Hapus Semua Data &amp; Reset Akun Admin
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)] leading-relaxed max-w-xl">
                      Sebelum menghapus, sistem akan mengunduh <strong>backup JSON otomatis</strong>{' '}
                      seluruh jadwal dan arsip. Setelah itu seluruh data asisten, jadwal, absensi,
                      arsip, dan log akan dihapus, menyisakan akun admin yang otomatis direset ke
                      username <strong className="font-mono text-[var(--color-text)]">admin</strong>{' '}
                      dan password{' '}
                      <strong className="font-mono text-[var(--color-text)]">admin1234</strong>.
                    </p>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={openDestroyModal}
                    className="shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Destroy &amp; Reset
                  </Button>
                </div>
              </section>
            )}
          </Card>
        </div>
      )}

      {/* Custom Nearly-Fullscreen Archive Simulation Modal */}
      <ArchiveSimulationModal
        open={simModalOpen}
        loading={simLoading}
        error={simError}
        archive={simArchive}
        onClose={() => setSimModalOpen(false)}
        onDownload={handleDownloadJson}
      />

      {/* Math Challenge Confirmation Modal for Destroy / Factory Reset (< 30s) */}
      <Modal
        open={destroyModalOpen}
        variant="error"
        mode="dialog"
        onClose={() => {
          if (!destroyingAll) setDestroyModalOpen(false);
        }}
        title="Verifikasi Hapus Semua Data"
        description={
          mathTimedOutOnce
            ? 'Katanya AT, masa soal ginian aja gak bisa sih...'
            : 'Jawab soal matematika di bawah ini dalam waktu kurang dari 30 detik untuk melanjutkan backup & reset sistem.'
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={destroyingAll}
              onClick={() => setDestroyModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              type="submit"
              form="factory-reset-math-form"
              loading={destroyingAll}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Konfirmasi &amp; Destroy
            </Button>
          </>
        }
      >
        <form
          id="factory-reset-math-form"
          onSubmit={(e) => void handleConfirmDestroy(e)}
          className="space-y-4 text-left"
        >
          {/* Countdown progress bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--color-text-muted)]">
                <Clock className="w-3.5 h-3.5 text-[var(--color-danger)]" aria-hidden="true" />
                Sisa waktu
              </span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  mathSecondsLeft <= 10
                    ? 'text-[var(--color-danger)]'
                    : 'text-[var(--color-text)]'
                }`}
              >
                {mathSecondsLeft} detik
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[var(--color-surface-muted)] overflow-hidden">
              <div
                style={{ width: `${(mathSecondsLeft / MATH_TIME_LIMIT_SECONDS) * 100}%` }}
                className="h-full bg-[var(--color-danger)] transition-all duration-1000 linear"
              />
            </div>
          </div>

          {/* Math Question */}
          <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5 text-center">
            <p className="text-xs font-medium text-[var(--color-text-muted)] mb-1">
              Berapa hasil dari:
            </p>
            <p className="text-3xl font-bold font-mono tracking-wider text-[var(--color-text)]">
              {mathChallenge.question} = ?
            </p>
          </div>

          <Input
            label="Jawaban Anda"
            type="number"
            inputMode="numeric"
            value={mathAnswerInput}
            onChange={(e) => {
              setMathAnswerInput(e.target.value);
              if (mathError) setMathError(null);
            }}
            placeholder="Ketik hasil perhitungan..."
            error={mathError || undefined}
            autoFocus
            required
          />
        </form>
      </Modal>
    </div>
  );
}

