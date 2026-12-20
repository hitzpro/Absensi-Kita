import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, Save, Upload } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { StoryIllustration } from '../components/ui/StoryIllustration';
import { useToast } from '../components/ui/Toast';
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
  onOpenArchiveDate?: (date: string) => void;
}

const CACHE_KEY_LOCK = 'aslab_admin_lock';
const CACHE_KEY_SETTINGS = 'aslab_settings_snapshot';
const CACHE_KEY_ARCHIVES = 'aslab_archives_list';

export function AslabSettingsPage({ onOpenArchiveDate }: AslabSettingsPageProps) {
  const { pushToast } = useToast();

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
  const [graceMinutesInput, setGraceMinutesInput] = useState(() =>
    String(cachedSettings?.atLateGraceMinutes ?? 10)
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const [archives, setArchives] = useState<AslabArchiveSummary[]>(
    () => getCachedData<AslabArchiveSummary[]>(CACHE_KEY_ARCHIVES) || []
  );
  const [loadingArchives, setLoadingArchives] = useState(() => !getCachedData(CACHE_KEY_ARCHIVES));

  const importFileRef = useRef<HTMLInputElement | null>(null);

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
      setGraceMinutesInput(String(s.atLateGraceMinutes ?? 10));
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
      const res = await apiRequest<{ settings: AslabSettings }>('/aslab/settings', {
        method: 'PUT',
        body: {
          lateLimitMinutes: Number(lateLimitInput),
          defaultRowsCount: Number(defaultRowsInput),
          maxAssignPerShift: Number(maxAssignInput),
          atLateGraceMinutes: Number(graceMinutesInput),
        },
      });
      setCachedData(CACHE_KEY_SETTINGS, res.data.settings);
      invalidateCachePrefix('aslab_day:');
      pushToast({
        type: 'success',
        title: 'Pengaturan disimpan',
        message: `Batas terlambat: ${res.data.settings.lateLimitMinutes} menit.`,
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
      pushToast({
        type: 'success',
        title: 'Arsip JSON berhasil diimpor',
        message: `Data tanggal ${res.data.archive.date} tersimpan.`,
      });
      if (onOpenArchiveDate) {
        onOpenArchiveDate(res.data.archive.date);
      } else {
        void loadSettingsData();
      }
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengimpor JSON',
        message: err instanceof ApiError ? err.message : 'Pastikan file JSON valid.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pengaturan</h1>
      </div>

      {/* Single unified Card with 3 clean sections separated by subtle hairline dividers */}
      <Card>
        <div className="divide-y divide-[var(--color-border)] text-left">
          {/* SECTION 1: GENERAL */}
          <section className="pb-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--color-text)]">General</h2>
            </div>
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--color-text)]">Lock Admin</p>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)] leading-relaxed max-w-2xl">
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
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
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
          <section className="py-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--color-text)]">
                Aturan Keterlambatan
              </h2>
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                Asisten yang terlambat pada suatu shift hanya dinonaktifkan pada shift tersebut.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Input
                label="Batas Keterlambatan (Menit)"
                type="number"
                min={0}
                max={120}
                value={lateLimitInput}
                onChange={(e) => setLateLimitInput(e.target.value)}
              />
              <Input
                label="Batas Konfirmasi AT Telat (Menit)"
                type="number"
                min={1}
                max={60}
                value={graceMinutesInput}
                onChange={(e) => setGraceMinutesInput(e.target.value)}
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

            <div className="flex justify-end">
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

          {/* SECTION 3: BACKUP DATA */}
          <section className="pt-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--color-text)]">Backup Data</h2>
                <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                  Setiap hasil assign harian tersimpan otomatis dalam format JSON dan dapat diunduh atau diimpor kembali.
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
              <div className="py-6 flex flex-col items-center text-center gap-3">
                <StoryIllustration variant="empty" className="w-36" />
                <p className="text-xs text-[var(--color-text-muted)]">
                  Belum ada arsip penugasan yang tersimpan.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
                {archives.map((item) => (
                  <div
                    key={item.date}
                    className="py-3 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--color-text)]">
                        {item.dayLabel}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)]">
                        <span className="font-mono tabular-nums">{item.date}</span> · {item.shiftCount} shift ·{' '}
                        {item.assignedCount} penugasan
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {onOpenArchiveDate && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenArchiveDate(item.date)}
                        >
                          Muat Data
                        </Button>
                      )}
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
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </Card>
    </div>
  );
}
