import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react';
import jsQR from 'jsqr';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  GraduationCap,
  Home,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  Paperclip,
  QrCode,
  RefreshCw,
  ScanLine,
  Shield,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { AtLateConfirmModal } from '../components/AtLateConfirmModal';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { LiveClock } from '../components/ui/LiveClock';
import { Modal } from '../components/ui/Modal';
import { OfflineIndicator } from '../components/ui/OfflineIndicator';
import { PWAInstallButton } from '../components/ui/PWAInstallButton';
import { StoryIllustration } from '../components/ui/StoryIllustration';
import { Table } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import {
  formatIndonesianDayDate,
  getCurrentWeekdayKey,
  type ScheduleSopConfig,
} from '../config/scheduleSopConfig';
import type { UserPortalConfig } from '../config/userPortalConfig';
import { apiDownload, apiRequest, ApiError } from '../services/api';
import { fetchAndCache, getCachedData } from '../services/clientCache';
import { useTheme } from '../theme/ThemeContext';
import { getOrCreateDeviceId } from '../utils/deviceId';

type UserPageId = 'home' | 'history' | 'requests' | 'profile_extra' | 'security';

interface PortalNavItem {
  id: UserPageId;
  label: string;
  Icon: ComponentType<{ className?: string }>;
  visible: boolean;
}

interface SubTabItem<T extends string> {
  id: T;
  label: string;
  visible: boolean;
}

interface UserRequestRow {
  id: number;
  memberId: number;
  category:
    | 'leave'
    | 'sick'
    | 'annual_leave'
    | 'correction'
    | 'overtime'
    | 'session_leave'
    | 'rfid_issue';
  title: string;
  targetDate: string;
  dayDateLabel: string;
  requestedTime: string;
  courseName: string;
  reason: string;
  attachmentName: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string;
  reviewedAt: string | null;
  createdAt: string;
}

interface AnnouncementRow {
  id: number;
  title: string;
  body: string;
  isActive: boolean;
  createdAt: string;
}

interface MemberNotificationRow {
  id: number;
  memberId: number;
  title: string;
  body: string;
  category: 'message' | 'request_update';
  isRead: boolean;
  createdAt: string;
}

interface QrAttendResult {
  action: 'check_in' | 'check_out';
  attendanceId: number;
  member: { id: number; name: string; code: string };
  timeLabel: string;
  dateLabel: string;
  status: 'on_time' | 'late';
  lateAppealCreated?: boolean;
  reclaimedAtControl?: boolean;
}

interface UserPortalSnapshot {
  profile: {
    memberId: number;
    name: string;
    code: string;
    rfidUid: string;
    username: string;
    hasPin: boolean;
    leaveQuota: number;
    classOrDept: string;
    advisorOrSupervisor: string;
    boundDeviceId: string;
    boundDeviceLabel: string;
    boundAt: string | null;
  };
  today: {
    isoDate: string;
    dayDateLabel: string;
    state: 'not_checked_in' | 'checked_in' | 'completed';
    checkInTime: string;
    checkOutTime: string;
    attendanceStatus: 'on_time' | 'late' | null;
    workMinutes: number;
  };
  month: string;
  monthlySummary: {
    presentDays: number;
    onTimeDays: number;
    lateDays: number;
    approvedLeaveDays: number;
    totalWorkMinutes: number;
    overtimeMinutes: number;
  };
  history: Array<{
    id: number;
    date: string;
    dayDateLabel: string;
    checkInTime: string;
    checkOutTime: string;
    status: 'on_time' | 'late';
    source: string;
    note: string | null;
  }>;
  requests: UserRequestRow[];
  announcements: AnnouncementRow[];
  notifications: MemberNotificationRow[];
  unreadNotificationCount: number;
}

function formatDuration(mins: number): string {
  if (!Number.isFinite(mins) || mins <= 0) return '0j 0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}j ${m}m`;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function UserStatsCarousel({
  items,
}: {
  items: Array<{ label: string; value: string | number }>;
}) {
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (items.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % items.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [items.length]);

  const safeIdx = items.length > 0 ? activeIdx % items.length : 0;
  const activeItem = items[safeIdx];

  return (
    <>
      {/* Mobile: 1-card auto-sliding carousel with indicator dots */}
      {activeItem && (
        <div className="sm:hidden space-y-2.5">
          <Card>
            <p className="text-xs font-medium text-[var(--color-text-muted)]">
              {activeItem.label}
            </p>
            <p className="mt-1.5 text-3xl font-bold font-mono tabular-nums text-[var(--color-text)]">
              {activeItem.value}
            </p>
          </Card>
          <div
            className="flex items-center justify-center gap-1.5"
            role="tablist"
            aria-label="Indikator statistik kehadiran"
          >
            {items.map((item, idx) => (
              <button
                key={item.label}
                type="button"
                role="tab"
                aria-selected={idx === safeIdx}
                aria-label={item.label}
                onClick={() => setActiveIdx(idx)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === safeIdx
                    ? 'w-5 bg-[var(--color-accent)]'
                    : 'w-1.5 bg-[var(--color-border-strong)] hover:bg-[var(--color-text-subtle)]'
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Desktop: 4-column grid */}
      <div className="hidden sm:grid sm:grid-cols-4 gap-3">
        {items.map((item) => (
          <Card key={item.label}>
            <p className="text-xs text-[var(--color-text-muted)]">{item.label}</p>
            <p className="mt-1 text-2xl font-bold font-mono tabular-nums">{item.value}</p>
          </Card>
        ))}
      </div>
    </>
  );
}

function SubTabBar<T extends string>({
  tabs,
  activeId,
  onSelect,
}: {
  tabs: Array<SubTabItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
}) {
  const visible = tabs.filter((t) => t.visible);
  if (visible.length <= 1) return null;

  return (
    <div
      role="tablist"
      className="inline-flex items-center gap-1 p-1 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)] max-w-full overflow-x-auto"
    >
      {visible.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

function UserCapsuleDock({
  items,
  activePage,
  isAdminPreview,
  onSelect,
  onExit,
  compact = false,
}: {
  items: PortalNavItem[];
  activePage: UserPageId;
  isAdminPreview: boolean;
  onSelect: (id: UserPageId) => void;
  onExit: () => void;
  compact?: boolean;
}) {
  const btnSize = compact ? 'w-8 h-8' : 'w-9 h-9';
  const iconSize = compact ? 'w-3.5 h-3.5' : 'w-4 h-4';
  const exitLabel = isAdminPreview ? 'Kembali ke Admin' : 'Keluar';
  const ExitIcon = isAdminPreview ? ArrowLeft : LogOut;

  return (
    <nav
      aria-label="Navigasi Kapsul Portal User"
      className="inline-flex items-center gap-0.5 p-1 rounded-full bg-[var(--color-bg)] border border-[var(--color-border-strong)] shadow-sm max-w-full overflow-x-auto"
    >
      {items.map((item) => {
        const Icon = item.Icon;
        const active = activePage === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            onClick={() => onSelect(item.id)}
            className={`${btnSize} flex items-center justify-center rounded-full transition-colors cursor-pointer shrink-0 ${
              active
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)]'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
            }`}
          >
            <Icon className={iconSize} aria-hidden="true" />
          </button>
        );
      })}

      <span className="w-px h-4 mx-1 bg-[var(--color-border)] shrink-0" aria-hidden="true" />
      <button
        type="button"
        title={exitLabel}
        aria-label={exitLabel}
        onClick={onExit}
        className={`${btnSize} flex items-center justify-center rounded-full text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0`}
      >
        <ExitIcon className={iconSize} aria-hidden="true" />
      </button>
    </nav>
  );
}

export interface UserPortalWireframeProps {
  config: UserPortalConfig;
  scheduleConfig?: ScheduleSopConfig;
  aslabMode?: boolean;
  isAdminPreview?: boolean;
  initialOpenScanner?: boolean;
  onScannerOpened?: () => void;
  onExit: () => void;
}

export function UserPortalWireframe({
  config,
  scheduleConfig,
  aslabMode = false,
  isAdminPreview = false,
  initialOpenScanner = false,
  onScannerOpened,
  onExit,
}: UserPortalWireframeProps) {
  const { pushToast } = useToast();
  const { draftTheme } = useTheme();

  const [activePage, setActivePage] = useState<UserPageId>('home');
  const [monthFilter, setMonthFilter] = useState(() => getLocalTodayIso().slice(0, 7));
  const [snapshot, setSnapshot] = useState<UserPortalSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [previewCheckedOverride, setPreviewCheckedOverride] = useState<boolean | null>(null);

  // In-page sub-tab states
  const [homeSubTab, setHomeSubTab] = useState<'summary' | 'notifications' | 'announcements'>('summary');
  const [historySubTab, setHistorySubTab] = useState<'daily' | 'recap'>('daily');
  const [requestSubTab, setRequestSubTab] = useState<'leave' | 'correction' | 'status'>('leave');
  const [studentExtraTab, setStudentExtraTab] = useState<'card' | 'notes' | 'parent'>('card');
  const [uniExtraTab, setUniExtraTab] = useState<'eligibility' | 'classes'>('eligibility');
  const [profileSubTab, setProfileSubTab] = useState<'info' | 'password'>('info');

  // Leave request form state
  const [leaveCategory, setLeaveCategory] = useState<'leave' | 'sick' | 'annual_leave' | 'session_leave'>(() =>
    config.profileType === 'student'
      ? 'sick'
      : config.profileType === 'university'
        ? 'session_leave'
        : 'leave'
  );
  const [leaveDate, setLeaveDate] = useState(() => getLocalTodayIso());
  const [leaveCourse, setLeaveCourse] = useState('Basis Data Lanjut');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveAttachment, setLeaveAttachment] = useState('');
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);

  // Correction / overtime form state
  const [corrCategory, setCorrCategory] = useState<'correction' | 'overtime'>('correction');
  const [corrDate, setCorrDate] = useState(() => getLocalTodayIso());
  const [corrTime, setCorrTime] = useState('17:15');
  const [corrReason, setCorrReason] = useState('');
  const [corrSubmitting, setCorrSubmitting] = useState(false);

  // Security update form state
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [secSubmitting, setSecSubmitting] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);

  // Camera QR scanner modal state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [qrPhase, setQrPhase] = useState<'scanning' | 'verifying' | 'success' | 'error'>('scanning');
  const [qrErrorMsg, setQrErrorMsg] = useState<string | null>(null);
  const [qrCameraError, setQrCameraError] = useState<string | null>(null);
  const [manualQrToken, setManualQrToken] = useState('');
  const [qrAttendResult, setQrAttendResult] = useState<QrAttendResult | null>(null);
  const [locationState, setLocationState] = useState<
    'idle' | 'requesting' | 'granted' | 'denied' | 'unsupported'
  >('idle');
  const [locationCoords, setLocationCoords] = useState<{
    lat: number;
    lng: number;
    accuracy: number | null;
    capturedAt: string;
  } | null>(null);

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showLockInfo, setShowLockInfo] = useState(false);

  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const submittingQrRef = useRef<boolean>(false);
  const scanStartedAtRef = useRef<number>(0);
  const locationRef = useRef<{
    lat: number;
    lng: number;
    accuracy: number | null;
    capturedAt: string;
  } | null>(null);

  const requestLocationFix = useCallback(async (timeoutMs = 5000) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationState('unsupported');
      return null;
    }
    setLocationState('requesting');
    return new Promise<{
      lat: number;
      lng: number;
      accuracy: number | null;
      capturedAt: string;
    } | null>((resolve) => {
      let settled = false;
      const done = (
        value: {
          lat: number;
          lng: number;
          accuracy: number | null;
          capturedAt: string;
        } | null
      ) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const timer = window.setTimeout(() => {
        setLocationState((prev) => (prev === 'requesting' ? 'idle' : prev));
        done(locationRef.current);
      }, timeoutMs);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(timer);
          const fix = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy)
              ? Math.round(pos.coords.accuracy)
              : null,
            capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
          };
          locationRef.current = fix;
          setLocationCoords(fix);
          setLocationState('granted');
          done(fix);
        },
        (err) => {
          window.clearTimeout(timer);
          if (err.code === err.PERMISSION_DENIED) {
            setLocationState('denied');
          } else {
            setLocationState((prev) => (prev === 'granted' ? 'granted' : 'idle'));
          }
          done(null);
        },
        {
          enableHighAccuracy: true,
          timeout: Math.max(2000, timeoutMs - 200),
          maximumAge: 60_000,
        }
      );
    });
  }, []);

  const has = (key: string) => Boolean(config.features[key]);
  const profile = config.profileType;

  const stopCamera = useCallback(() => {
    try {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // ignore track stop errors on mobile browsers
          }
        });
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    } catch {
      // ignore camera cleanup errors
    }
  }, []);

  const loadSnapshot = useCallback(
    async (targetMonth: string, silent = false) => {
      const cacheKey = `user_portal:${isAdminPreview ? 'preview' : 'user'}:${targetMonth}`;
      const cached = !silent ? getCachedData<UserPortalSnapshot>(cacheKey) : null;
      if (cached) {
        setSnapshot(cached);
        setNewUsername((prev) => prev || cached.profile.username || '');
        setLoading(false);
      } else if (!silent) {
        setLoading(true);
      }
      try {
        const endpoint = isAdminPreview
          ? `/user/preview?month=${encodeURIComponent(targetMonth)}`
          : `/user/portal?month=${encodeURIComponent(targetMonth)}`;
        const authScope = isAdminPreview ? 'admin' : 'user';
        const res = await fetchAndCache<UserPortalSnapshot>(cacheKey, endpoint, {
          authScope,
          force: silent,
        });
        setSnapshot(res.data);
        setNewUsername((prev) => prev || res.data.profile.username || '');
      } catch (err) {
        if (!silent && !cached) {
          pushToast({
            type: 'error',
            title: 'Gagal memuat data portal',
            message: err instanceof ApiError ? err.message : undefined,
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isAdminPreview, pushToast]
  );

  useEffect(() => {
    void loadSnapshot(monthFilter);
  }, [loadSnapshot, monthFilter]);

  // Automatically reload snapshot when the calendar day rolls over so user can check in again on the next day
  useEffect(() => {
    const timer = window.setInterval(() => {
      const localToday = getLocalTodayIso();
      if (snapshot?.today.isoDate && localToday !== snapshot.today.isoDate) {
        const nextMonth = localToday.slice(0, 7);
        if (nextMonth !== monthFilter) {
          setMonthFilter(nextMonth);
        } else {
          void loadSnapshot(monthFilter, true);
        }
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadSnapshot, monthFilter, snapshot?.today.isoDate]);

  const todayWeekdayKey = getCurrentWeekdayKey();
  const isSundayHoliday = todayWeekdayKey === 'sun';
  const isCustomHoliday = Boolean(scheduleConfig?.schedule.isHolidayOverride);
  const isNonOperationalDay = Boolean(
    !aslabMode &&
      scheduleConfig?.schedule.enforceClosedState &&
      !scheduleConfig.schedule.activeDays[todayWeekdayKey]
  );
  const isHolidayDay = isSundayHoliday || isCustomHoliday || isNonOperationalDay;
  const holidayMessage = isSundayHoliday
    ? 'Ups, sepertinya kamu terlalu rajin sampai harus membuka absen di hari Minggu.'
    : 'Ups, sepertinya kamu terlalu rajin sampai harus membuka absen di hari libur.';

  const aslabAlreadyAttendedToday =
    aslabMode && Boolean(snapshot?.today && snapshot.today.state !== 'not_checked_in');

  const openQrScanner = useCallback(() => {
    if (isHolidayDay) {
      pushToast({
        type: 'info',
        title: isSundayHoliday ? 'Hari Minggu · Libur' : 'Hari Libur',
        message: holidayMessage,
      });
      return;
    }
    if (aslabAlreadyAttendedToday) {
      pushToast({
        type: 'info',
        title: 'Sudah absen hari ini',
        message: 'Anda baru dapat melakukan absen kembali setelah berganti hari.',
      });
      return;
    }
    submittingQrRef.current = false;
    scanStartedAtRef.current = Date.now();
    setQrPhase('scanning');
    setQrErrorMsg(null);
    setQrAttendResult(null);
    setManualQrToken('');
    setScannerOpen(true);
    void requestLocationFix(6000);
  }, [aslabAlreadyAttendedToday, holidayMessage, isHolidayDay, isSundayHoliday, pushToast, requestLocationFix]);

  useEffect(() => {
    if (initialOpenScanner && !isAdminPreview) {
      openQrScanner();
      onScannerOpened?.();
    }
  }, [initialOpenScanner, isAdminPreview, openQrScanner, onScannerOpened]);

  const submitQrToken = useCallback(
    async (scannedToken: string) => {
      const cleanToken = scannedToken.trim();
      if (!cleanToken || submittingQrRef.current) return;
      submittingQrRef.current = true;
      stopCamera();

      if (isAdminPreview) {
        submittingQrRef.current = false;
        setQrPhase('error');
        setQrErrorMsg(
          'Anda sedang dalam Mode Pratinjau Admin. Login menggunakan akun User agar absensi QR tercatat ke database.'
        );
        return;
      }

      setQrPhase('verifying');
      setQrErrorMsg(null);
      try {
        let capturedLocation = locationRef.current;
        const isStale =
          !capturedLocation ||
          Date.now() - new Date(capturedLocation.capturedAt).getTime() > 2 * 60_000;
        if (isStale && locationState !== 'denied' && locationState !== 'unsupported') {
          capturedLocation = await requestLocationFix(2500);
        }
        const res = await apiRequest<QrAttendResult>('/user/qr-attend', {
          method: 'POST',
          authScope: 'user',
          body: {
            token: cleanToken,
            deviceId: getOrCreateDeviceId(),
            scanStartedAt: scanStartedAtRef.current || Date.now(),
            ...(capturedLocation ? { location: capturedLocation } : {}),
          },
        });
        const attendData = res.data;
        setQrAttendResult(attendData);
        setQrPhase('success');
        setManualQrToken('');
        setSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            today: {
              ...prev.today,
              state: attendData.action === 'check_out' ? 'completed' : 'checked_in',
              checkInTime:
                attendData.action === 'check_in'
                  ? attendData.timeLabel || prev.today.checkInTime
                  : prev.today.checkInTime,
              checkOutTime:
                attendData.action === 'check_out'
                  ? attendData.timeLabel || prev.today.checkOutTime
                  : prev.today.checkOutTime,
              attendanceStatus: attendData.status || prev.today.attendanceStatus,
            },
          };
        });
        if (attendData.reclaimedAtControl) {
          pushToast({
            type: 'success',
            title: 'Kehadiran AT tercatat',
            message: `${attendData.member?.name || 'AT'} · ${attendData.timeLabel || ''} · Kendali admin berhasil diambil alih.`,
          });
        } else if (attendData.lateAppealCreated) {
          pushToast({
            type: 'warning',
            title: 'Menunggu konfirmasi keterlambatan',
            message:
              'Login/scan terdeteksi sebelum batas waktu namun submit masuk terlambat (indikasi jaringan lambat). Permintaan telah dikirim ke Admin.',
          });
        } else {
          pushToast({
            type: 'success',
            title: attendData.action === 'check_in' ? 'Absen masuk berhasil' : 'Absen pulang berhasil',
            message: `${attendData.member?.name || 'Anggota'} · ${attendData.timeLabel || ''}`,
          });
        }
        void loadSnapshot(monthFilter, true).catch(() => {});
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : 'Gagal memverifikasi QR Code. Pastikan QR terbaru dari Kiosk.';
        setQrErrorMsg(msg);
        setQrPhase('error');
      } finally {
        submittingQrRef.current = false;
      }
    },
    [isAdminPreview, loadSnapshot, locationState, monthFilter, pushToast, requestLocationFix, stopCamera]
  );

  useEffect(() => {
    if (!scannerOpen || qrPhase !== 'scanning') {
      stopCamera();
      return undefined;
    }

    let cancelled = false;
    setQrCameraError(null);

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setQrCameraError(
          'Browser tidak mendukung akses kamera atau izin diblokir. Gunakan input kode QR di bawah.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              aspectRatio: { ideal: 1 },
              width: { ideal: 720 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const scanFrame = () => {
          if (cancelled || submittingQrRef.current) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (video && canvas && video.readyState >= video.HAVE_CURRENT_DATA) {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            if (vw > 0 && vh > 0) {
              try {
                // Crop center square to match the 1:1 square viewfinder and keep canvas lightweight on mobile
                const side = Math.min(vw, vh);
                const sx = Math.floor((vw - side) / 2);
                const sy = Math.floor((vh - side) / 2);
                const targetSize = Math.min(side, 480);
                canvas.width = targetSize;
                canvas.height = targetSize;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(video, sx, sy, side, side, 0, 0, targetSize, targetSize);
                  const imgData = ctx.getImageData(0, 0, targetSize, targetSize);
                  const code = jsQR(imgData.data, targetSize, targetSize, {
                    inversionAttempts: 'attemptBoth',
                  });
                  if (code?.data) {
                    void submitQrToken(code.data);
                    return;
                  }
                }
              } catch {
                // Ignore transient frame read errors on mobile WebView / Safari
              }
            }
          }
          rafRef.current = window.requestAnimationFrame(scanFrame);
        };

        rafRef.current = window.requestAnimationFrame(scanFrame);
      } catch {
        if (!cancelled) {
          setQrCameraError(
            'Kamera tidak tersedia atau izin ditolak. Anda tetap dapat menempel kode QR Kiosk di bawah.'
          );
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [qrPhase, scannerOpen, stopCamera, submitQrToken]);

  const showHistoryRecap =
    has('recap') ||
    (profile === 'student' && has('student_semester_recap')) ||
    (profile === 'university' && (has('uni_course_attendance') || has('uni_attendance_pct'))) ||
    (profile === 'employee' && has('emp_monthly_recap'));

  const showHistoryPage = profile !== 'employee' && (has('history') || showHistoryRecap);

  const showLeaveForm =
    has('leave') ||
    (profile === 'student' && has('student_sick_letter')) ||
    (profile === 'university' && has('uni_session_leave')) ||
    (profile === 'employee' && has('emp_leave_quota'));

  const showCorrectionForm =
    (profile === 'employee' && (has('emp_correction') || has('emp_overtime'))) ||
    (profile === 'university' &&
      (has('uni_session_correction') || has('uni_makeup_attendance')));

  const showRequestsPage = showLeaveForm || showCorrectionForm;

  const showExtraPage =
    (profile === 'student' &&
      (has('student_lateness_points') ||
        has('student_homeroom_notes') ||
        has('student_digital_card') ||
        has('student_parent_access'))) ||
    (profile === 'university' &&
      (has('uni_exam_eligibility') || has('uni_enrolled_classes')));

  const extraPageLabel = profile === 'student' ? 'Kelas & Kartu' : 'Perkuliahan';

  const allNavItems: PortalNavItem[] = [
    { id: 'home', label: 'Beranda', Icon: Home, visible: true },
    { id: 'history', label: 'Riwayat & Rekap', Icon: Calendar, visible: showHistoryPage },
    { id: 'requests', label: 'Pengajuan', Icon: FileText, visible: showRequestsPage },
    { id: 'profile_extra', label: extraPageLabel, Icon: GraduationCap, visible: showExtraPage },
    { id: 'security', label: 'Profil', Icon: Shield, visible: has('profile') },
  ];
  const navItems = allNavItems.filter((item) => item.visible);

  const safeActivePage = navItems.some((item) => item.id === activePage) ? activePage : 'home';

  const isSidebarMode = draftTheme.navMode === 'sidebar';
  const isCapsuleTop = draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'top';
  const isCapsuleBottom =
    draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'bottom';

  const actualCheckedIn =
    snapshot?.today.state === 'checked_in' || snapshot?.today.state === 'completed';
  const hasCheckedIn =
    isAdminPreview && previewCheckedOverride !== null
      ? previewCheckedOverride
      : actualCheckedIn;

  const handleSubmitLeave = async () => {
    if (isAdminPreview) {
      pushToast({
        type: 'info',
        title: 'Mode Pratinjau Admin',
        message: 'Masuk sebagai pengguna (contoh: user1) untuk mengirim pengajuan ke database.',
      });
      return;
    }
    if (!leaveDate || leaveReason.trim().length < 3) {
      pushToast({
        type: 'warning',
        title: 'Lengkapi formulir',
        message: 'Tanggal dan alasan pengajuan (min. 3 karakter) wajib diisi.',
      });
      return;
    }

    const titleMap = {
      leave: 'Pengajuan Izin',
      sick: 'Surat Keterangan Sakit',
      annual_leave: 'Cuti Tahunan',
      session_leave: 'Izin Pertemuan Kuliah',
    };

    setLeaveSubmitting(true);
    try {
      await apiRequest('/user/requests', {
        method: 'POST',
        authScope: 'user',
        body: {
          category: leaveCategory,
          title: titleMap[leaveCategory],
          targetDate: leaveDate,
          courseName: profile === 'university' ? leaveCourse.trim() : '',
          reason: leaveReason.trim(),
          attachmentName: leaveAttachment,
        },
      });
      setLeaveReason('');
      setLeaveAttachment('');
      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = '';
      }
      pushToast({
        type: 'success',
        title: 'Pengajuan terkirim',
        message: 'Menunggu persetujuan Admin.',
      });
      setRequestSubTab('status');
      await loadSnapshot(monthFilter, true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengirim pengajuan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLeaveSubmitting(false);
    }
  };

  const handleSubmitCorrection = async () => {
    if (isAdminPreview) {
      pushToast({
        type: 'info',
        title: 'Mode Pratinjau Admin',
        message: 'Masuk sebagai pengguna (contoh: user1) untuk mengirim koreksi ke database.',
      });
      return;
    }
    if (!corrDate || corrReason.trim().length < 3) {
      pushToast({
        type: 'warning',
        title: 'Lengkapi formulir',
        message: 'Tanggal dan alasan koreksi (min. 3 karakter) wajib diisi.',
      });
      return;
    }

    setCorrSubmitting(true);
    try {
      await apiRequest('/user/requests', {
        method: 'POST',
        authScope: 'user',
        body: {
          category: corrCategory,
          title: corrCategory === 'overtime' ? 'Pengajuan Lembur' : 'Koreksi Absensi',
          targetDate: corrDate,
          requestedTime: corrTime,
          reason: corrReason.trim(),
        },
      });
      setCorrReason('');
      pushToast({
        type: 'success',
        title: 'Pengajuan koreksi terkirim',
        message: 'Menunggu persetujuan Admin.',
      });
      setRequestSubTab('status');
      await loadSnapshot(monthFilter, true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengirim pengajuan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setCorrSubmitting(false);
    }
  };

  const handleSaveSecurity = async () => {
    if (isAdminPreview) {
      pushToast({
        type: 'info',
        title: 'Mode Pratinjau Admin',
        message: 'Gunakan tab Anggota di Panel Admin untuk mengubah kredensial user.',
      });
      return;
    }
    const currentUsername = snapshot?.profile.username || '';
    const changedUsername =
      newUsername.trim() && newUsername.trim() !== currentUsername ? newUsername.trim() : '';

    if (!changedUsername && !newPassword && !newPin) {
      pushToast({
        type: 'warning',
        title: 'Tidak ada perubahan',
        message: 'Ubah username, isi password baru, atau masukkan PIN 4 digit baru untuk menyimpan.',
      });
      return;
    }

    setSecSubmitting(true);
    try {
      await apiRequest('/user/security', {
        method: 'PATCH',
        authScope: 'user',
        body: {
          newUsername: changedUsername || undefined,
          newPassword: newPassword || undefined,
          newPin: newPin || undefined,
        },
      });
      setNewPassword('');
      setNewPin('');
      pushToast({
        type: 'success',
        title: 'Keamanan diperbarui',
        message: 'Username, password, atau PIN baru sudah aktif.',
      });
      await loadSnapshot(monthFilter, true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan keamanan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSecSubmitting(false);
    }
  };

  const handleMarkNotificationsRead = async () => {
    if (isAdminPreview) return;
    setMarkingRead(true);
    try {
      await apiRequest('/user/notifications/read', {
        method: 'PATCH',
        authScope: 'user',
      });
      await loadSnapshot(monthFilter, true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menandai notifikasi',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setMarkingRead(false);
    }
  };

  const handlePersonalExport = async () => {
    if (isAdminPreview) {
      pushToast({
        type: 'info',
        title: 'Ekspor CSV Pribadi',
        message: 'Tersedia penuh saat login sebagai pengguna Portal.',
      });
      return;
    }
    setExportingCsv(true);
    try {
      const filename = await apiDownload(
        `/user/export?month=${encodeURIComponent(monthFilter)}`,
        `rekap-pribadi-${monthFilter}.csv`,
        'user'
      );
      pushToast({
        type: 'success',
        title: 'Ekspor CSV selesai',
        message: filename,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengekspor CSV',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setExportingCsv(false);
    }
  };

  // Sub-tab resolutions
  const notifications = snapshot?.notifications || [];
  const unreadNotificationCount = snapshot?.unreadNotificationCount ?? 0;
  const announcements = snapshot?.announcements || [];

  const homeTabs: Array<SubTabItem<'summary' | 'notifications' | 'announcements'>> = [
    { id: 'summary', label: 'Ringkasan', visible: true },
    {
      id: 'notifications',
      label:
        unreadNotificationCount > 0
          ? `Notifikasi (${unreadNotificationCount})`
          : notifications.length > 0
            ? `Notifikasi (${notifications.length})`
            : 'Notifikasi',
      visible: has('notifications'),
    },
    {
      id: 'announcements',
      label: announcements.length > 0 ? `Pengumuman (${announcements.length})` : 'Pengumuman',
      visible: has('announcements'),
    },
  ];
  const effectiveHomeTab = homeTabs.some((t) => t.visible && t.id === homeSubTab)
    ? homeSubTab
    : 'summary';

  const historyTabs: Array<SubTabItem<'daily' | 'recap'>> = [
    { id: 'daily', label: 'Riwayat Harian', visible: has('history') },
    { id: 'recap', label: 'Rekap', visible: showHistoryRecap },
  ];
  const effectiveHistoryTab = historyTabs.some((t) => t.visible && t.id === historySubTab)
    ? historySubTab
    : historyTabs.find((t) => t.visible)?.id || 'daily';

  const requestTabs: Array<SubTabItem<'leave' | 'correction' | 'status'>> = [
    { id: 'leave', label: 'Ajukan Izin', visible: showLeaveForm },
    {
      id: 'correction',
      label: profile === 'university' ? 'Koreksi & Susulan' : 'Koreksi & Lembur',
      visible: showCorrectionForm,
    },
    { id: 'status', label: 'Daftar Status', visible: true },
  ];
  const effectiveRequestTab = requestTabs.some((t) => t.visible && t.id === requestSubTab)
    ? requestSubTab
    : requestTabs.find((t) => t.visible)?.id || 'status';

  const studentTabs: Array<SubTabItem<'card' | 'notes' | 'parent'>> = [
    { id: 'card', label: 'Kartu Digital', visible: has('student_digital_card') },
    {
      id: 'notes',
      label: 'Catatan & Poin',
      visible: has('student_homeroom_notes') || has('student_lateness_points'),
    },
    { id: 'parent', label: 'Akses Wali', visible: has('student_parent_access') },
  ];
  const effectiveStudentTab = studentTabs.some((t) => t.visible && t.id === studentExtraTab)
    ? studentExtraTab
    : studentTabs.find((t) => t.visible)?.id || 'card';

  const uniTabs: Array<SubTabItem<'eligibility' | 'classes'>> = [
    { id: 'eligibility', label: 'Syarat Ujian', visible: has('uni_exam_eligibility') },
    { id: 'classes', label: 'Daftar Kelas', visible: has('uni_enrolled_classes') },
  ];
  const effectiveUniTab = uniTabs.some((t) => t.visible && t.id === uniExtraTab)
    ? uniExtraTab
    : uniTabs.find((t) => t.visible)?.id || 'eligibility';

  const profileTabs: Array<SubTabItem<'info' | 'password'>> = [
    { id: 'info', label: 'Data Diri', visible: true },
    { id: 'password', label: 'Ubah Password & PIN', visible: true },
  ];

  const ExitIcon = isAdminPreview ? ArrowLeft : LogOut;
  const exitLabel = isAdminPreview ? 'Kembali ke Admin' : 'Keluar';

  const summary = snapshot?.monthlySummary;
  const displayUsername = snapshot?.profile.username || '—';
  const displayName = snapshot?.profile.name || 'Pengguna Portal';
  const displayCode = snapshot?.profile.code || '—';

  return (
    <div className="min-h-screen bg-[var(--color-surface)] text-[var(--color-text)]">
      {aslabMode ? (
        <div className="min-h-screen flex flex-col">
          <header className="sticky top-0 z-30 bg-[var(--color-bg)] border-b border-[var(--color-border)]">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
              <LiveClock compact />
              <div className="flex items-center gap-2 shrink-0">
                <PWAInstallButton iconOnlyTutorial />
                <button
                  type="button"
                  onClick={() => setShowLockInfo(true)}
                  aria-label="Info kunci perangkat"
                  title="Akun terkunci di perangkat ini"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)] transition-colors cursor-pointer"
                >
                  <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onExit}
                  aria-label={exitLabel}
                  title={exitLabel}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:border-[var(--color-danger)] transition-colors cursor-pointer"
                >
                  <ExitIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </div>
          </header>

          <main className="flex-1 flex items-center justify-center px-4 py-8">
            {isHolidayDay ? (
              <Card className="w-full max-w-md text-center" layoutPreset="centered">
                <div className="flex flex-col items-center gap-4 py-6">
                  <StoryIllustration variant="holiday" className="w-40" />
                  <div className="space-y-1.5">
                    <h1 className="text-lg font-bold text-[var(--color-text)]">
                      {isSundayHoliday ? 'Hari Minggu · Libur' : 'Hari Libur'}
                    </h1>
                    <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
                      {holidayMessage}
                    </p>
                    {isCustomHoliday && scheduleConfig?.schedule.holidayNote && (
                      <p className="text-xs text-[var(--color-text-subtle)] pt-0.5">
                        {scheduleConfig.schedule.holidayNote}
                      </p>
                    )}
                  </div>
                  <Badge variant="warning" label="Selamat Beristirahat" />
                </div>
              </Card>
            ) : (
              <Card className="w-full max-w-md text-center" layoutPreset="centered">
                <div className="flex flex-col items-center gap-5 py-4">
                  <div className="w-14 h-14 rounded-2xl bg-[var(--color-surface-muted)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-accent)]">
                    <QrCode className="w-7 h-7" aria-hidden="true" />
                  </div>

                  <div className="space-y-1">
                    <h1 className="text-lg font-bold text-[var(--color-text)]">{displayName}</h1>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)]">
                      ID #{displayCode} · {displayUsername}
                    </p>
                  </div>

                  <div className="w-full p-3.5 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-border)] space-y-1.5">
                    {snapshot?.today && snapshot.today.state !== 'not_checked_in' ? (
                      <>
                        <div className="flex items-center justify-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-[var(--color-success)]" aria-hidden="true" />
                          <span className="text-sm font-semibold text-[var(--color-text)]">
                            Sudah Absen Hari Ini
                          </span>
                        </div>
                        <p className="text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                          Masuk: {snapshot.today.checkInTime}
                          {snapshot.today.checkOutTime !== '—'
                            ? ` · Pulang: ${snapshot.today.checkOutTime}`
                            : ''}
                        </p>
                        {snapshot.today.attendanceStatus && (
                          <div className="pt-1">
                            <Badge
                              variant={
                                snapshot.today.attendanceStatus === 'on_time' ? 'success' : 'warning'
                              }
                              label={
                                snapshot.today.attendanceStatus === 'on_time'
                                  ? 'Tepat waktu'
                                  : 'Terlambat'
                              }
                            />
                          </div>
                        )}
                        <p className="text-[11px] text-[var(--color-text-subtle)] pt-1">
                          Anda baru bisa absen kembali setelah berganti hari.
                        </p>
                      </>
                    ) : (
                      <p className="text-sm font-medium text-[var(--color-text-muted)]">
                        Hari ini belum absen. Silakan scan QR di layar Kiosk.
                      </p>
                    )}
                  </div>

                  <div className="w-full flex items-center gap-2">
                    <Button
                      size="lg"
                      className="flex-1"
                      disabled={aslabAlreadyAttendedToday}
                      onClick={openQrScanner}
                    >
                      {aslabAlreadyAttendedToday ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Sudah Absen Hari Ini
                        </>
                      ) : (
                        <>
                          <ScanLine className="w-4 h-4 shrink-0" aria-hidden="true" />
                          Scan QR Absensi
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      size="lg"
                      loading={loading}
                      onClick={() => void loadSnapshot(monthFilter)}
                      aria-label="Segarkan status absensi"
                      title="Segarkan status absensi"
                    >
                      <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </Card>
            )}
          </main>
        </div>
      ) : (
        <>
      {/* FIXED LEFT SIDEBAR (when Admin theme navMode === 'sidebar') */}
      {isSidebarMode && (
        <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-64 z-30 flex-col justify-between bg-[var(--color-bg)] border-r border-[var(--color-border)] p-4 overflow-y-auto">
          <div className="space-y-4">
            <nav className="space-y-1" aria-label="Navigasi Portal User">
              {navItems.map((item) => {
                const Icon = item.Icon;
                const active = safeActivePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActivePage(item.id)}
                    className={`w-full flex flex-row items-center gap-3 px-3 py-2 text-sm rounded-[var(--radius-md)] transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-medium'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
            <div className="px-3 text-xs text-[var(--color-text-subtle)] truncate">
              {displayName} ({displayUsername})
            </div>
            <button
              type="button"
              onClick={onExit}
              className="w-full flex flex-row items-center gap-3 px-3 py-2 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] rounded-[var(--radius-md)] transition-colors cursor-pointer"
            >
              <ExitIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{exitLabel}</span>
            </button>
          </div>
        </aside>
      )}

      {/* MOBILE SIDEBAR DRAWER */}
      {isSidebarMode && mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setMobileSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-64 max-w-[82vw] flex flex-col justify-between bg-[var(--color-bg)] border-r border-[var(--color-border)] p-4 overflow-y-auto shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between px-2 pb-2 border-b border-[var(--color-border)]">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  Menu
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  aria-label="Tutup menu"
                  className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <nav className="space-y-1" aria-label="Navigasi Portal User Mobile">
                {navItems.map((item) => {
                  const Icon = item.Icon;
                  const active = safeActivePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActivePage(item.id);
                        setMobileSidebarOpen(false);
                      }}
                      className={`w-full flex flex-row items-center gap-3 px-3 py-2 text-sm rounded-[var(--radius-md)] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-medium'
                          : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
              <div className="px-3 text-xs text-[var(--color-text-subtle)] truncate">
                {displayName} ({displayUsername})
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  onExit();
                }}
                className="w-full flex flex-row items-center gap-3 px-3 py-2 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] rounded-[var(--radius-md)] transition-colors cursor-pointer"
              >
                <ExitIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{exitLabel}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* BOTTOM FLOATING CAPSULE */}
      {isCapsuleBottom && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 max-w-full">
          <UserCapsuleDock
            items={navItems}
            activePage={safeActivePage}
            isAdminPreview={isAdminPreview}
            onSelect={setActivePage}
            onExit={onExit}
          />
        </div>
      )}

      {/* Main Content Wrapper */}
      <div className={`min-h-screen flex flex-col ${isSidebarMode ? 'md:pl-64' : ''}`}>
        <header className="sticky top-0 z-30 bg-[var(--color-bg)] border-b border-[var(--color-border)]">
          <div className="px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
            {/* Left: Burger (mobile sidebar mode) + Clock */}
            <div className="flex items-center gap-2.5 min-w-0">
              {isSidebarMode && (
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  aria-label="Buka menu navigasi"
                  className="md:hidden w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
                >
                  <Menu className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <LiveClock compact />
            </div>

            {isCapsuleTop && (
              <div className="hidden sm:flex items-center justify-center min-w-0">
                <UserCapsuleDock
                  compact
                  items={navItems}
                  activePage={safeActivePage}
                  isAdminPreview={isAdminPreview}
                  onSelect={setActivePage}
                  onExit={onExit}
                />
              </div>
            )}

            {/* Right: Device Lock Icon + Download / Install Icon */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowLockInfo(true)}
                title="Akun ini terkunci pada perangkat ini"
                aria-label="Informasi kunci perangkat"
                className="w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
              </button>
              {!isAdminPreview && <PWAInstallButton iconOnlyTutorial />}
            </div>
          </div>

          {isCapsuleTop && (
            <div className="flex sm:hidden justify-center px-3 pb-2.5">
              <UserCapsuleDock
                compact
                items={navItems}
                activePage={safeActivePage}
                isAdminPreview={isAdminPreview}
                onSelect={setActivePage}
                onExit={onExit}
              />
            </div>
          )}
        </header>

        <main
          className={`flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-5 ${
            isCapsuleBottom ? 'pb-24' : ''
          }`}
        >
          {!isAdminPreview && (
            <AtLateConfirmModal onConfirmed={() => void loadSnapshot(monthFilter, true)} />
          )}
          {safeActivePage === 'home' && (
            <div className="space-y-4">
              {isHolidayDay ? (
                <Card className="w-full text-center" layoutPreset="centered">
                  <div className="flex flex-col items-center gap-3.5 py-5">
                    <StoryIllustration variant="holiday" className="w-36" />
                    <div className="space-y-1">
                      <h1 className="text-base sm:text-lg font-bold text-[var(--color-text)]">
                        {isSundayHoliday ? 'Hari Minggu · Libur' : 'Hari Libur'}
                      </h1>
                      <p className="text-sm text-[var(--color-text-muted)] max-w-md leading-relaxed">
                        {holidayMessage}
                      </p>
                      {isCustomHoliday && scheduleConfig?.schedule.holidayNote && (
                        <p className="text-xs text-[var(--color-text-subtle)] pt-0.5">
                          {scheduleConfig.schedule.holidayNote}
                        </p>
                      )}
                    </div>
                    <Badge variant="warning" label="Selamat Beristirahat" />
                  </div>
                </Card>
              ) : (
              /* Highlighted Today Attendance Status */
              <section
                className={`p-4 sm:p-5 rounded-[var(--radius-lg)] border transition-colors ${
                  hasCheckedIn
                    ? 'bg-[var(--color-success-bg)] border-[var(--color-success)]'
                    : 'bg-[var(--color-warning-bg)] border-[var(--color-warning)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {hasCheckedIn ? (
                      <CheckCircle2
                        className="w-6 h-6 text-[var(--color-success)] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertCircle
                        className="w-6 h-6 text-[var(--color-warning)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 text-left">
                      <h1 className="text-base sm:text-lg font-bold text-[var(--color-text)] leading-snug">
                        {loading
                          ? 'Memuat status...'
                          : hasCheckedIn
                            ? snapshot?.today.state === 'completed'
                              ? `Sudah Absen · ${snapshot.today.checkInTime} – ${snapshot.today.checkOutTime}`
                              : `Sudah Absen Masuk · ${snapshot?.today.checkInTime !== '—' ? snapshot?.today.checkInTime : '07:54'}`
                            : 'Hari ini belum absen'}
                      </h1>
                      <p className="text-xs text-[var(--color-text-muted)] mt-0.5">
                        {hasCheckedIn
                          ? `${snapshot?.today.attendanceStatus === 'late' ? 'Terlambat' : 'Tepat waktu'} · Jadwal pulang ${scheduleConfig?.schedule.closeTime || '17:00'}`
                          : 'Scan QR untuk mencatat kehadiran'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Button size="sm" variant="primary" onClick={openQrScanner}>
                      <ScanLine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Scan QR
                    </Button>
                    {isAdminPreview ? (
                      <Button
                        size="sm"
                        variant={hasCheckedIn ? 'outline' : 'ghost'}
                        onClick={() => setPreviewCheckedOverride(!hasCheckedIn)}
                      >
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {hasCheckedIn ? 'Uji Belum Absen' : 'Uji Sudah Absen'}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void loadSnapshot(monthFilter)}
                        aria-label="Segarkan"
                        title="Segarkan"
                        className="px-2.5"
                      >
                        <RefreshCw
                          className={`w-4 h-4 shrink-0 ${loading ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                      </Button>
                    )}
                  </div>
                </div>
              </section>
              )}

              <SubTabBar
                tabs={homeTabs}
                activeId={effectiveHomeTab}
                onSelect={setHomeSubTab}
              />

              {effectiveHomeTab === 'summary' && (
                <div className="space-y-4">
                  {has('recap') && (
                    <UserStatsCarousel
                      items={[
                        { label: 'Hadir Bulan Ini', value: summary ? summary.presentDays : '—' },
                        { label: 'Terlambat', value: summary ? summary.lateDays : '—' },
                        {
                          label: 'Izin Disetujui',
                          value: summary ? summary.approvedLeaveDays : '—',
                        },
                        { label: 'Tepat Waktu', value: summary ? summary.onTimeDays : '—' },
                      ]}
                    />
                  )}

                  {profile === 'employee' && has('emp_daily_hours') && (
                    <Card title="Jam Kerja Hari Ini">
                      <div className="grid grid-cols-3 gap-4 text-left">
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Masuk</p>
                          <p className="mt-1 text-lg font-mono font-bold tabular-nums">
                            {snapshot?.today.checkInTime || '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Pulang</p>
                          <p className="mt-1 text-lg font-mono font-bold tabular-nums">
                            {snapshot?.today.checkOutTime || '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Durasi</p>
                          <p className="mt-1 text-lg font-mono font-bold tabular-nums">
                            {formatDuration(snapshot?.today.workMinutes || 0)}
                          </p>
                        </div>
                      </div>
                    </Card>
                  )}

                  {profile === 'student' && has('student_class') && (
                    <Card title="Kelas Saya">
                      <div className="flex flex-wrap items-center justify-between gap-4 text-left">
                        <div>
                          <p className="text-base font-semibold">
                            {snapshot?.profile.classOrDept || 'XII IPA 2'}
                          </p>
                          <p className="text-xs text-[var(--color-text-muted)]">
                            Wali Kelas: {snapshot?.profile.advisorOrSupervisor || 'Wali Kelas'}
                          </p>
                        </div>
                        {has('student_lateness_points') && (
                          <Badge
                            variant="warning"
                            label={`Poin Telat: ${(summary?.lateDays ?? 0) * 5} / 50`}
                          />
                        )}
                      </div>
                    </Card>
                  )}

                  {profile === 'university' && has('uni_schedule') && (
                    <Card title="Jadwal Kuliah Hari Ini">
                      <Table
                        rows={[] as Array<{ id: number; course: string; time: string; room: string; lecturer: string }>}
                        rowKey={(r) => r.id}
                        emptyText="Belum ada jadwal kuliah hari ini."
                        columns={[
                          {
                            key: 'course',
                            header: 'Mata Kuliah',
                            render: (r) => <span className="font-medium">{r.course}</span>,
                          },
                          {
                            key: 'time',
                            header: 'Jam',
                            render: (r) => <span className="font-mono text-xs">{r.time}</span>,
                          },
                          { key: 'room', header: 'Ruang', render: (r) => r.room },
                          { key: 'lecturer', header: 'Dosen', render: (r) => r.lecturer },
                        ]}
                      />
                    </Card>
                  )}
                </div>
              )}

              {effectiveHomeTab === 'notifications' && has('notifications') && (
                <Card
                  title="Kotak Notifikasi & Pesan Admin"
                  action={
                    <div className="flex items-center gap-2">
                      {unreadNotificationCount > 0 && !isAdminPreview && (
                        <Button
                          variant="outline"
                          size="sm"
                          loading={markingRead}
                          onClick={() => void handleMarkNotificationsRead()}
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Tandai Dibaca
                        </Button>
                      )}
                      <Bell className="w-4 h-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                    </div>
                  }
                >
                  {notifications.length === 0 ? (
                    <p className="text-sm text-[var(--color-text-muted)] text-left">
                      Belum ada pesan atau pembaruan status pengajuan dari admin.
                    </p>
                  ) : (
                    <div className="space-y-3 text-left text-sm">
                      {notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`pb-3 last:pb-0 border-b last:border-b-0 border-[var(--color-border)] flex flex-wrap items-start justify-between gap-2 ${
                            !n.isRead ? 'pl-2.5 border-l-2 border-l-[var(--color-accent)]' : ''
                          }`}
                        >
                          <div className="space-y-0.5 max-w-2xl">
                            <p className="font-semibold">{n.title}</p>
                            <p className="text-xs text-[var(--color-text-muted)]">{n.body}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <Badge
                              variant={n.category === 'message' ? 'neutral' : 'success'}
                              label={n.category === 'message' ? 'Pesan Admin' : 'Pembaruan Pengajuan'}
                            />
                            {!n.isRead && <Badge variant="warning" label="Baru" />}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {effectiveHomeTab === 'announcements' && has('announcements') && (
                <Card
                  title="Pengumuman Admin"
                  action={
                    <Megaphone className="w-4 h-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                  }
                >
                  {announcements.length === 0 ? (
                    <p className="text-sm text-[var(--color-text-muted)] text-left">
                      Belum ada pengumuman aktif saat ini.
                    </p>
                  ) : (
                    <div className="space-y-4 text-left text-sm">
                      {announcements.map((a) => (
                        <div
                          key={a.id}
                          className="pb-3 last:pb-0 border-b last:border-b-0 border-[var(--color-border)] space-y-1"
                        >
                          <p className="font-semibold">{a.title}</p>
                          <p className="text-xs text-[var(--color-text-muted)]">{a.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}
            </div>
          )}

          {safeActivePage === 'history' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <h1 className="text-xl font-bold tracking-tight">Riwayat & Rekap</h1>
                  <SubTabBar
                    tabs={historyTabs}
                    activeId={effectiveHistoryTab}
                    onSelect={setHistorySubTab}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="month"
                    value={monthFilter}
                    onChange={(e) => setMonthFilter(e.target.value)}
                    aria-label="Filter bulan riwayat"
                    className="h-9 px-3 text-xs bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
                  />
                  {profile === 'employee' && has('emp_export_personal') && (
                    <Button
                      variant="outline"
                      size="sm"
                      loading={exportingCsv}
                      onClick={() => void handlePersonalExport()}
                    >
                      <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                      Ekspor CSV
                    </Button>
                  )}
                </div>
              </div>

              {effectiveHistoryTab === 'daily' && has('history') && (
                <Card title="Riwayat Kehadiran">
                  <Table
                    rows={snapshot?.history || []}
                    rowKey={(r) => r.id}
                    emptyText={loading ? 'Memuat riwayat kehadiran...' : 'Belum ada catatan absensi pada bulan ini.'}
                    columns={[
                      { key: 'date', header: 'Hari & Tanggal', render: (r) => r.dayDateLabel },
                      { key: 'in', header: 'Masuk', align: 'right', render: (r) => r.checkInTime },
                      { key: 'out', header: 'Pulang', align: 'right', render: (r) => r.checkOutTime },
                      {
                        key: 'status',
                        header: 'Status',
                        render: (r) =>
                          r.status === 'on_time' ? (
                            <Badge variant="success" label="Tepat waktu" />
                          ) : (
                            <Badge variant="warning" label="Terlambat" />
                          ),
                      },
                    ]}
                  />
                </Card>
              )}

              {effectiveHistoryTab === 'recap' && (
                <div className="space-y-4">
                  {has('recap') && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <Card>
                        <p className="text-xs text-[var(--color-text-muted)]">Hadir</p>
                        <p className="mt-1 text-2xl font-bold font-mono tabular-nums">
                          {summary ? summary.presentDays : 0}
                        </p>
                      </Card>
                      <Card>
                        <p className="text-xs text-[var(--color-text-muted)]">Terlambat</p>
                        <p className="mt-1 text-2xl font-bold font-mono tabular-nums">
                          {summary ? summary.lateDays : 0}
                        </p>
                      </Card>
                      <Card>
                        <p className="text-xs text-[var(--color-text-muted)]">Izin Disetujui</p>
                        <p className="mt-1 text-2xl font-bold font-mono tabular-nums">
                          {summary ? summary.approvedLeaveDays : 0}
                        </p>
                      </Card>
                      <Card>
                        <p className="text-xs text-[var(--color-text-muted)]">Tepat Waktu</p>
                        <p className="mt-1 text-2xl font-bold font-mono tabular-nums">
                          {summary ? summary.onTimeDays : 0}
                        </p>
                      </Card>
                    </div>
                  )}

                  {profile === 'employee' && has('emp_monthly_recap') && (
                    <Card title="Rekap Jam Kerja Bulan Ini">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-left">
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Total Jam Kerja</p>
                          <p className="mt-1 text-xl font-bold font-mono tabular-nums">
                            {formatDuration(summary?.totalWorkMinutes || 0)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Hari Hadir</p>
                          <p className="mt-1 text-xl font-bold font-mono tabular-nums">
                            {summary?.presentDays || 0} hari
                          </p>
                        </div>
                        {has('emp_overtime') && (
                          <div>
                            <p className="text-xs text-[var(--color-text-muted)]">Total Lembur</p>
                            <p className="mt-1 text-xl font-bold font-mono tabular-nums">
                              {formatDuration(summary?.overtimeMinutes || 0)}
                            </p>
                          </div>
                        )}
                      </div>
                    </Card>
                  )}

                  {profile === 'student' && has('student_semester_recap') && (
                    <Card title="Rekap Semester">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-left">
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Hadir</p>
                          <p className="mt-1 text-xl font-bold font-mono tabular-nums">
                            {summary?.presentDays || 0}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Terlambat</p>
                          <p className="mt-1 text-xl font-bold font-mono tabular-nums">
                            {summary?.lateDays || 0}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Izin / Sakit</p>
                          <p className="mt-1 text-xl font-bold font-mono tabular-nums">
                            {summary?.approvedLeaveDays || 0}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--color-text-muted)]">Tepat Waktu</p>
                          <p className="mt-1 text-xl font-bold font-mono tabular-nums">
                            {summary?.onTimeDays || 0}
                          </p>
                        </div>
                      </div>
                    </Card>
                  )}

                  {profile === 'university' &&
                    (has('uni_course_attendance') || has('uni_attendance_pct')) && (
                      <Card title="Kehadiran & Persentase per Mata Kuliah">
                        <Table
                          rows={[] as Array<{ id: number; name: string; sessions: string; pct: string; ok: boolean }>}
                          rowKey={(r) => r.id}
                          emptyText="Belum ada data kehadiran mata kuliah."
                          columns={[
                            { key: 'name', header: 'Mata Kuliah', render: (r) => r.name },
                            {
                              key: 'sessions',
                              header: 'Pertemuan',
                              align: 'right',
                              render: (r) => r.sessions,
                            },
                            { key: 'pct', header: 'Persentase', align: 'right', render: (r) => r.pct },
                            {
                              key: 'ok',
                              header: 'Batas 75%',
                              render: (r) =>
                                r.ok ? (
                                  <Badge variant="success" label="Memenuhi Syarat" />
                                ) : (
                                  <Badge variant="danger" label="Di Bawah 75%" />
                                ),
                            },
                          ]}
                        />
                      </Card>
                    )}
                </div>
              )}
            </div>
          )}

          {safeActivePage === 'requests' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold tracking-tight">Pengajuan</h1>
                <SubTabBar
                  tabs={requestTabs}
                  activeId={effectiveRequestTab}
                  onSelect={setRequestSubTab}
                />
              </div>

              {effectiveRequestTab === 'leave' && showLeaveForm && (
                <Card>
                  <div className="flex items-center justify-between gap-2 pb-4 mb-5 border-b border-[var(--color-border)] flex-nowrap">
                    <h2 className="text-sm sm:text-base font-semibold tracking-tight truncate text-left">
                      {profile === 'student'
                        ? 'Surat Izin / Sakit'
                        : profile === 'university'
                          ? 'Izin per Pertemuan'
                          : profile === 'employee'
                            ? 'Pengajuan Cuti & Izin'
                            : 'Pengajuan Izin'}
                    </h2>
                    {profile === 'employee' && has('emp_leave_quota') && (
                      <div className="shrink-0">
                        <Badge
                          variant="neutral"
                          label={`Sisa Cuti: ${snapshot?.profile.leaveQuota ?? 12} Hari`}
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-3.5 text-left max-w-2xl">
                    {profile === 'university' && (
                      <Input
                        label="Mata Kuliah"
                        value={leaveCourse}
                        onChange={(e) => setLeaveCourse(e.target.value)}
                      />
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                          Jenis
                        </label>
                        <select
                          value={leaveCategory}
                          onChange={(e) =>
                            setLeaveCategory(
                              e.target.value as 'leave' | 'sick' | 'annual_leave' | 'session_leave'
                            )
                          }
                          className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
                        >
                          <option value="leave">Izin</option>
                          <option value="sick">Sakit</option>
                          {profile === 'employee' && <option value="annual_leave">Cuti Tahunan</option>}
                          {profile === 'university' && (
                            <option value="session_leave">Izin Pertemuan Kuliah</option>
                          )}
                        </select>
                      </div>
                      <div>
                        <Input
                          label="Hari & Tanggal"
                          type="date"
                          value={leaveDate}
                          onChange={(e) => setLeaveDate(e.target.value)}
                        />
                        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                          {formatIndonesianDayDate(leaveDate)}
                        </p>
                      </div>
                    </div>
                    <Input
                      label="Alasan"
                      value={leaveReason}
                      onChange={(e) => setLeaveReason(e.target.value)}
                      placeholder="Tuliskan alasan singkat..."
                    />
                    {(profile === 'student' && has('student_sick_letter')) || has('leave') ? (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-[var(--color-text-muted)]">
                          Lampiran Foto / Dokumen (Opsional)
                        </label>
                        <input
                          ref={attachmentInputRef}
                          type="file"
                          accept="image/*,.pdf,.doc,.docx"
                          onChange={(e) => setLeaveAttachment(e.target.files?.[0]?.name || '')}
                          className="hidden"
                        />
                        {leaveAttachment ? (
                          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)]">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--color-bg)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-accent)] shrink-0">
                                <Paperclip className="w-4 h-4" aria-hidden="true" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--color-text)] truncate">
                                  {leaveAttachment}
                                </p>
                                <p className="text-[11px] text-[var(--color-text-subtle)]">
                                  Siap dilampirkan
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => attachmentInputRef.current?.click()}
                                className="px-2 py-1 text-xs font-medium rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                              >
                                Ganti
                              </button>
                              <button
                                type="button"
                                aria-label="Hapus lampiran"
                                onClick={() => {
                                  setLeaveAttachment('');
                                  if (attachmentInputRef.current) {
                                    attachmentInputRef.current.value = '';
                                  }
                                }}
                                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] transition-colors cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => attachmentInputRef.current?.click()}
                            className="w-full px-4 py-3.5 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-muted)] hover:border-[var(--color-accent)] transition-colors flex items-center gap-3 text-left cursor-pointer"
                          >
                            <div className="w-9 h-9 rounded-[var(--radius-sm)] bg-[var(--color-bg)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-text-muted)] shrink-0">
                              <Upload className="w-4 h-4" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--color-text)]">
                                Pilih foto atau dokumen lampiran
                              </p>
                              <p className="text-[11px] text-[var(--color-text-subtle)] mt-0.5">
                                Format JPG, PNG, PDF, atau DOCX
                              </p>
                            </div>
                          </button>
                        )}
                      </div>
                    ) : null}
                    <Button loading={leaveSubmitting} onClick={() => void handleSubmitLeave()}>
                      Kirim Pengajuan
                    </Button>
                  </div>
                </Card>
              )}

              {effectiveRequestTab === 'correction' && showCorrectionForm && (
                <Card
                  title={
                    profile === 'university'
                      ? 'Koreksi Sesi & Kehadiran Susulan'
                      : 'Koreksi Absen & Lembur'
                  }
                >
                  <div className="space-y-3.5 text-left max-w-2xl">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                          Jenis Pengajuan
                        </label>
                        <select
                          value={corrCategory}
                          onChange={(e) =>
                            setCorrCategory(e.target.value as 'correction' | 'overtime')
                          }
                          className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
                        >
                          <option value="correction">Koreksi Lupa Absen</option>
                          {profile === 'employee' && <option value="overtime">Pengajuan Lembur</option>}
                        </select>
                      </div>
                      <Input
                        label="Tanggal"
                        type="date"
                        value={corrDate}
                        onChange={(e) => setCorrDate(e.target.value)}
                      />
                      <Input
                        label="Jam"
                        type="time"
                        value={corrTime}
                        onChange={(e) => setCorrTime(e.target.value)}
                      />
                    </div>
                    <Input
                      label="Catatan Alasan"
                      value={corrReason}
                      onChange={(e) => setCorrReason(e.target.value)}
                      placeholder="Alasan koreksi atau keterangan lembur..."
                    />
                    <Button
                      variant="outline"
                      loading={corrSubmitting}
                      onClick={() => void handleSubmitCorrection()}
                    >
                      Ajukan Koreksi
                    </Button>
                  </div>
                </Card>
              )}

              {effectiveRequestTab === 'status' && (
                <Card title="Daftar Pengajuan Terakhir">
                  <Table
                    rows={snapshot?.requests || []}
                    rowKey={(r) => r.id}
                    emptyText={loading ? 'Memuat daftar pengajuan...' : 'Belum ada pengajuan.'}
                    columns={[
                      {
                        key: 'type',
                        header: 'Jenis',
                        render: (r) => (
                          <div>
                            <p className="font-medium">{r.title}</p>
                            {r.requestedTime && (
                              <p className="text-xs font-mono text-[var(--color-text-subtle)]">
                                Jam {r.requestedTime}
                              </p>
                            )}
                          </div>
                        ),
                      },
                      { key: 'date', header: 'Hari & Tanggal', render: (r) => r.dayDateLabel },
                      {
                        key: 'note',
                        header: 'Alasan & Catatan Admin',
                        render: (r) => (
                          <div className="text-xs">
                            <p>{r.reason}</p>
                            {r.adminNote && (
                              <p className="text-[var(--color-text-subtle)]">
                                Admin: {r.adminNote}
                              </p>
                            )}
                          </div>
                        ),
                      },
                      {
                        key: 'status',
                        header: 'Status',
                        render: (r) =>
                          r.status === 'approved' ? (
                            <Badge variant="success" label="Disetujui" />
                          ) : r.status === 'rejected' ? (
                            <Badge variant="danger" label="Ditolak" />
                          ) : (
                            <Badge variant="warning" label="Menunggu" />
                          ),
                      },
                    ]}
                  />
                </Card>
              )}
            </div>
          )}

          {safeActivePage === 'profile_extra' && showExtraPage && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold tracking-tight">{extraPageLabel}</h1>
                {profile === 'student' && (
                  <SubTabBar
                    tabs={studentTabs}
                    activeId={effectiveStudentTab}
                    onSelect={setStudentExtraTab}
                  />
                )}
                {profile === 'university' && (
                  <SubTabBar
                    tabs={uniTabs}
                    activeId={effectiveUniTab}
                    onSelect={setUniExtraTab}
                  />
                )}
              </div>

              {profile === 'student' && (
                <>
                  {effectiveStudentTab === 'card' && has('student_digital_card') && (
                    <Card title="Kartu Pelajar Digital">
                      <div className="flex items-center gap-5 text-left">
                        <div className="w-24 h-24 border border-[var(--color-border-strong)] rounded-[var(--radius-md)] flex items-center justify-center bg-[var(--color-surface)] shrink-0">
                          <QrCode className="w-14 h-14 text-[var(--color-text)]" aria-hidden="true" />
                        </div>
                        <div className="space-y-1">
                          <p className="text-base font-bold">
                            {displayName} ({displayUsername})
                          </p>
                          <p className="text-xs font-mono text-[var(--color-text-muted)]">
                            NIS: {displayCode} · {snapshot?.profile.classOrDept || 'XII IPA 2'}
                          </p>
                          <p className="text-xs text-[var(--color-text-subtle)]">
                            Siap terhubung ke kartu RFID
                          </p>
                        </div>
                      </div>
                    </Card>
                  )}

                  {effectiveStudentTab === 'notes' &&
                    (has('student_homeroom_notes') || has('student_lateness_points')) && (
                      <Card title="Catatan Wali Kelas & Poin">
                        <div className="space-y-3 text-left text-sm">
                          {has('student_lateness_points') && (
                            <div className="flex items-center justify-between">
                              <span className="text-[var(--color-text-muted)]">Poin Keterlambatan</span>
                              <Badge
                                variant="warning"
                                label={`${(summary?.lateDays ?? 0) * 5} / 50 Poin`}
                              />
                            </div>
                          )}
                          {has('student_homeroom_notes') && (
                            <p className="text-[var(--color-text-muted)]">
                              Wali Kelas ({snapshot?.profile.advisorOrSupervisor || 'Wali Kelas'}):
                              Kehadiran bulan ini tercatat {summary?.presentDays || 0} hari hadir.
                            </p>
                          )}
                        </div>
                      </Card>
                    )}

                  {effectiveStudentTab === 'parent' && has('student_parent_access') && (
                    <Card title="Akses Orang Tua / Wali">
                      <div className="flex flex-wrap items-center justify-between gap-3 text-left">
                        <span className="text-sm text-[var(--color-text-muted)]">
                          Wali ({snapshot?.profile.advisorOrSupervisor || 'Terdaftar'}) memantau
                          riwayat kehadiran dan status keterlambatan.
                        </span>
                        <Badge variant="neutral" label="Terhubung ke Wali" />
                      </div>
                    </Card>
                  )}
                </>
              )}

              {profile === 'university' && (
                <>
                  {effectiveUniTab === 'eligibility' && has('uni_exam_eligibility') && (
                    <Card title="Status Syarat Ujian (UTS / UAS)">
                      <Table
                        rows={[] as Array<{ id: number; course: string; pct: string; eligible: boolean }>}
                        rowKey={(r) => r.id}
                        emptyText="Belum ada data syarat ujian."
                        columns={[
                          { key: 'course', header: 'Mata Kuliah', render: (r) => r.course },
                          {
                            key: 'pct',
                            header: 'Kehadiran',
                            align: 'right',
                            render: (r) => r.pct,
                          },
                          {
                            key: 'eligible',
                            header: 'Status UTS/UAS',
                            render: (r) =>
                              r.eligible ? (
                                <Badge variant="success" label="Boleh Ikut Ujian" />
                              ) : (
                                <Badge variant="danger" label="Kurang dari 75%" />
                              ),
                          },
                        ]}
                      />
                    </Card>
                  )}

                  {effectiveUniTab === 'classes' && has('uni_enrolled_classes') && (
                    <Card
                      title="Daftar Kelas & Dosen Semester Ini"
                      action={
                        <BookOpen className="w-4 h-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                      }
                    >
                      <Table
                        rows={[] as Array<{ id: number; code: string; name: string; lecturer: string }>}
                        rowKey={(r) => r.id}
                        emptyText="Belum ada kelas terdaftar."
                        columns={[
                          {
                            key: 'code',
                            header: 'Kode',
                            render: (r) => <span className="font-mono text-xs">{r.code}</span>,
                          },
                          { key: 'name', header: 'Mata Kuliah', render: (r) => r.name },
                          { key: 'lecturer', header: 'Dosen', render: (r) => r.lecturer },
                        ]}
                      />
                    </Card>
                  )}
                </>
              )}
            </div>
          )}

          {safeActivePage === 'security' && has('profile') && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-xl font-bold tracking-tight">Profil & Keamanan</h1>
                <SubTabBar
                  tabs={profileTabs}
                  activeId={profileSubTab}
                  onSelect={setProfileSubTab}
                />
              </div>

              {profileSubTab === 'info' && (
                <Card title="Data Diri & Kunci Perangkat">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-left text-sm">
                    <div>
                      <span className="text-xs text-[var(--color-text-muted)] block">Nama Lengkap</span>
                      <span className="font-semibold">{displayName}</span>
                    </div>
                    <div>
                      <span className="text-xs text-[var(--color-text-muted)] block">Kode / Nomor Induk</span>
                      <span className="font-mono font-semibold">{displayCode}</span>
                    </div>
                    <div>
                      <span className="text-xs text-[var(--color-text-muted)] block">Username Portal</span>
                      <span className="font-mono font-semibold">{displayUsername}</span>
                    </div>
                    <div>
                      <span className="text-xs text-[var(--color-text-muted)] block">
                        Divisi / Penanggung Jawab
                      </span>
                      <span className="font-semibold">
                        {snapshot?.profile.classOrDept || 'Umum'} ·{' '}
                        {snapshot?.profile.advisorOrSupervisor || 'Admin Operasional'}
                      </span>
                    </div>
                    <div className="sm:col-span-2 pt-3 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                        <div>
                          <span className="text-xs text-[var(--color-text-muted)] block">
                            Kunci Akun Perangkat
                          </span>
                          <span className="font-semibold">
                            {snapshot?.profile.boundDeviceId
                              ? `Terkunci pada ${snapshot.profile.boundDeviceLabel || 'Perangkat Ini'}`
                              : 'Belum terikat perangkat'}
                          </span>
                        </div>
                      </div>
                      <Badge
                        variant={snapshot?.profile.boundDeviceId ? 'success' : 'neutral'}
                        label={snapshot?.profile.boundDeviceId ? 'Perangkat Terkunci' : 'Bebas'}
                      />
                    </div>
                  </div>
                </Card>
              )}

              {profileSubTab === 'password' && (
                <Card title="Ganti Username, Password & PIN Kiosk">
                  <div className="space-y-3.5 text-left max-w-md">
                    <Input
                      label="Username Portal"
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value)}
                      placeholder={displayUsername}
                    />
                    <Input
                      label="Password Baru Panel (Min. 6 karakter)"
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Kosongkan jika tidak diganti"
                    />
                    <Input
                      label="PIN Kiosk Baru (4 Digit Angka)"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      maxLength={4}
                      placeholder="••••"
                    />
                    <Button loading={secSubmitting} onClick={() => void handleSaveSecurity()}>
                      Simpan Perubahan Keamanan
                    </Button>
                  </div>
                </Card>
              )}
            </div>
          )}
        </main>
      </div>
        </>
      )}

      {/* Camera QR Attendance Scanner Modal */}
      <Modal
        open={scannerOpen}
        variant={
          qrPhase === 'success' ? 'success' : qrPhase === 'error' ? 'warning' : 'info'
        }
        onClose={() => {
          stopCamera();
          setScannerOpen(false);
        }}
        title="Scan QR Absensi Kiosk"
        description="Arahkan kamera ke layar QR Dinamis Kiosk yang berubah setiap 20 detik."
        footer={
          qrPhase === 'success' || qrPhase === 'error' ? (
            <>
              {qrPhase === 'error' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQrErrorMsg(null);
                    setQrPhase('scanning');
                  }}
                >
                  Scan Ulang
                </Button>
              )}
              <Button
                size="sm"
                onClick={() => {
                  stopCamera();
                  setScannerOpen(false);
                }}
              >
                Tutup
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                stopCamera();
                setScannerOpen(false);
              }}
            >
              Batal
            </Button>
          )
        }
      >
        <div className="space-y-4 text-left">
          {qrPhase === 'verifying' ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-9 h-9 animate-spin text-[var(--color-accent)]" aria-hidden="true" />
              <p className="text-sm font-semibold">Memverifikasi QR & Perangkat...</p>
              <p className="text-xs text-[var(--color-text-muted)]">
                Mohon tunggu sebentar selagi sistem mencatat kehadiran Anda.
              </p>
            </div>
          ) : qrPhase === 'success' && qrAttendResult ? (
            <div className="py-6 flex flex-col items-center justify-center gap-3 text-center">
              <CheckCircle2 className="w-10 h-10 text-[var(--color-success)]" aria-hidden="true" />
              <div>
                <h3 className="text-lg font-bold">
                  {qrAttendResult.member?.name || displayName}
                </h3>
                <p className="text-sm font-mono tabular-nums text-[var(--color-text-muted)]">
                  {qrAttendResult.action === 'check_in' ? 'ABSEN MASUK' : 'ABSEN PULANG'} ·{' '}
                  {qrAttendResult.timeLabel || '—'}
                </p>
                <p className="text-xs text-[var(--color-text-subtle)] mt-0.5">
                  {qrAttendResult.dateLabel || ''}
                </p>
              </div>
              <Badge
                variant={qrAttendResult.status === 'on_time' ? 'success' : 'warning'}
                label={qrAttendResult.status === 'on_time' ? 'Tepat waktu' : 'Terlambat'}
              />
            </div>
          ) : qrPhase === 'error' ? (
            <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-center">
              <StoryIllustration variant="error" className="w-32" />
              <p className="text-sm font-semibold">Gagal Memproses QR Absensi</p>
              <p className="text-xs text-[var(--color-text-muted)]">{qrErrorMsg}</p>
            </div>
          ) : (
            <>
              <div className="relative mx-auto w-full max-w-[300px] aspect-square overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border-strong)] bg-black flex items-center justify-center">
                {qrCameraError ? (
                  <div className="p-5 text-center text-xs text-white/80 flex flex-col items-center gap-2">
                    <Camera className="w-6 h-6 opacity-80" aria-hidden="true" />
                    <span>{qrCameraError}</span>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="w-full h-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-7 border-2 border-white/75 rounded-[var(--radius-md)] shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                  </>
                )}
                <canvas ref={canvasRef} className="hidden" />
              </div>

              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin
                    className={`w-3.5 h-3.5 shrink-0 ${
                      locationState === 'granted'
                        ? 'text-[var(--color-success)]'
                        : locationState === 'denied'
                          ? 'text-[var(--color-warning)]'
                          : 'text-[var(--color-text-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-[var(--color-text-muted)] truncate">
                    {locationState === 'granted' && locationCoords
                      ? `Lokasi tercatat${locationCoords.accuracy !== null ? ` (±${locationCoords.accuracy} m)` : ''}`
                      : locationState === 'requesting'
                        ? 'Meminta izin lokasi...'
                        : locationState === 'denied'
                          ? 'Izin lokasi ditolak. Aktifkan di pengaturan browser.'
                          : locationState === 'unsupported'
                            ? 'Perangkat tidak mendukung akses lokasi.'
                            : 'Izinkan lokasi agar koordinat absen tercatat.'}
                  </span>
                </div>
                {locationState !== 'granted' &&
                  locationState !== 'unsupported' &&
                  locationState !== 'requesting' && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="shrink-0 h-7 px-2.5 text-[11px]"
                      onClick={() => void requestLocationFix(6000)}
                    >
                      Aktifkan
                    </Button>
                  )}
              </div>

              <div className="pt-2 border-t border-[var(--color-border)] space-y-2">
                <p className="text-xs font-medium text-[var(--color-text-muted)]">
                  Atau tempel token QR dari layar Kiosk (jika tanpa kamera):
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={manualQrToken}
                    onChange={(e) => setManualQrToken(e.target.value)}
                    placeholder="OAQR...."
                    aria-label="Token QR Kiosk"
                    className="flex-1 h-9 px-3 text-sm font-mono bg-[var(--color-bg)] text-[var(--color-text)] border border-[var(--color-border)] rounded-[var(--radius-md)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
                  />
                  <Button
                    size="sm"
                    disabled={!manualQrToken.trim()}
                    onClick={() => void submitQrToken(manualQrToken)}
                  >
                    Kirim
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </Modal>
      {/* Device Lock Information Modal */}
      <Modal
        open={showLockInfo}
        variant="info"
        onClose={() => setShowLockInfo(false)}
        title="Akun Terkunci di Perangkat Ini"
        footer={
          <Button size="sm" onClick={() => setShowLockInfo(false)}>
            Mengerti
          </Button>
        }
      >
        <div className="space-y-2.5 text-left text-xs text-[var(--color-text-muted)] leading-relaxed">
          <p>
            Akun <strong className="text-[var(--color-text)]">{displayName}</strong> telah dikunci
            secara otomatis pada perangkat ini untuk menjaga keamanan absensi dan mencegah titip
            absen.
          </p>
          {snapshot?.profile.boundDeviceLabel && (
            <p className="px-3 py-2 rounded-[var(--radius-sm)] bg-[var(--color-surface)] border border-[var(--color-border)] font-mono text-[11px] text-[var(--color-text)]">
              Perangkat: {snapshot.profile.boundDeviceLabel}
            </p>
          )}
          <p>
            Jika Anda berganti perangkat, hubungi Admin untuk melakukan reset kunci perangkat.
          </p>
        </div>
      </Modal>
      {!isAdminPreview && <OfflineIndicator />}
    </div>
  );
}
