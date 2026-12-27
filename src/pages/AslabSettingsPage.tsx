import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  MapPin,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { ArchiveSimulationModal } from '../components/ArchiveSimulationModal';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { SegmentedSwitch } from '../components/ui/SegmentedSwitch';
import {
  NoInternetState,
  SettingsSkeleton,
  useMinShimmer,
  useOfflineTimeout,
} from '../components/ui/Skeleton';
import { StoryIllustration } from '../components/ui/StoryIllustration';
import { useToast } from '../components/ui/Toast';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useAnimatedTableRows } from '../hooks/useTableRowFlip';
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

interface AttendanceLogRow {
  id: number;
  memberId: number;
  memberName: string;
  memberCode: string;
  date: string;
  dayDateLabel: string;
  checkInTime: string;
  checkOutTime: string;
  status: 'on_time' | 'late';
  source?: string;
  locationLat?: number | null;
  locationLng?: number | null;
  locationAccuracy?: number | null;
  locationCapturedAt?: string | null;
}

function formatLogSource(source?: string): string {
  switch (source) {
    case 'qr_dynamic':
      return 'QR Dinamis';
    case 'rfid':
      return 'RFID';
    case 'pin':
      return 'PIN';
    case 'manual':
      return 'Manual';
    default:
      return source || '-';
  }
}

interface AtControlLogRow {
  id: number;
  action: string;
  target: string;
  scheduled: boolean;
  createdAt: string;
}

function hasValidLocation(row: AttendanceLogRow): boolean {
  return (
    typeof row.locationLat === 'number' &&
    typeof row.locationLng === 'number' &&
    Number.isFinite(row.locationLat) &&
    Number.isFinite(row.locationLng)
  );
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

const MONTH_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '01', label: 'Januari' },
  { value: '02', label: 'Februari' },
  { value: '03', label: 'Maret' },
  { value: '04', label: 'April' },
  { value: '05', label: 'Mei' },
  { value: '06', label: 'Juni' },
  { value: '07', label: 'Juli' },
  { value: '08', label: 'Agustus' },
  { value: '09', label: 'September' },
  { value: '10', label: 'Oktober' },
  { value: '11', label: 'November' },
  { value: '12', label: 'Desember' },
];

type ArchiveSortKey = 'date' | 'shiftCount' | 'assignedCount';

function extractArchivesArray(raw: unknown): AslabArchiveSummary[] {
  if (Array.isArray(raw)) {
    return raw as AslabArchiveSummary[];
  }
  if (raw && typeof raw === 'object' && Array.isArray((raw as { archives?: unknown }).archives)) {
    return (raw as { archives: AslabArchiveSummary[] }).archives;
  }
  return [];
}

function formatIndoDayDate(isoDate: string, fallbackDayLabel: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return `${fallbackDayLabel}, ${isoDate}`;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const localDate = new Date(year, month - 1, day, 12);
  if (Number.isNaN(localDate.getTime())) return `${fallbackDayLabel}, ${isoDate}`;
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(localDate);
}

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

  const [archives, setArchives] = useState<AslabArchiveSummary[]>(() =>
    extractArchivesArray(getCachedData<unknown>(CACHE_KEY_ARCHIVES))
  );
  const [loadingArchives, setLoadingArchives] = useState(
    () => extractArchivesArray(getCachedData<unknown>(CACHE_KEY_ARCHIVES)).length === 0 && !getCachedData<unknown>(CACHE_KEY_ARCHIVES)
  );
  const showSettingsSkeleton = useMinShimmer(loadingArchives && archives.length === 0, 1200);
  const [archivePage, setArchivePage] = useState(1);
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [archiveSortKey, setArchiveSortKey] = useState<ArchiveSortKey>('date');
  const [archiveSortDir, setArchiveSortDir] = useState<'asc' | 'desc'>('desc');

  // Fullscreen custom simulation modal state
  const [simModalOpen, setSimModalOpen] = useState(false);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simArchive, setSimArchive] = useState<AslabDailyArchive | null>(null);

  const importFileRef = useRef<HTMLInputElement | null>(null);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const item of archives) {
      const m = /^(\d{4})-/.exec(item.date);
      if (m) years.add(m[1]);
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [archives]);

  const filteredSortedArchives = useMemo(() => {
    const filtered = archives.filter((item) => {
      const m = /^(\d{4})-(\d{2})-/.exec(item.date);
      if (!m) return selectedMonth === 'all' && selectedYear === 'all';
      if (selectedYear !== 'all' && m[1] !== selectedYear) return false;
      if (selectedMonth !== 'all' && m[2] !== selectedMonth) return false;
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (archiveSortKey === 'date') {
        cmp = a.date.localeCompare(b.date);
      } else if (archiveSortKey === 'shiftCount') {
        cmp = a.shiftCount - b.shiftCount;
      } else {
        cmp = a.assignedCount - b.assignedCount;
      }
      return archiveSortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [archiveSortDir, archiveSortKey, archives, selectedMonth, selectedYear]);

  const totalArchivePages = Math.max(1, Math.ceil(filteredSortedArchives.length / BACKUP_PAGE_SIZE));

  useEffect(() => {
    if (archivePage > totalArchivePages) {
      setArchivePage(totalArchivePages);
    }
  }, [archivePage, totalArchivePages]);

  const paginatedArchives = useMemo(() => {
    const start = (archivePage - 1) * BACKUP_PAGE_SIZE;
    return filteredSortedArchives.slice(start, start + BACKUP_PAGE_SIZE);
  }, [archivePage, filteredSortedArchives]);

  const { tbodyRef: archiveTbodyRef, displayedRows: displayedArchives } = useAnimatedTableRows(
    paginatedArchives,
    (a) => a.date
  );

  const handleToggleArchiveSort = (key: ArchiveSortKey) => {
    setArchivePage(1);
    if (archiveSortKey === key) {
      setArchiveSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setArchiveSortKey(key);
      setArchiveSortDir('asc');
    }
  };

  const renderArchiveSortIcon = (key: ArchiveSortKey) => {
    if (archiveSortKey !== key) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-55 shrink-0" aria-hidden="true" />;
    }
    return archiveSortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
    );
  };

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
      const list = extractArchivesArray(archRes.value.data);
      setArchives(list);
      // Keep cache shape strictly consistent with fetchAndCache ({ archives: [...] })
      setCachedData(CACHE_KEY_ARCHIVES, { archives: list });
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

  const [activeTab, setActiveTab] = useState<'general' | 'rules' | 'backup' | 'logs' | 'danger'>('general');

  // Attendance Logs (includes GPS location modal + single search filter + FLIP animation)
  const LOGS_PAGE_SIZE = 100;
  const [logRows, setLogRows] = useState<AttendanceLogRow[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [logPage, setLogPage] = useState(1);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logSearch, setLogSearch] = useState('');
  const [selectedLocationRow, setSelectedLocationRow] = useState<AttendanceLogRow | null>(null);
  const [atControlLogs, setAtControlLogs] = useState<AtControlLogRow[]>([]);

  const loadAttendanceLogs = useCallback(
    async (targetPage: number) => {
      setLoadingLogs(true);
      try {
        const [attRes, atRes] = await Promise.all([
          apiRequest<{
            items: AttendanceLogRow[];
            total: number;
            page: number;
            pageSize: number;
          }>(`/attendances?page=${targetPage}&pageSize=${LOGS_PAGE_SIZE}`),
          apiRequest<AtControlLogRow[]>('/admin/at-control-logs').catch(() => ({ data: [] as AtControlLogRow[] })),
        ]);
        setLogRows(attRes.data.items || []);
        setLogTotal(Number(attRes.data.total || 0));
        setAtControlLogs(Array.isArray(atRes.data) ? atRes.data : []);
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal memuat log absensi',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setLoadingLogs(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    if (activeTab === 'logs') {
      void loadAttendanceLogs(logPage);
    }
  }, [activeTab, loadAttendanceLogs, logPage]);

  const filteredLogRows = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logRows;
    return logRows.filter((r) => {
      return (
        r.memberName.toLowerCase().includes(q) ||
        r.memberCode.toLowerCase().includes(q) ||
        r.dayDateLabel.toLowerCase().includes(q) ||
        (r.source || '').toLowerCase().includes(q) ||
        (r.status === 'on_time' ? 'tepat waktu' : 'terlambat').includes(q)
      );
    });
  }, [logRows, logSearch]);

  const { tbodyRef: logTbodyRef, displayedRows: displayedLogRows } = useAnimatedTableRows(
    filteredLogRows,
    (r) => r.id
  );

  const totalLogPages = Math.max(1, Math.ceil(logTotal / LOGS_PAGE_SIZE));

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

  const rangeStart = filteredSortedArchives.length === 0 ? 0 : (archivePage - 1) * BACKUP_PAGE_SIZE + 1;
  const rangeEnd = Math.min(archivePage * BACKUP_PAGE_SIZE, filteredSortedArchives.length);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pengaturan</h1>
      </div>

      {(!isOnline || offlineTimedOut) && archives.length === 0 && !adminLock ? (
        <NoInternetState
          onReload={() => {
            if (navigator.onLine) {
              void loadSettingsData();
            } else {
              window.location.reload();
            }
          }}
        />
      ) : showSettingsSkeleton && archives.length === 0 && !adminLock ? (
        <SettingsSkeleton isSplitPane={isSplitPane} />
      ) : (
        <div className="space-y-5">
          {/* Top Tab Navbar (only active tab content renders below) */}
          <SegmentedSwitch<'general' | 'rules' | 'backup' | 'logs' | 'danger'>
            ariaLabel="Tab Pengaturan"
            variant="underline"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { id: 'general', label: 'Umum' },
              { id: 'rules', label: 'Aturan Keterlambatan' },
              { id: 'backup', label: 'Cadangan Data' },
              { id: 'logs', label: 'Log' },
              { id: 'danger', label: 'Area Berbahaya' },
            ]}
          />

          <Card>
            {activeTab === 'general' && (
              <section key="tab-general" className="oa-tab-panel space-y-6 text-left">
                <div className="space-y-1 pb-3 border-b border-[var(--color-border)]">
                  <h2 className="text-base font-semibold text-[var(--color-text)]">Umum</h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Pengaturan keamanan akses akun admin pada perangkat ini.
                  </p>
                </div>

                <div className="flex items-start sm:items-center justify-between gap-6 py-1">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-[var(--color-text)]">Kunci Admin</p>
                    <p className="text-xs text-[var(--color-text-muted)] leading-relaxed max-w-xl">
                      Kunci akun admin pada perangkat ini agar tidak dapat masuk di perangkat lain. Aktif otomatis saat masuk Shift 1 dan nonaktif pukul 18:00 WIB.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(adminLock?.isLocked)}
                    aria-label="Aktifkan atau nonaktifkan Kunci Admin"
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
                        label="Maksimal Penugasan per Sesi"
                        type="number"
                        min={2}
                        max={10}
                        value={maxAssignInput}
                        onChange={(e) => setMaxAssignInput(e.target.value)}
                      />
                      <Input
                        label="Jumlah Baris Bawaan"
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
                      label="Maksimal Penugasan per Sesi"
                      type="number"
                      min={2}
                      max={10}
                      value={maxAssignInput}
                      onChange={(e) => setMaxAssignInput(e.target.value)}
                    />
                    <Input
                      label="Jumlah Baris Bawaan"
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
                    <h2 className="text-base font-semibold text-[var(--color-text)]">Cadangan Data</h2>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Setiap hasil penugasan harian tersimpan otomatis dalam format JSON. Ditampilkan 6 data per halaman (1 minggu hari masuk).
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="relative shrink-0">
                      <select
                        aria-label="Filter bulan arsip"
                        value={selectedMonth}
                        onChange={(e) => {
                          setSelectedMonth(e.target.value);
                          setArchivePage(1);
                        }}
                        className="oa-press h-9 pl-3 pr-8 text-xs font-medium rounded-[var(--radius-sm)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] text-[var(--color-text)] appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] cursor-pointer"
                      >
                        <option value="all">Semua Bulan</option>
                        {MONTH_OPTIONS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="w-3.5 h-3.5 text-[var(--color-text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="relative shrink-0">
                      <select
                        aria-label="Filter tahun arsip"
                        value={selectedYear}
                        onChange={(e) => {
                          setSelectedYear(e.target.value);
                          setArchivePage(1);
                        }}
                        className="oa-press h-9 pl-3 pr-8 text-xs font-medium rounded-[var(--radius-sm)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] text-[var(--color-text)] appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] cursor-pointer"
                      >
                        <option value="all">Semua Tahun</option>
                        {availableYears.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="w-3.5 h-3.5 text-[var(--color-text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                    </div>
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
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleToggleArchiveSort('date')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--color-text)] transition-colors cursor-pointer"
                              >
                                <span>Hari &amp; Tanggal</span>
                                {renderArchiveSortIcon('date')}
                              </button>
                            </th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleToggleArchiveSort('shiftCount')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--color-text)] transition-colors cursor-pointer"
                              >
                                <span>Shift</span>
                                {renderArchiveSortIcon('shiftCount')}
                              </button>
                            </th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleToggleArchiveSort('assignedCount')}
                                className="inline-flex items-center gap-1.5 hover:text-[var(--color-text)] transition-colors cursor-pointer"
                              >
                                <span>Penugasan</span>
                                {renderArchiveSortIcon('assignedCount')}
                              </button>
                            </th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap text-right">
                              Aksi
                            </th>
                          </tr>
                        </thead>
                        <tbody
                          ref={archiveTbodyRef}
                          className="divide-y divide-[var(--color-border)] bg-[var(--color-bg)]"
                        >
                          {displayedArchives.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-8 px-4 text-center bg-[var(--color-bg)]">
                                <div className="flex flex-col items-center text-center gap-3">
                                  <StoryIllustration variant="empty" className="w-32" />
                                  <p className="text-xs text-[var(--color-text-muted)]">
                                    Tidak ada arsip pada filter bulan dan tahun yang dipilih.
                                  </p>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      setSelectedMonth('all');
                                      setSelectedYear('all');
                                      setArchivePage(1);
                                    }}
                                  >
                                    Reset Filter
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            displayedArchives.map((item) => (
                            <tr
                              key={item.date}
                              data-row-key={item.date}
                              className="group relative will-change-transform"
                            >
                              <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)] transition-colors font-medium text-[var(--color-text)] whitespace-nowrap">
                                {formatIndoDayDate(item.date, item.dayLabel)}
                              </td>
                              <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)] transition-colors text-xs text-[var(--color-text-muted)] whitespace-nowrap tabular-nums">
                                {item.shiftCount} shift
                              </td>
                              <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)] transition-colors text-xs text-[var(--color-text-muted)] whitespace-nowrap tabular-nums">
                                {item.assignedCount} penugasan
                              </td>
                              <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)] transition-colors text-right whitespace-nowrap">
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
                          ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Pagination bar (6 items per page = 1 work week) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
                      <span>
                        Menampilkan <strong className="font-mono text-[var(--color-text)]">{rangeStart}–{rangeEnd}</strong> dari{' '}
                        <strong className="font-mono text-[var(--color-text)]">{filteredSortedArchives.length}</strong> data · Halaman{' '}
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

            {activeTab === 'logs' && (
              <section key="tab-logs" className="oa-tab-panel space-y-5 text-left">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--color-border)]">
                  <h2 className="text-base font-semibold text-[var(--color-text)]">
                    Log Absensi &amp; Lokasi
                  </h2>
                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <div className="relative flex-1 sm:w-64">
                      <Search
                        className="w-3.5 h-3.5 text-[var(--color-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={logSearch}
                        onChange={(e) => setLogSearch(e.target.value)}
                        placeholder="Cari nama, tanggal, atau status..."
                        aria-label="Cari log absensi"
                        className="w-full h-9 pl-8 pr-3 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                      />
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      loading={loadingLogs}
                      loadingLabel="Memuat..."
                      onClick={() => void loadAttendanceLogs(logPage)}
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Muat Ulang
                    </Button>
                  </div>
                </div>

                {loadingLogs && logRows.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--color-text-muted)]">
                    Memuat log absensi...
                  </p>
                ) : logRows.length === 0 ? (
                  <div className="py-8 flex flex-col items-center text-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/40">
                    <StoryIllustration variant="empty" className="w-36" />
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Belum ada riwayat absensi yang tercatat.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--color-border)]">
                      <table className="w-full text-left text-sm border-collapse">
                        <thead className="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Nama</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Tanggal</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Metode</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Masuk</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Status</th>
                            <th className="py-2.5 px-4 font-semibold whitespace-nowrap text-right">Lokasi</th>
                          </tr>
                        </thead>
                        <tbody
                          ref={logTbodyRef}
                          className="divide-y divide-[var(--color-border)] bg-[var(--color-bg)]"
                        >
                          {displayedLogRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={6}
                                className="py-8 px-4 text-center text-xs text-[var(--color-text-muted)] bg-[var(--color-bg)]"
                              >
                                Tidak ada data log yang cocok dengan pencarian.
                              </td>
                            </tr>
                          ) : (
                            displayedLogRows.map((row) => (
                              <tr
                                key={row.id}
                                data-row-key={row.id}
                                className="group relative will-change-transform"
                              >
                                <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)]/60 transition-colors font-medium text-[var(--color-text)] whitespace-nowrap">
                                  <span>{row.memberName}</span>
                                  <span className="ml-2 font-mono text-[11px] text-[var(--color-text-subtle)]">
                                    {row.memberCode}
                                  </span>
                                </td>
                                <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)]/60 transition-colors text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                                  {row.dayDateLabel}
                                </td>
                                <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)]/60 transition-colors text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                                  {formatLogSource(row.source)}
                                </td>
                                <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)]/60 transition-colors font-mono text-xs tabular-nums whitespace-nowrap">
                                  {row.checkInTime}
                                </td>
                                <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)]/60 transition-colors whitespace-nowrap">
                                  {row.status === 'on_time' ? (
                                    <Badge variant="success" label="Tepat waktu" />
                                  ) : (
                                    <Badge variant="warning" label="Terlambat" />
                                  )}
                                </td>
                                <td className="py-3 px-4 bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)]/60 transition-colors whitespace-nowrap text-right">
                                  {hasValidLocation(row) ? (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setSelectedLocationRow(row)}
                                    >
                                      <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                      Lihat detail lokasi
                                    </Button>
                                  ) : (
                                    <span className="text-xs text-[var(--color-text-subtle)]">
                                      Tidak tercatat
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
                      <span>
                        Menampilkan <strong className="font-mono text-[var(--color-text)]">{filteredLogRows.length}</strong> dari{' '}
                        <strong className="font-mono text-[var(--color-text)]">{logTotal}</strong> catatan · Halaman{' '}
                        <strong className="font-mono text-[var(--color-text)]">{logPage}</strong> / {totalLogPages}
                      </span>
                      {totalLogPages > 1 && (
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={logPage <= 1 || loadingLogs}
                            onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                          >
                            <ChevronLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            Sebelumnya
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={logPage >= totalLogPages || loadingLogs}
                            onClick={() => setLogPage((p) => Math.min(totalLogPages, p + 1))}
                          >
                            Berikutnya
                            <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {atControlLogs.length > 0 && (
                  <div className="pt-4 border-t border-[var(--color-border)] space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                      Riwayat Pemegang Kendali Admin (AT)
                    </h3>
                    <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] divide-y divide-[var(--color-border)] bg-[var(--color-bg)]">
                      {atControlLogs.slice(0, 10).map((entry) => (
                        <div
                          key={entry.id}
                          className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-medium text-[var(--color-text)] truncate">
                              {entry.target}
                            </span>
                            {entry.action === 'ADMIN_COMPENSATION_MODE' ? (
                              <Badge variant="warning" label="Kompensasi · AT belum hadir" />
                            ) : entry.action === 'ADMIN_AT_RECLAIMED_CONTROL' ? (
                              <Badge variant="success" label="AT scan QR · ambil kendali" />
                            ) : !entry.scheduled ? (
                              <Badge variant="warning" label="Tanpa absen" />
                            ) : null}
                          </div>
                          <span className="font-mono text-[11px] text-[var(--color-text-subtle)] shrink-0">
                            {new Date(entry.createdAt).toLocaleString('id-ID')}
                          </span>
                        </div>
                      ))}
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
                      Sebelum menghapus, sistem akan mengunduh <strong>cadangan JSON otomatis</strong>{' '}
                      seluruh jadwal dan arsip. Setelah itu seluruh data asisten, jadwal, absensi,
                      arsip, dan log akan dihapus, menyisakan akun admin yang otomatis direset ke
                      nama pengguna <strong className="font-mono text-[var(--color-text)]">admin</strong>{' '}
                      dan kata sandi{' '}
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
                    Hapus &amp; Reset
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
              Konfirmasi &amp; Hapus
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

      {/* Location Detail Modal */}
      <Modal
        open={selectedLocationRow !== null}
        variant="info"
        mode="dialog"
        onClose={() => setSelectedLocationRow(null)}
        title="Detail Lokasi Absensi"
        description={
          selectedLocationRow
            ? `${selectedLocationRow.memberName} (${selectedLocationRow.memberCode}) · ${selectedLocationRow.dayDateLabel}`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setSelectedLocationRow(null)}>
              Tutup
            </Button>
            {selectedLocationRow && hasValidLocation(selectedLocationRow) && (
              <a
                href={`https://www.google.com/maps?q=${encodeURIComponent(
                  `${selectedLocationRow.locationLat},${selectedLocationRow.locationLng}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="oa-press inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[var(--radius-md)] bg-[var(--color-accent)] text-[var(--color-accent-text)] text-xs font-medium hover:opacity-90 transition-opacity"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Buka di Google Maps
              </a>
            )}
          </>
        }
      >
        {selectedLocationRow && hasValidLocation(selectedLocationRow) && (() => {
          const lat = Number(selectedLocationRow.locationLat);
          const lng = Number(selectedLocationRow.locationLng);
          const delta = 0.004;
          const osmSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(
            `${lng - delta},${lat - delta},${lng + delta},${lat + delta}`
          )}&layer=mapnik&marker=${encodeURIComponent(`${lat},${lng}`)}`;
          return (
            <div className="space-y-4 text-left">
              <div className="flex items-start gap-3 p-3.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/70">
                <div className="w-9 h-9 rounded-full bg-[var(--color-accent)]/12 border border-[var(--color-accent)]/30 flex items-center justify-center text-[var(--color-accent)] shrink-0">
                  <MapPin className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="space-y-0.5 text-xs min-w-0">
                  <p className="font-mono font-semibold text-[var(--color-text)]">
                    {lat.toFixed(6)}, {lng.toFixed(6)}
                  </p>
                  <p className="text-[var(--color-text-muted)]">
                    Jam masuk: <strong className="font-mono text-[var(--color-text)]">{selectedLocationRow.checkInTime}</strong>
                    {typeof selectedLocationRow.locationAccuracy === 'number' &&
                      Number.isFinite(selectedLocationRow.locationAccuracy) && (
                        <>
                          {' '}· Akurasi <strong className="font-mono text-[var(--color-text)]">±{Math.round(selectedLocationRow.locationAccuracy)} m</strong>
                        </>
                      )}
                  </p>
                  {selectedLocationRow.locationCapturedAt && (
                    <p className="text-[11px] text-[var(--color-text-subtle)]">
                      Terekam: {new Date(selectedLocationRow.locationCapturedAt).toLocaleString('id-ID')}
                    </p>
                  )}
                </div>
              </div>

              <div className="overflow-hidden rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-muted)] aspect-[16/10]">
                <iframe
                  title={`Peta lokasi absensi ${selectedLocationRow.memberName}`}
                  src={osmSrc}
                  className="w-full h-full border-0"
                  loading="lazy"
                />
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}

