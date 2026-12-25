import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { ChevronLeft, ChevronRight, Download, Eye, Save, Upload } from 'lucide-react';
import { ArchiveSimulationModal } from '../components/ArchiveSimulationModal';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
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
}

const CACHE_KEY_LOCK = 'aslab_admin_lock';
const CACHE_KEY_SETTINGS = 'aslab_settings_snapshot';
const CACHE_KEY_ARCHIVES = 'aslab_archives_list';
const BACKUP_PAGE_SIZE = 6;

export function AslabSettingsPage({ isSplitPane = false }: AslabSettingsPageProps) {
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

  const [activeSection, setActiveSection] = useState<'general' | 'rules' | 'backup'>('general');

  const scrollToSection = (section: 'general' | 'rules' | 'backup') => {
    setActiveSection(section);
    const el = document.getElementById(`aslab-settings-${section}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const navItems: Array<{ id: 'general' | 'rules' | 'backup'; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'rules', label: 'Aturan Keterlambatan' },
    { id: 'backup', label: 'Backup Data' },
  ];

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
        /* Screenshot 2-inspired clean container with left section menu and wide, clear section gaps */
        <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden">
          <div className={isSplitPane ? 'flex flex-col' : 'flex flex-col md:flex-row'}>
            {/* Left vertical category nav (collapses cleanly to horizontal tabs on mobile / split-pane) */}
            <aside
              aria-label="Bagian Pengaturan"
              className={
                isSplitPane
                  ? 'border-b border-[var(--color-border)] px-4 py-3 flex items-center gap-1.5 overflow-x-auto bg-[var(--color-surface)]/45'
                  : 'md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-[var(--color-border)] p-3 md:p-6 flex md:flex-col gap-1.5 overflow-x-auto bg-[var(--color-surface)]/35'
              }
            >
              {navItems.map((item) => {
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollToSection(item.id)}
                    className={`oa-press text-left px-3.5 py-2 text-sm rounded-[var(--radius-md)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[var(--color-surface-muted)] text-[var(--color-accent)] font-semibold'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]/60'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </aside>

            {/* Right content area with unmistakable generous gaps between setting sections */}
            <div className={`flex-1 min-w-0 text-left ${isSplitPane ? 'p-5 space-y-12' : 'p-5 sm:p-8 lg:p-10 space-y-14'}`}>
              {/* SECTION 1: GENERAL */}
              <section id="aslab-settings-general" className="scroll-mt-20 space-y-6">
                <div className="space-y-1 pb-3 border-b border-[var(--color-border)]">
                  <h2 className="text-lg font-semibold text-[var(--color-text)]">General</h2>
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

              {/* SECTION 2: ATURAN KETERLAMBATAN */}
              <section
                id="aslab-settings-rules"
                className="scroll-mt-20 pt-10 border-t-2 border-[var(--color-surface-muted)] space-y-6"
              >
                <div className="space-y-1 pb-3 border-b border-[var(--color-border)]">
                  <h2 className="text-lg font-semibold text-[var(--color-text)]">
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

                <div className="flex justify-end pt-2">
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

              {/* SECTION 3: BACKUP DATA (Rounded Table · 6 rows/page = 1 working week) */}
              <section
                id="aslab-settings-backup"
                className="scroll-mt-20 pt-10 border-t-2 border-[var(--color-surface-muted)] space-y-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-[var(--color-border)]">
                  <div className="space-y-1">
                    <h2 className="text-lg font-semibold text-[var(--color-text)]">Backup Data</h2>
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
            </div>
          </div>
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
    </div>
  );
}

