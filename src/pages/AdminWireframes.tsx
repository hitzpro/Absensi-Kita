import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Bell,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronDown,
  Columns2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Filter,
  Fingerprint,
  Flag,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Maximize2,
  MessageCircle,
  Minimize2,
  Monitor,
  Pencil,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Table2,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { LiveClock } from '../components/ui/LiveClock';
import { Modal } from '../components/ui/Modal';
import { Pagination } from '../components/ui/Pagination';
import { PinPad } from '../components/ui/PinPad';
import {
  DashboardSkeleton,
  NoInternetState,
  useMinShimmer,
  useOfflineTimeout,
} from '../components/ui/Skeleton';
import { SegmentedSwitch } from '../components/ui/SegmentedSwitch';
import { StoryIllustration } from '../components/ui/StoryIllustration';
import { Table } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useRefreshCooldown } from '../hooks/useRefreshCooldown';
import {
  getCurrentWeekdayKey,
  type ScheduleSopConfig,
} from '../config/scheduleSopConfig';
import { PORTAL_PROFILE_LABELS, type UserProfileType } from '../config/userPortalConfig';
import { apiDownload, apiRequest, ApiError } from '../services/api';
import { fetchAndCache, getCachedData, invalidateCache } from '../services/clientCache';
import { useTheme } from '../theme/ThemeContext';
import type { DataViewMode } from '../theme/themeConfig';
import {
  getDesktopNotificationPermission,
  isDesktopNotificationSupported,
  isTauriDesktop,
  subscribeAdminToWebPush,
} from '../utils/webPush';

interface AttendanceRow {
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
  note?: string | null;
  locationLat?: number | null;
  locationLng?: number | null;
  locationAccuracy?: number | null;
  locationCapturedAt?: string | null;
}

function renderAttendanceLocation(row: AttendanceRow) {
  if (
    typeof row.locationLat !== 'number' ||
    typeof row.locationLng !== 'number' ||
    !Number.isFinite(row.locationLat) ||
    !Number.isFinite(row.locationLng)
  ) {
    return (
      <span className="text-xs text-[var(--color-text-subtle)]">Tidak tercatat</span>
    );
  }
  const latStr = row.locationLat.toFixed(5);
  const lngStr = row.locationLng.toFixed(5);
  const mapsUrl = `https://www.google.com/maps?q=${encodeURIComponent(`${row.locationLat},${row.locationLng}`)}`;
  return (
    <a
      href={mapsUrl}
      target="_blank"
      rel="noopener noreferrer"
      title={
        row.locationCapturedAt
          ? `Tercatat ${new Date(row.locationCapturedAt).toLocaleString('id-ID')}`
          : 'Buka di Google Maps'
      }
      className="inline-flex items-center gap-1 text-xs font-mono text-[var(--color-accent)] hover:underline whitespace-nowrap"
    >
      <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>
        {latStr}, {lngStr}
      </span>
      {typeof row.locationAccuracy === 'number' && Number.isFinite(row.locationAccuracy) && (
        <span className="text-[10px] text-[var(--color-text-subtle)]">
          ±{Math.round(row.locationAccuracy)}m
        </span>
      )}
      <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" aria-hidden="true" />
    </a>
  );
}

interface MemberRow {
  id: number;
  name: string;
  code: string;
  rfidUid: string;
  isActive: boolean;
  hasPin: boolean;
  createdAt: string;
}

interface MemberPortalAccountInfo {
  memberId: number;
  username: string;
  leaveQuota: number;
  classOrDept: string;
  advisorOrSupervisor: string;
  boundDeviceId: string;
  boundDeviceLabel: string;
  boundAt: string | null;
}

interface DashboardSnapshot {
  todayDate: string;
  todayLabel: string;
  presentToday: number;
  notYetPresent: number;
  lateToday: number;
  totalActiveMembers: number;
  presentNames?: string[];
  notYetPresentNames?: string[];
  lateNames?: string[];
  latestAttendanceId: number;
  latestMemberId: number;
  recent: AttendanceRow[];
}

interface PasswordResetRequestItem {
  id: string;
  type?: 'password' | 'device';
  name: string;
  phone: string;
  previousDeviceLabel?: string | null;
  status: 'pending' | 'resolved';
  matchedMemberId: number | null;
  matchedMemberName: string | null;
  matchedUsername: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface DeviceResetLogEntry {
  id: string;
  memberId: number;
  memberName: string;
  username: string;
  previousDeviceLabel: string;
  resetType: 'auto' | 'admin';
  createdAt: string;
  dateLabel: string;
  timeLabel: string;
}

interface LateConfirmationRequestItem {
  id: string;
  attendanceId: number;
  memberId: number;
  memberName: string;
  memberCode: string;
  username: string;
  date: string;
  shiftNumber: number;
  shiftLabel: string;
  deadlineLabel: string;
  loginTimeLabel: string;
  submitTimeLabel: string;
  delayMinutes: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  resolvedAt: string | null;
}

interface PasswordResetListResponse {
  items: PasswordResetRequestItem[];
  pendingCount: number;
  pendingResetCount?: number;
  pendingLateCount?: number;
  deviceResetLogs?: DeviceResetLogEntry[];
  lateConfirmations?: LateConfirmationRequestItem[];
  assistants: Array<{ id: number; name: string; code: string; username: string }>;
}

function buildSafeWhatsAppUrl(rawPhone: string, message: string): string {
  const digitsOnly = rawPhone.replace(/\D+/g, '');
  let normalized = digitsOnly;
  if (normalized.startsWith('0')) {
    normalized = `62${normalized.slice(1)}`;
  } else if (normalized.startsWith('8')) {
    normalized = `62${normalized}`;
  }
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${normalized}?text=${encoded}`;
}

function formatResetRequestTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dt);
}

interface OperationalSettings {
  organizationName: string;
  organizationLogo?: string;
  workStartTime: string;
  workEndTime: string;
  lateToleranceMinutes: number;
  allowMultipleShifts: boolean;
  enforceTimeWindow: boolean;
  checkInCutoffTime: string;
}

interface ReportMemberRow {
  memberId: number;
  name: string;
  code: string;
  isActive: boolean;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  manualCount: number;
  workMinutes: number;
  lastCheckIn: string;
  lastCheckOut: string;
  lastStatus: 'on_time' | 'late' | 'absent';
}

interface ReportSummary {
  period: 'daily' | 'monthly';
  targetKey: string;
  periodLabel: string;
  totals: {
    totalMembers: number;
    activeMembers: number;
    totalPresent: number;
    totalOnTime: number;
    totalLate: number;
    totalManual: number;
    totalWorkMinutes: number;
  };
  items: ReportMemberRow[];
}

interface AuditLogRow {
  id: number;
  admin_id: number | null;
  action: string;
  target: string;
  created_at: string;
}

interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function toTimeInputValue(timeLabel: string): string {
  const normalized = timeLabel.trim().replace('.', ':');
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(normalized) ? normalized : '';
}

function formatWorkDuration(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '—';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}j`;
  return `${hours}j ${mins}m`;
}

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ViewModeSwitch({
  value,
  onChange,
}: {
  value: DataViewMode;
  onChange: (next: DataViewMode) => void;
}) {
  return (
    <div
      className="inline-flex items-center gap-0.5 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)] shrink-0"
      role="group"
      aria-label="Mode tampilan data"
    >
      {(
        [
          ['table', 'Tabel', Table2],
          ['cards', 'Card', LayoutGrid],
          ['list', 'List', List],
        ] as const
      ).map(([mode, label, Icon]) => (
        <button
          key={mode}
          type="button"
          onClick={() => onChange(mode)}
          title={label}
          aria-label={label}
          aria-pressed={value === mode}
          className={`inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
            value === mode
              ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
          }`}
        >
          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

interface StatSlideItem {
  label: string;
  value: string | number;
  names?: string[];
  showUserIcon?: boolean;
  tone?: 'success' | 'neutral' | 'warning';
}

function getIndonesianGreeting(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 4 && hour < 11) return 'Pagi';
  if (hour >= 11 && hour < 15) return 'Siang';
  if (hour >= 15 && hour < 18) return 'Sore';
  return 'Malam';
}

// Module-level guard so only one paper can zoom to center at a time
let activeFolderZoomBusy = false;

function launchFolderPaperZoom(paperEl: HTMLButtonElement) {
  if (activeFolderZoomBusy) return;
  activeFolderZoomBusy = true;

  const box = paperEl.getBoundingClientRect();
  const w = paperEl.offsetWidth || box.width;
  const h = paperEl.offsetHeight || box.height;
  const left = box.left + box.width / 2 - w / 2;
  const top = box.top + box.height / 2 - h / 2;
  const k = Math.min(2.6, (window.innerWidth * 0.9) / w, (window.innerHeight * 0.8) / h);
  const rot = paperEl.style.getPropertyValue('--oa-r') || '0deg';
  const from = `rotate(${rot})`;
  const to = `translate(${window.innerWidth / 2 - left - w / 2}px, ${window.innerHeight / 2 - top - h / 2}px) scale(${k})`;

  const veil = document.createElement('button');
  veil.type = 'button';
  veil.className = 'oa-folder-veil';
  veil.setAttribute('aria-label', 'Tutup');

  const fly = paperEl.cloneNode(true) as HTMLButtonElement;
  fly.classList.add('oa-folder-fly');
  fly.setAttribute('tabindex', '-1');
  fly.style.left = `${left}px`;
  fly.style.top = `${top}px`;
  fly.style.width = `${w}px`;
  fly.style.height = `${h}px`;
  fly.style.transform = from;

  document.body.append(veil, fly);
  paperEl.style.visibility = 'hidden';

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const opt: KeyframeAnimationOptions = {
    duration: reduced ? 0 : 520,
    easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
    fill: 'both',
  };

  const a = fly.animate([{ transform: from }, { transform: to }], opt);
  const b = veil.animate([{ opacity: 0 }, { opacity: 1 }], opt);
  veil.focus();

  const close = () => {
    veil.onclick = null;
    window.removeEventListener('keydown', onEsc);
    a.reverse();
    b.reverse();
    a.onfinish = () => {
      fly.remove();
      veil.remove();
      paperEl.style.visibility = '';
      activeFolderZoomBusy = false;
      paperEl.focus();
    };
  };

  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };

  veil.onclick = close;
  window.addEventListener('keydown', onEsc);
}

function FolderStatCard({
  item,
  onOpenChange,
}: {
  item: StatSlideItem;
  onOpenChange?: (open: boolean) => void;
}) {
  const tone = item.tone ?? 'neutral';
  const names = item.names ?? [];
  const n = names.length;
  const paperItems = n > 9 ? [...names.slice(0, 8), `+${n - 8} lainnya`] : names;
  const rows = Math.ceil(paperItems.length / 3);

  const folderRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(false);
  const [isOpen, setIsOpen] = useState(false);

  const setOpenState = useCallback(
    (next: boolean) => {
      setIsOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange]
  );

  useEffect(() => {
    const onDocPointerDown = (e: PointerEvent) => {
      if (activeFolderZoomBusy) return;
      if (folderRef.current && !folderRef.current.contains(e.target as Node)) {
        if (pinnedRef.current || isOpen) {
          pinnedRef.current = false;
          setOpenState(false);
        }
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    return () => document.removeEventListener('pointerdown', onDocPointerDown);
  }, [isOpen, setOpenState]);

  const dotClass =
    tone === 'success'
      ? 'bg-[var(--color-success)]'
      : tone === 'warning'
        ? 'bg-[var(--color-warning)]'
        : 'bg-[var(--color-text-subtle)]';

  return (
    <div
      ref={folderRef}
      style={{ ['--oa-tilt' as string]: n ? '-28deg' : '-40deg' }}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setOpenState(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse' && !pinnedRef.current && !activeFolderZoomBusy) {
          setOpenState(false);
        }
      }}
      className={`oa-folder ${isOpen ? 'is-open' : ''} relative h-[148px] w-full select-none`}
    >
      {/* Back folder recessed silhouette (theme-aware: light vs dark, same colors & size) */}
      <svg
        viewBox="0 0 320 148"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <path
          d="M0 24 C0 10.745 10.745 0 24 0 L296 0 C309.255 0 320 10.745 320 24 L320 124 C320 137.255 309.255 148 296 148 L24 148 C10.745 148 0 137.255 0 124 Z"
          className="fill-[#e0d6ca] dark:fill-[#1d234a] transition-colors duration-200"
        />
      </svg>

      {/* Empty label inside back pocket OR staggered peeking/popping name papers */}
      {n === 0 ? (
        <span className="oa-folder-empty text-[var(--color-text-muted)] dark:text-[#c9c6e0]">
          Belum ada data
        </span>
      ) : (
        paperItems.map((name, i) => {
          const row = Math.floor(i / 3);
          const inRow = Math.min(3, paperItems.length - row * 3);
          const col = i % 3;
          const mid = col - (inRow - 1) / 2;
          const rowStep = rows === 3 ? 28 : 34;
          const up = (rows - 1 - row) * rowStep + 14 - (mid !== 0 ? 0 : 6);
          const rowZClass = row === 0 ? 'z-[2]' : row === 1 ? 'z-[3]' : 'z-[4]';

          // Subtle peeking resting pose when closed so non-empty folders visually show contents inside
          const peekY =
            row === 0
              ? mid < 0
                ? -28
                : mid === 0
                  ? -24
                  : -18
              : -12 + Math.min(row - 1, 2) * 3;
          const peekX = mid * 3;
          const peekR = row === 0 ? mid * 4 : mid * 2;

          return (
            <button
              key={`${name}-${i}`}
              type="button"
              tabIndex={isOpen ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation();
                launchFolderPaperZoom(e.currentTarget);
              }}
              style={{
                left: `${50 + mid * 29}%`,
                ['--oa-peek-x' as string]: `${peekX}px`,
                ['--oa-peek-y' as string]: `${peekY}px`,
                ['--oa-peek-r' as string]: `${peekR}deg`,
                ['--oa-x' as string]: `${mid * 6}px`,
                ['--oa-y' as string]: `${-34 - up}px`,
                ['--oa-r' as string]: `${mid * 6}deg`,
                ['--oa-delay' as string]: `${i * 30}ms`,
              }}
              className={`oa-folder-paper-item ${rowZClass}`}
            >
              {name}
            </button>
          );
        })
      )}

      {/* Front curved-notch folder flap — tilts open toward user on hover or tap */}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-label={`${item.label}: ${item.value}`}
        onClick={() => {
          const next = !pinnedRef.current;
          pinnedRef.current = next;
          setOpenState(next);
        }}
        className="oa-folder-front"
      >
        <svg
          viewBox="0 0 320 148"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <path
            d="M0 44 C0 30.745 10.745 20 24 20 L100 20 C128 20 142 42 172 42 L296 42 C309.255 42 320 52.745 320 66 L320 124 C320 137.255 309.255 148 296 148 L24 148 C10.745 148 0 137.255 0 124 Z"
            className="fill-[#f3ede5] stroke-[#dfd5ca] dark:fill-[#262d59] dark:stroke-[#38427a] transition-colors duration-200"
            strokeWidth="1.5"
          />
        </svg>

        {/* Folder Front Content */}
        <div className="relative z-10 flex h-full flex-col justify-between px-6 pt-14 pb-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[var(--color-text-muted)] truncate">
              {item.label}
            </p>
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full shrink-0 ${dotClass}`}
            />
          </div>
          <div className="flex items-baseline gap-2.5">
            <p className="text-4xl font-bold font-mono tabular-nums tracking-tight text-[var(--color-text)] leading-none">
              {item.value}
            </p>
            {item.showUserIcon && (
              <Users className="w-5 h-5 text-[var(--color-text-subtle)] shrink-0" aria-hidden="true" />
            )}
          </div>
        </div>
      </button>
    </div>
  );
}

function StatsCarousel({ items }: { items: StatSlideItem[] }) {
  const [openLabel, setOpenLabel] = useState<string | null>(null);

  // Fixed static breathing gap above folders — no hover gap shift or push-down animation
  return (
    <div className="relative z-20 grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5 pt-4">
      {items.map((item) => {
        const active = openLabel === item.label;
        return (
          <div key={item.label} className={`relative ${active ? 'z-30' : 'z-10'}`}>
            <FolderStatCard
              item={item}
              onOpenChange={(open) => {
                setOpenLabel((prev) => {
                  if (open) return item.label;
                  return prev === item.label ? null : prev;
                });
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

function AttendanceMethodIcon({ source }: { source?: string }) {
  const normalized = (source || '').toLowerCase();
  const label = formatAttendanceSource(source);
  const Icon =
    normalized === 'rfid'
      ? CreditCard
      : normalized === 'qr'
        ? QrCode
        : normalized === 'fingerprint'
          ? Fingerprint
          : normalized === 'manual'
            ? SlidersHorizontal
            : KeyRound;

  return (
    <span
      title={`Metode: ${label}`}
      aria-label={`Metode: ${label}`}
      className="inline-flex items-center justify-center w-5 h-5 rounded-[var(--radius-sm)] bg-[var(--color-surface-muted)] border border-[var(--color-border)] text-[var(--color-text-muted)] shrink-0"
    >
      <Icon className="w-3 h-3" aria-hidden="true" />
    </span>
  );
}

export function DashboardWireframe({
  refreshTrigger = 0,
  greetingName,
}: {
  refreshTrigger?: number;
  greetingName?: string;
}) {
  const { draftTheme } = useTheme();
  const { pushToast } = useToast();
  const isOnline = useOnlineStatus();
  const offlineTimedOut = useOfflineTimeout(isOnline, 5000);
  const { tryRefresh, isCoolingDown, remainingSeconds } = useRefreshCooldown(4000);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(() =>
    getCachedData<DashboardSnapshot>('dashboard_snapshot')
  );
  const [loading, setLoading] = useState(() => !getCachedData<DashboardSnapshot>('dashboard_snapshot'));
  const showSkeleton = useMinShimmer(loading, 1200);

  const [resetNotifData, setResetNotifData] = useState<PasswordResetListResponse | null>(() =>
    getCachedData<PasswordResetListResponse>('aslab_password_reset_requests')
  );
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [notifTab, setNotifTab] = useState<'requests' | 'device_logs' | 'late_confirmations'>('requests');
  const [resolvingLateId, setResolvingLateId] = useState<string | null>(null);
  const [activeResetRequest, setActiveResetRequest] = useState<PasswordResetRequestItem | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [newResetPassword, setNewResetPassword] = useState('');
  const [showNewResetPassword, setShowNewResetPassword] = useState(false);
  const [resolvingReset, setResolvingReset] = useState(false);
  const [resetFormError, setResetFormError] = useState<string | null>(null);
  const [resetSuccessResult, setResetSuccessResult] = useState<{
    memberName: string;
    username: string;
    newPassword: string;
    phone: string;
    messageText: string;
  } | null>(null);
  const [copiedResetMessage, setCopiedResetMessage] = useState(false);
  const isDesktopApp = isTauriDesktop();
  const [pushPerm, setPushPerm] = useState<NotificationPermission | 'unsupported'>(() => {
    if (isDesktopApp) return 'default';
    return isDesktopNotificationSupported() ? Notification.permission : 'unsupported';
  });
  const [enablingPush, setEnablingPush] = useState(false);
  const [approvingDeviceReqId, setApprovingDeviceReqId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getDesktopNotificationPermission().then((perm) => {
      if (active) setPushPerm(perm);
    });
    return () => {
      active = false;
    };
  }, []);

  const [recentSearch, setRecentSearch] = useState('');
  const debouncedRecentSearch = useDebouncedValue(recentSearch, 400);
  const [statusFilter, setStatusFilter] = useState<'all' | 'on_time' | 'late'>('all');
  const [sortKey, setSortKey] = useState<'name' | 'checkIn' | 'status' | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleToggleSort = (key: 'name' | 'checkIn' | 'status') => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const loadResetNotifications = useCallback(async () => {
    try {
      const res = await fetchAndCache<PasswordResetListResponse>(
        'aslab_password_reset_requests',
        '/aslab/password-reset-requests'
      );
      setResetNotifData(res.data);
    } catch {
      // ignore silent background refresh errors
    }
  }, []);

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [dashRes] = await Promise.all([
          fetchAndCache<DashboardSnapshot>('dashboard_snapshot', '/dashboard'),
          loadResetNotifications(),
        ]);
        setSnapshot(dashRes.data);
      } catch (err) {
        if (!silent) {
          pushToast({
            type: 'error',
            title: 'Gagal memuat dashboard',
            message: err instanceof ApiError ? err.message : undefined,
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [loadResetNotifications, pushToast]
  );

  useEffect(() => {
    const hasCache = Boolean(getCachedData<DashboardSnapshot>('dashboard_snapshot'));
    void loadDashboard(hasCache);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadDashboard(true);
      }
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [loadDashboard, refreshTrigger]);

  const openResetActionModal = (reqItem: PasswordResetRequestItem) => {
    setNotifModalOpen(false);
    setActiveResetRequest(reqItem);
    setSelectedMemberId(reqItem.matchedMemberId ? String(reqItem.matchedMemberId) : '');
    setNewResetPassword('');
    setShowNewResetPassword(false);
    setResetFormError(null);
    setResetSuccessResult(null);
    setCopiedResetMessage(false);
  };

  const closeResetActionModal = () => {
    setActiveResetRequest(null);
    setResetFormError(null);
    setResetSuccessResult(null);
    setNewResetPassword('');
    setCopiedResetMessage(false);
  };

  const handleResolveResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeResetRequest) return;
    setResetFormError(null);

    const memberIdNum = Number(selectedMemberId);
    if (!Number.isSafeInteger(memberIdNum) || memberIdNum <= 0) {
      setResetFormError('Pilih akun asisten terlebih dahulu.');
      return;
    }
    if (newResetPassword.length < 4) {
      setResetFormError('Password baru minimal 4 karakter.');
      return;
    }

    setResolvingReset(true);
    try {
      const res = await apiRequest<{
        request: PasswordResetRequestItem;
        member: { id: number; name: string; code: string; username: string };
      }>(`/aslab/password-reset-requests/${encodeURIComponent(activeResetRequest.id)}/resolve`, {
        method: 'POST',
        body: {
          memberId: memberIdNum,
          password: newResetPassword,
        },
      });

      const { member } = res.data;
      const messageText = [
        `Halo ${member.name}, permintaan reset password akun Asisten Lab kamu sudah diproses.`,
        '',
        `Username: ${member.username}`,
        `Password Baru: ${newResetPassword}`,
        '',
        'Silakan login kembali menggunakan password baru tersebut.',
      ].join('\n');

      setResetSuccessResult({
        memberName: member.name,
        username: member.username,
        newPassword: newResetPassword,
        phone: activeResetRequest.phone,
        messageText,
      });

      invalidateCache('aslab_password_reset_requests');
      void loadResetNotifications();

      pushToast({
        type: 'success',
        title: 'Password berhasil direset',
        message: `Password untuk ${member.name} telah diperbarui.`,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Gagal mereset password asisten.';
      setResetFormError(msg);
      pushToast({
        type: 'error',
        title: 'Gagal reset password',
        message: msg,
      });
    } finally {
      setResolvingReset(false);
    }
  };

  const handleCopyResetMessage = async () => {
    if (!resetSuccessResult) return;
    try {
      await navigator.clipboard.writeText(resetSuccessResult.messageText);
      setCopiedResetMessage(true);
      pushToast({
        type: 'success',
        title: 'Pesan disalin',
        message: 'Pesan siap dikirim ke WhatsApp asisten.',
      });
      window.setTimeout(() => setCopiedResetMessage(false), 2500);
    } catch {
      pushToast({
        type: 'error',
        title: 'Gagal menyalin pesan',
        message: 'Salin teks secara manual dari kotak pesan.',
      });
    }
  };

  const handleEnableDesktopPush = async () => {
    setEnablingPush(true);
    try {
      const res = await subscribeAdminToWebPush();
      const updatedPerm = await getDesktopNotificationPermission();
      setPushPerm(res.ok ? 'granted' : updatedPerm);
      if (res.ok) {
        pushToast({
          type: 'success',
          title: isDesktopApp ? 'Notifikasi Windows aktif' : 'Push notifikasi aktif',
          message: isDesktopApp
            ? 'Pop-up Windows akan muncul otomatis saat ada permintaan baru.'
            : 'Notifikasi permintaan reset password & device akan muncul sebagai pop-up.',
        });
      } else if (res.reason === 'denied') {
        pushToast({
          type: 'warning',
          title: 'Izin notifikasi ditolak',
          message: isDesktopApp
            ? 'Periksa izin notifikasi aplikasi di Pengaturan Windows → System → Notifications.'
            : 'Aktifkan izin notifikasi di pengaturan browser agar pop-up dapat muncul.',
        });
      } else {
        pushToast({
          type: 'warning',
          title: 'Push tidak tersedia',
          message: isDesktopApp
            ? 'Installer desktop perlu di-update ke versi terbaru agar notifikasi Windows aktif.'
            : 'Browser atau perangkat ini belum mendukung push notifikasi latar belakang.',
        });
      }
    } finally {
      setEnablingPush(false);
    }
  };

  const handleApproveDeviceReset = async (reqItem: PasswordResetRequestItem) => {
    if (!reqItem.matchedMemberId) {
      openResetActionModal(reqItem);
      return;
    }
    setApprovingDeviceReqId(reqItem.id);
    try {
      const res = await apiRequest<{
        member: { id: number; name: string; code: string; username: string };
        log: DeviceResetLogEntry;
      }>(`/aslab/device-reset-requests/${encodeURIComponent(reqItem.id)}/resolve`, {
        method: 'POST',
        body: { memberId: reqItem.matchedMemberId },
      });
      invalidateCache('aslab_password_reset_requests');
      await loadResetNotifications();
      pushToast({
        type: 'success',
        title: 'Reset device disetujui',
        message: `Kunci perangkat ${res.data.member.name} telah dibuka.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menyetujui reset device',
        message: err instanceof ApiError ? err.message : 'Silakan coba lagi.',
      });
    } finally {
      setApprovingDeviceReqId(null);
    }
  };

  const handleResolveDeviceModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeResetRequest) return;
    setResetFormError(null);
    const memberIdNum = Number(selectedMemberId);
    if (!Number.isSafeInteger(memberIdNum) || memberIdNum <= 0) {
      setResetFormError('Pilih akun asisten terlebih dahulu.');
      return;
    }
    setResolvingReset(true);
    try {
      const res = await apiRequest<{
        member: { id: number; name: string; code: string; username: string };
      }>(`/aslab/device-reset-requests/${encodeURIComponent(activeResetRequest.id)}/resolve`, {
        method: 'POST',
        body: { memberId: memberIdNum },
      });
      invalidateCache('aslab_password_reset_requests');
      void loadResetNotifications();
      closeResetActionModal();
      pushToast({
        type: 'success',
        title: 'Reset device disetujui',
        message: `Kunci perangkat ${res.data.member.name} telah dibuka.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyetujui reset device.';
      setResetFormError(msg);
      pushToast({ type: 'error', title: 'Gagal reset device', message: msg });
    } finally {
      setResolvingReset(false);
    }
  };

  const handleResolveLateConfirmation = async (
    item: LateConfirmationRequestItem,
    decision: 'approve' | 'reject'
  ) => {
    setResolvingLateId(item.id);
    try {
      await apiRequest<{ request: LateConfirmationRequestItem }>(
        `/aslab/late-confirmations/${encodeURIComponent(item.id)}/resolve`,
        {
          method: 'POST',
          body: { decision },
        }
      );
      invalidateCache('aslab_password_reset_requests');
      invalidateCache('dashboard_snapshot');
      await loadDashboard(true);
      pushToast({
        type: decision === 'approve' ? 'success' : 'info',
        title:
          decision === 'approve'
            ? 'Keterlambatan dikonfirmasi tepat waktu'
            : 'Permintaan keterlambatan ditolak',
        message:
          decision === 'approve'
            ? `Status absensi ${item.memberName} diubah menjadi Tepat Waktu.`
            : `Status absensi ${item.memberName} tetap tercatat Terlambat.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memproses konfirmasi',
        message: err instanceof ApiError ? err.message : 'Silakan coba lagi.',
      });
    } finally {
      setResolvingLateId(null);
    }
  };

  const resetRequests = resetNotifData?.items ?? [];
  const pendingResetItems = resetRequests.filter((item) => item.status === 'pending');
  const resolvedResetItems = resetRequests.filter((item) => item.status === 'resolved');
  const deviceResetLogs = resetNotifData?.deviceResetLogs ?? [];
  const lateConfirmations = resetNotifData?.lateConfirmations ?? [];
  const pendingLateItems = lateConfirmations.filter((item) => item.status === 'pending');
  const resolvedLateItems = lateConfirmations.filter((item) => item.status !== 'pending');
  const pendingResetCount = pendingResetItems.length + pendingLateItems.length;
  const registeredAssistants = resetNotifData?.assistants ?? [];

  const parseTimeSortValue = (value: string): number => {
    const match = /(\d{1,2})[:.](\d{2})/.exec(value || '');
    if (!match) return Number.POSITIVE_INFINITY;
    return Number(match[1]) * 60 + Number(match[2]);
  };

  const filteredRecent = (snapshot?.recent || [])
    .filter((r) => {
      const q = debouncedRecentSearch.trim().toLowerCase();
      if (
        q &&
        !r.memberName.toLowerCase().includes(q) &&
        !r.memberCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (statusFilter !== 'all' && r.status !== statusFilter) {
        return false;
      }
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (!sortKey) return 0;
      const mult = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'name') {
        return a.memberName.localeCompare(b.memberName, 'id', { sensitivity: 'base' }) * mult;
      }
      if (sortKey === 'checkIn') {
        const av = parseTimeSortValue(a.checkInTime);
        const bv = parseTimeSortValue(b.checkInTime);
        if (av === bv) return 0;
        if (!Number.isFinite(av)) return 1;
        if (!Number.isFinite(bv)) return -1;
        return (av - bv) * mult;
      }
      const rank = (s: 'on_time' | 'late') => (s === 'on_time' ? 0 : 1);
      return (rank(a.status) - rank(b.status)) * mult;
    });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">
          Selamat {getIndonesianGreeting()}, {greetingName?.trim() || 'AT'}
        </h1>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setNotifModalOpen(true);
              void loadResetNotifications();
            }}
            aria-label={
              pendingResetCount > 0
                ? `Notifikasi reset (${pendingResetCount} baru)`
                : 'Notifikasi reset'
            }
            title="Notifikasi Reset Kata Sandi / Perangkat"
            className={`oa-press relative h-9 w-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border transition-colors cursor-pointer ${
              pendingResetCount > 0
                ? 'border-[var(--color-accent)] bg-[var(--color-surface-elevated)] text-[var(--color-accent)] hover:bg-[var(--color-surface-muted)]'
                : 'border-[var(--color-border-strong)] bg-[var(--color-surface-elevated)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
            }`}
          >
            <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
            {pendingResetCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-[var(--color-bg)]">
                {pendingResetCount > 9 ? '9+' : pendingResetCount}
              </span>
            )}
          </button>
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              tryRefresh(async () => {
                invalidateCache('dashboard_snapshot');
                await loadDashboard(false);
              })
            }
            aria-label="Segarkan"
            title={isCoolingDown ? `Tunggu ${remainingSeconds}d` : 'Segarkan'}
            className="px-2.5"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {!isOnline && !snapshot ? (
        <NoInternetState
          onReload={() => {
            if (navigator.onLine) {
              void loadDashboard(false);
            } else {
              window.location.reload();
            }
          }}
        />
      ) : offlineTimedOut && !snapshot ? (
        <NoInternetState
          onReload={() => {
            if (navigator.onLine) {
              void loadDashboard(false);
            } else {
              window.location.reload();
            }
          }}
        />
      ) : showSkeleton && !snapshot ? (
        <DashboardSkeleton />
      ) : (
      <>
      {draftTheme.showDashboardKpi && (
        <div data-tour="dashboard-stats">
          <StatsCarousel
            items={[
              {
                label: 'Hadir',
                value: snapshot ? snapshot.presentToday : '—',
                names:
                  snapshot?.presentNames ??
                  Array.from(new Set((snapshot?.recent ?? []).map((r) => r.memberName))).filter(Boolean),
                tone: 'success',
              },
              {
                label: 'Belum Hadir',
                value: snapshot ? snapshot.notYetPresent : '—',
                names: snapshot?.notYetPresentNames ?? [],
                tone: 'neutral',
              },
              {
                label: 'Terlambat',
                value: snapshot ? snapshot.lateToday : '—',
                names:
                  snapshot?.lateNames ??
                  Array.from(
                    new Set(
                      (snapshot?.recent ?? [])
                        .filter((r) => r.status === 'late')
                        .map((r) => r.memberName)
                    )
                  ).filter(Boolean),
                tone: 'warning',
              },
            ]}
          />
        </div>
      )}

      <div data-tour="dashboard-table">
      <Card>
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pb-4 mb-5 border-b border-[var(--color-border)]">
          <h2 className="text-base font-semibold tracking-tight text-left">Absensi Terbaru</h2>

          <div className="flex items-center gap-2 flex-nowrap w-full md:w-auto">
            <div className="relative flex-1 min-w-0 md:w-56 md:flex-none">
              <Search
                className="w-3.5 h-3.5 text-[var(--color-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={recentSearch}
                onChange={(e) => setRecentSearch(e.target.value)}
                placeholder="Cari nama / kode..."
                aria-label="Cari absensi terbaru"
                className="h-9 w-full pl-8 pr-2.5 text-xs bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
              />
            </div>

            {/* Single direct status dropdown filter */}
            <div className="relative shrink-0">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'on_time' | 'late')}
                aria-label="Filter status absensi terbaru"
                className="oa-press h-9 pl-3 pr-8 text-xs font-medium bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
              >
                <option value="all">Semua Status</option>
                <option value="on_time">Tepat Waktu</option>
                <option value="late">Terlambat</option>
              </select>
              <ChevronDown
                className="w-3.5 h-3.5 text-[var(--color-text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        <Table
          animateKey={`${statusFilter}:${sortKey ?? 'none'}:${sortDir}:${debouncedRecentSearch}:${loading}`}
          rows={filteredRecent}
          rowKey={(r) => r.id}
          emptyText={loading ? 'Memuat data absensi...' : 'Belum ada absensi hari ini.'}
          columns={[
            {
              key: 'name',
              header: 'Nama',
              sortable: true,
              sortDirection: sortKey === 'name' ? sortDir : null,
              onSort: () => handleToggleSort('name'),
              render: (r) => <span className="font-medium">{r.memberName}</span>,
            },
            {
              key: 'in',
              header: 'Jam Masuk',
              align: 'right',
              sortable: true,
              sortDirection: sortKey === 'checkIn' ? sortDir : null,
              onSort: () => handleToggleSort('checkIn'),
              render: (r) => r.checkInTime,
            },
            {
              key: 'status',
              header: 'Status',
              sortable: true,
              sortDirection: sortKey === 'status' ? sortDir : null,
              onSort: () => handleToggleSort('status'),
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
      </div>
      </>
      )}

      {/* Modal Daftar Notifikasi Permintaan Reset Password / Device / Konfirmasi Keterlambatan */}
      <Modal
        open={notifModalOpen}
        onClose={() => setNotifModalOpen(false)}
        title="Notifikasi & Permintaan"
        description="Kelola reset password, log reset device, dan konfirmasi keterlambatan jaringan lambat."
      >
        <div className="space-y-4 text-left">
          {pushPerm !== 'unsupported' && (
            <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--color-text)]">
                  {isDesktopApp ? 'Notifikasi Windows (Desktop)' : 'Push Notifikasi Desktop'}
                </p>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  {pushPerm === 'granted'
                    ? 'Aktif — pop-up muncul saat ada permintaan baru.'
                    : pushPerm === 'denied'
                      ? isDesktopApp
                        ? 'Diblokir di Pengaturan Windows.'
                        : 'Diblokir di pengaturan browser.'
                      : 'Aktifkan agar pop-up muncul otomatis.'}
                </p>
              </div>
              {pushPerm === 'granted' ? (
                <Badge variant="success" label="Aktif" />
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  loading={enablingPush}
                  disabled={pushPerm === 'denied'}
                  onClick={() => void handleEnableDesktopPush()}
                  className="shrink-0"
                >
                  Aktifkan
                </Button>
              )}
            </div>
          )}

          <SegmentedSwitch<'requests' | 'device_logs' | 'late_confirmations'>
            ariaLabel="Tab notifikasi"
            value={notifTab}
            onChange={setNotifTab}
            className="w-full [&>button]:flex-1 [&>button]:justify-center [&>button]:text-[11px] sm:[&>button]:text-xs [&>button]:px-2"
            options={[
              {
                id: 'requests',
                label:
                  pendingResetItems.length > 0
                    ? `Reset PW (${pendingResetItems.length})`
                    : 'Reset PW',
              },
              {
                id: 'device_logs',
                label: `Log Device (${deviceResetLogs.length})`,
              },
              {
                id: 'late_confirmations',
                label:
                  pendingLateItems.length > 0
                    ? `Konfirmasi Telat (${pendingLateItems.length})`
                    : 'Konfirmasi Telat',
              },
            ]}
          />

          <div key={notifTab} className="oa-tab-panel max-h-[55vh] overflow-y-auto pr-1">
            {notifTab === 'requests' ? (
              resetRequests.length === 0 ? (
                <div className="py-8 flex flex-col items-center text-center gap-2.5">
                  <StoryIllustration variant="empty" className="w-32" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[var(--color-text)]">
                      Belum ada permintaan masuk
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Permintaan reset password &amp; device dari asisten akan muncul di sini.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {pendingResetItems.length > 0 && (
                    <div className="space-y-2.5">
                      <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                        Menunggu Tindakan ({pendingResetItems.length})
                      </p>
                      {pendingResetItems.map((item) => {
                        const isDevice = item.type === 'device';
                        return (
                          <div
                            key={item.id}
                            className="p-3.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="text-sm font-semibold text-[var(--color-text)] truncate">
                                  {item.matchedMemberName || item.name}
                                </p>
                                <Badge
                                  variant={isDevice ? 'neutral' : 'warning'}
                                  label={isDevice ? 'Reset Device' : 'Reset Password'}
                                />
                              </div>
                              <p className="text-xs font-mono text-[var(--color-text-muted)]">
                                {item.phone}
                              </p>
                              {isDevice && item.previousDeviceLabel && (
                                <p className="text-[11px] text-[var(--color-text-muted)]">
                                  Perangkat: <span className="font-medium text-[var(--color-text)]">{item.previousDeviceLabel}</span>
                                </p>
                              )}
                              <p className="text-[11px] text-[var(--color-text-subtle)]">
                                {formatResetRequestTime(item.createdAt)}
                                {item.matchedUsername ? ` · Akun: @${item.matchedUsername}` : ''}
                              </p>
                            </div>
                            {isDevice ? (
                              <Button
                                size="sm"
                                loading={approvingDeviceReqId === item.id}
                                onClick={() => void handleApproveDeviceReset(item)}
                                className="shrink-0"
                              >
                                Setujui Reset
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                onClick={() => openResetActionModal(item)}
                                className="shrink-0"
                              >
                                Reset Password
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {resolvedResetItems.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-[var(--color-border)]">
                      <p className="text-xs font-semibold text-[var(--color-text-subtle)]">
                        Sudah Diproses ({resolvedResetItems.length})
                      </p>
                      {resolvedResetItems.slice(0, 10).map((item) => {
                        const isDevice = item.type === 'device';
                        return (
                          <div
                            key={item.id}
                            className="p-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] flex items-center justify-between gap-3 opacity-85"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                                {item.matchedMemberName || item.name} ·{' '}
                                <span className="font-normal text-[var(--color-text-muted)]">
                                  {isDevice ? 'Device' : 'Password'}
                                </span>
                              </p>
                              <p className="text-[11px] font-mono text-[var(--color-text-muted)]">
                                {item.phone}
                              </p>
                            </div>
                            <Badge variant="success" label="Selesai" />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )
            ) : notifTab === 'device_logs' ? (
              deviceResetLogs.length === 0 ? (
                <div className="py-8 flex flex-col items-center text-center gap-2.5">
                  <StoryIllustration variant="empty" className="w-32" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-[var(--color-text)]">
                      Belum ada log reset device
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Setiap reset perangkat (otomatis maupun disetujui admin) akan tercatat di sini.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {deviceResetLogs.map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                          {log.memberName}
                          {log.username ? (
                            <span className="font-mono font-normal text-[var(--color-text-muted)]">
                              {' '}
                              (@{log.username})
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-[var(--color-text-muted)] break-words">
                          Perangkat: {log.previousDeviceLabel}
                        </p>
                        <p className="text-[11px] font-mono text-[var(--color-text-subtle)]">
                          {log.dateLabel} · {log.timeLabel}
                        </p>
                      </div>
                      <Badge
                        variant={log.resetType === 'auto' ? 'neutral' : 'success'}
                        label={log.resetType === 'auto' ? 'Otomatis' : 'Admin'}
                      />
                    </div>
                  ))}
                </div>
              )
            ) : lateConfirmations.length === 0 ? (
              <div className="py-8 flex flex-col items-center text-center gap-2.5">
                <StoryIllustration variant="empty" className="w-32" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[var(--color-text)]">
                    Belum ada konfirmasi keterlambatan
                  </p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Jika asisten login/mulai scan sebelum batas telat namun submit terlambat akibat jaringan lambat, permintaan konfirmasi akan muncul di sini.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {pendingLateItems.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                      Menunggu Konfirmasi ({pendingLateItems.length})
                    </p>
                    {pendingLateItems.map((item) => (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-[var(--radius-md)] border border-[var(--color-warning-border)] bg-[var(--color-bg)] space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-semibold text-[var(--color-text)] truncate">
                              {item.memberName}
                              {item.username ? (
                                <span className="font-mono font-normal text-xs text-[var(--color-text-muted)]">
                                  {' '}
                                  (@{item.username})
                                </span>
                              ) : null}
                            </p>
                            <p className="text-[11px] font-mono text-[var(--color-text-muted)]">
                              {item.shiftLabel} · Batas {item.deadlineLabel}
                            </p>
                          </div>
                          <Badge variant="warning" label={`+${item.delayMinutes} mnt`} />
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px] rounded-[var(--radius-sm)] bg-[var(--color-surface)] border border-[var(--color-border)] px-2.5 py-2 font-mono">
                          <div>
                            <span className="block text-[10px] font-sans text-[var(--color-text-subtle)]">
                              Login / Mulai Scan
                            </span>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              {item.loginTimeLabel}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] font-sans text-[var(--color-text-subtle)]">
                              Submit Tercatat
                            </span>
                            <span className="font-semibold text-amber-600 dark:text-amber-400">
                              {item.submitTimeLabel}
                            </span>
                          </div>
                        </div>

                        <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
                          {item.reason}
                        </p>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={resolvingLateId === item.id}
                            onClick={() => void handleResolveLateConfirmation(item, 'reject')}
                          >
                            Tolak
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            loading={resolvingLateId === item.id}
                            onClick={() => void handleResolveLateConfirmation(item, 'approve')}
                          >
                            Konfirmasi Tepat Waktu
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {resolvedLateItems.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-[var(--color-border)]">
                    <p className="text-xs font-semibold text-[var(--color-text-subtle)]">
                      Riwayat Keputusan ({resolvedLateItems.length})
                    </p>
                    {resolvedLateItems.slice(0, 10).map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] flex items-center justify-between gap-3 opacity-85"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                            {item.memberName} · {item.shiftLabel}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--color-text-muted)]">
                            Scan {item.loginTimeLabel} → Submit {item.submitTimeLabel}
                          </p>
                        </div>
                        <Badge
                          variant={item.status === 'approved' ? 'success' : 'danger'}
                          label={item.status === 'approved' ? 'Tepat Waktu' : 'Ditolak'}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* Modal Eksekusi Reset Password / Pilih Akun Reset Device */}
      <Modal
        open={Boolean(activeResetRequest)}
        onClose={closeResetActionModal}
        title={
          activeResetRequest?.type === 'device'
            ? 'Setujui Reset Device'
            : resetSuccessResult
              ? 'Password Berhasil Direset'
              : 'Reset Password Asisten'
        }
        description={
          resetSuccessResult
            ? 'Kirimkan kredensial baru ke asisten melalui WhatsApp atau salin pesan di bawah.'
            : activeResetRequest
              ? `Permintaan dari ${activeResetRequest.name} (${activeResetRequest.phone})`
              : undefined
        }
      >
        {resetSuccessResult ? (
          <div className="space-y-4 text-left">
            <div className="rounded-[var(--radius-md)] border border-emerald-200 bg-emerald-50/70 px-4 py-3 flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-emerald-900 space-y-0.5">
                <p className="font-semibold">
                  Password untuk {resetSuccessResult.memberName} berhasil diperbarui.
                </p>
                <p>
                  Username: <span className="font-mono font-semibold">{resetSuccessResult.username}</span>
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[var(--color-text-muted)]">
                Pesan siap kirim ke {resetSuccessResult.phone}
              </p>
              <pre className="whitespace-pre-wrap break-words rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 text-xs font-sans text-[var(--color-text)] leading-relaxed">
                {resetSuccessResult.messageText}
              </pre>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
              <a
                href={buildSafeWhatsAppUrl(resetSuccessResult.phone, resetSuccessResult.messageText)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-[var(--radius-md)] bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Kirim via WhatsApp</span>
              </a>
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={() => void handleCopyResetMessage()}
                className="sm:w-auto"
              >
                {copiedResetMessage ? (
                  <>
                    <Check className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    <span>Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Salin Pesan</span>
                  </>
                )}
              </Button>
            </div>

            <div className="flex justify-end pt-2 border-t border-[var(--color-border)]">
              <Button type="button" variant="ghost" size="sm" onClick={closeResetActionModal}>
                Selesai
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) =>
              void (
                activeResetRequest?.type === 'device'
                  ? handleResolveDeviceModal(e)
                  : handleResolveResetPassword(e)
              )
            }
            className="space-y-4 text-left"
          >
            <div>
              <label
                htmlFor="reset-select-assistant"
                className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5"
              >
                Pilih Akun Asisten
              </label>
              <div className="relative">
                <select
                  id="reset-select-assistant"
                  value={selectedMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  required
                  className="oa-press w-full h-10 pl-3 pr-9 text-sm bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] appearance-none focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] cursor-pointer"
                >
                  <option value="">-- Pilih asisten terdaftar --</option>
                  {registeredAssistants.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} {a.username ? `(@${a.username})` : `(#${a.code})`}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="w-4 h-4 text-[var(--color-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>

            {activeResetRequest?.type === 'device' ? (
              resetFormError ? (
                <p className="text-xs text-[var(--color-danger)]">{resetFormError}</p>
              ) : null
            ) : (
              <Input
                label="Password Baru"
                type={showNewResetPassword ? 'text' : 'password'}
                value={newResetPassword}
                onChange={(e) => setNewResetPassword(e.target.value)}
                placeholder="Minimal 4 karakter"
                autoComplete="new-password"
                error={resetFormError || undefined}
                required
                rightSlot={
                  <button
                    type="button"
                    onClick={() => setShowNewResetPassword((v) => !v)}
                    aria-label={showNewResetPassword ? 'Sembunyikan password' : 'Lihat password'}
                    className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
                  >
                    {showNewResetPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                }
              />
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--color-border)]">
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={closeResetActionModal}
                disabled={resolvingReset}
              >
                Batal
              </Button>
              <Button type="submit" size="md" loading={resolvingReset}>
                {activeResetRequest?.type === 'device'
                  ? 'Setujui Reset Device'
                  : 'Simpan Password Baru'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

function formatAttendanceSource(source?: string): string {
  const normalized = (source || '').toLowerCase();
  if (normalized === 'manual') return 'Manual';
  if (normalized === 'rfid') return 'RFID';
  if (normalized === 'qr') return 'QR Code';
  if (normalized === 'fingerprint') return 'Fingerprint';
  return 'PIN';
}

export function MembersWireframe({
  portalProfileType = 'employee',
}: {
  portalProfileType?: UserProfileType;
}) {
  const { pushToast } = useToast();
  const { draftTheme, updateActiveDataView } = useTheme();

  const [rows, setRows] = useState<MemberRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newRfidUid, setNewRfidUid] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [pinTarget, setPinTarget] = useState<MemberRow | null>(null);
  const [resetPinValue, setResetPinValue] = useState('');
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Merged 2-tab Edit Modal state: Tab 1 = Data Diri, Tab 2 = Data [Karyawan/Siswa/Mahasiswa]
  const [editTarget, setEditTarget] = useState<MemberRow | null>(null);
  const [editTab, setEditTab] = useState<'profile' | 'context'>('profile');
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editPin, setEditPin] = useState('');
  const [editRfidUid, setEditRfidUid] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editLeaveQuota, setEditLeaveQuota] = useState('12');
  const [editClassDept, setEditClassDept] = useState('');
  const [editAdvisor, setEditAdvisor] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [resettingDevice, setResettingDevice] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<MemberRow | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const [accountMap, setAccountMap] = useState<Record<number, MemberPortalAccountInfo>>({});
  const [openCardMenuId, setOpenCardMenuId] = useState<number | null>(null);

  useEffect(() => {
    if (openCardMenuId === null) return;
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && !target.closest('[data-member-card-menu]')) {
        setOpenCardMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [openCardMenuId]);

  const viewMode = draftTheme.dataViews.members;
  const contextLabel = PORTAL_PROFILE_LABELS[portalProfileType];

  const loadMembers = useCallback(
    async (targetPage: number, query: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
        });
        if (query.trim()) params.set('search', query.trim());
        const [res, accountsRes] = await Promise.all([
          apiRequest<PaginatedResponse<MemberRow>>(`/members?${params.toString()}`),
          apiRequest<{ accounts: Record<number, MemberPortalAccountInfo> }>('/members/accounts'),
        ]);
        setRows(res.data.items);
        setTotal(res.data.total);
        setPage(res.data.page);
        setAccountMap(accountsRes.data.accounts || {});
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal memuat anggota',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMembers(page, search);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadMembers, page, search]);

  const handleCreateMember = async () => {
    setAddError(null);
    if (newName.trim().length < 2 || !/^\d{4}$/.test(newPin.trim())) {
      setAddError('Nama (min. 2 huruf) dan PIN 4 digit angka wajib diisi.');
      return;
    }

    setAddSubmitting(true);
    try {
      const res = await apiRequest<{ member: MemberRow }>('/members', {
        method: 'POST',
        body: {
          name: newName.trim(),
          pin: newPin.trim(),
          rfidUid: newRfidUid.trim() || undefined,
        },
      });
      const createdCode = res.data.member?.code || '';
      pushToast({
        type: 'success',
        title: 'Anggota ditambahkan',
        message: `${newName.trim()} (ID: ${createdCode}) siap absen menggunakan PIN / RFID.`,
      });
      setAddModalOpen(false);
      setNewName('');
      setNewPin('');
      setNewRfidUid('');
      setPage(1);
      await loadMembers(1, search);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menambah anggota.';
      setAddError(msg);
      pushToast({ type: 'error', title: 'Gagal menyimpan anggota', message: msg });
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleResetPin = async () => {
    if (!pinTarget) return;
    setPinError(null);
    if (!/^\d{4}$/.test(resetPinValue.trim())) {
      setPinError('PIN baru harus 4 digit angka.');
      return;
    }

    setPinSubmitting(true);
    try {
      await apiRequest(`/members/${pinTarget.id}/pin`, {
        method: 'PATCH',
        body: { pin: resetPinValue.trim() },
      });
      pushToast({
        type: 'success',
        title: 'PIN diperbarui',
        message: `PIN baru untuk ${pinTarget.name} sudah aktif.`,
      });
      setPinTarget(null);
      setResetPinValue('');
      await loadMembers(page, search);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengatur ulang PIN.';
      setPinError(msg);
      pushToast({ type: 'error', title: 'Gagal memperbarui PIN', message: msg });
    } finally {
      setPinSubmitting(false);
    }
  };

  const handleToggleStatus = async (member: MemberRow) => {
    try {
      await apiRequest(`/members/${member.id}/status`, {
        method: 'PATCH',
        body: { isActive: !member.isActive },
      });
      pushToast({
        type: 'success',
        title: member.isActive ? `${member.name} dinonaktifkan` : `${member.name} diaktifkan`,
      });
      await loadMembers(page, search);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengubah status',
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const openEditModal = (m: MemberRow) => {
    const existing = accountMap[m.id];
    setEditTarget(m);
    setEditTab('profile');
    setEditName(m.name);
    setEditCode(m.code);
    setEditPin('');
    setEditRfidUid(m.rfidUid || '');
    setEditUsername(existing?.username || m.code.toLowerCase().replace(/[^a-z0-9._-]/g, ''));
    setEditPassword('');
    setEditLeaveQuota(String(existing?.leaveQuota ?? 12));
    setEditClassDept(existing?.classOrDept || '');
    setEditAdvisor(existing?.advisorOrSupervisor || '');
    setEditError(null);
  };

  const handleSaveEditModal = async () => {
    if (!editTarget) return;
    setEditError(null);

    if (editTab === 'profile') {
      if (editName.trim().length < 2 || editCode.trim().length < 1) {
        setEditError('Nama (min. 2 huruf) dan kode/nomor induk wajib diisi.');
        return;
      }
      if (editPin.trim() && !/^\d{4}$/.test(editPin.trim())) {
        setEditError('PIN baru harus 4 digit angka.');
        return;
      }

      setEditSubmitting(true);
      try {
        await apiRequest(`/members/${editTarget.id}`, {
          method: 'PATCH',
          body: {
            name: editName.trim(),
            code: editCode.trim(),
            pin: editPin.trim() || undefined,
            rfidUid: editRfidUid.trim(),
          },
        });
        pushToast({
          type: 'success',
          title: 'Data diri diperbarui',
          message: `${editName.trim()} (${editCode.trim()}) berhasil disimpan.`,
        });
        setEditTarget(null);
        await loadMembers(page, search);
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Gagal memperbarui data diri.';
        setEditError(msg);
        pushToast({ type: 'error', title: 'Gagal menyimpan data', message: msg });
      } finally {
        setEditSubmitting(false);
      }
      return;
    }

    // Tab 2: Data [Karyawan / Siswa / Mahasiswa]
    const hasExistingAccount = Boolean(accountMap[editTarget.id]);
    if (!/^[a-zA-Z0-9._-]{3,48}$/.test(editUsername.trim())) {
      setEditError('Username portal harus 3–48 karakter (huruf, angka, titik, strip).');
      return;
    }
    if (!hasExistingAccount && editPassword.length < 6) {
      setEditError('Password awal minimal 6 karakter wajib diisi untuk akun baru.');
      return;
    }
    if (editPassword && editPassword.length < 6) {
      setEditError('Password baru minimal 6 karakter.');
      return;
    }

    setEditSubmitting(true);
    try {
      await apiRequest(`/members/${editTarget.id}/account`, {
        method: 'PUT',
        body: {
          username: editUsername.trim(),
          password: editPassword || undefined,
          leaveQuota: Number(editLeaveQuota) || 12,
          classOrDept: editClassDept.trim(),
          advisorOrSupervisor: editAdvisor.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: `Data ${contextLabel} disimpan`,
        message: `${editTarget.name} kini terhubung dengan akun "${editUsername.trim()}".`,
      });
      setEditTarget(null);
      await loadMembers(page, search);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : `Gagal menyimpan data ${contextLabel}.`;
      setEditError(msg);
      pushToast({ type: 'error', title: 'Gagal menyimpan data', message: msg });
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleResetDeviceLock = async () => {
    if (!editTarget) return;
    setResettingDevice(true);
    try {
      await apiRequest(`/members/${editTarget.id}/reset-device`, { method: 'POST' });
      pushToast({
        type: 'success',
        title: 'Kunci perangkat direset',
        message: `${editTarget.name} dapat login dari perangkat baru sekarang.`,
      });
      await loadMembers(page, search);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mereset perangkat',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setResettingDevice(false);
    }
  };

  const handleDeleteMember = async () => {
    if (!deleteTarget) return;
    setDeleteSubmitting(true);
    try {
      const res = await apiRequest<{ deleted: boolean; undoToken?: string | null }>(
        `/members/${deleteTarget.id}`,
        { method: 'DELETE' }
      );
      const undoToken = res.data?.undoToken || null;
      const deletedLabel = `${deleteTarget.name} (${deleteTarget.code})`;
      pushToast(
        {
          type: 'success',
          title: 'Anggota dihapus',
          message: `${deletedLabel} telah dihapus.`,
          action: undoToken
            ? {
                label: 'Urungkan',
                onClick: () => {
                  void (async () => {
                    try {
                      await apiRequest(`/undo/${encodeURIComponent(undoToken)}`, { method: 'POST' });
                      pushToast({
                        type: 'success',
                        title: 'Anggota dikembalikan',
                        message: `${deletedLabel} berhasil dipulihkan.`,
                      });
                      await loadMembers(page, search);
                    } catch (undoErr) {
                      pushToast({
                        type: 'error',
                        title: 'Gagal mengurungkan penghapusan',
                        message: undoErr instanceof ApiError ? undoErr.message : undefined,
                      });
                    }
                  })();
                },
              }
            : undefined,
        },
        8000
      );
      setDeleteTarget(null);
      await loadMembers(page, search);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus anggota',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeleteSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Anggota</h1>
        <Button
          size="sm"
          onClick={() => {
            setAddError(null);
            setAddModalOpen(true);
          }}
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          Tambah Anggota
        </Button>
      </div>

      <Card>
        <div className="mb-5 space-y-2 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4 text-left">
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 flex-1 min-w-0">
            <label
              htmlFor="members-search"
              className="text-xs sm:text-sm font-medium text-[var(--color-text-muted)] sm:text-[var(--color-text)] whitespace-nowrap shrink-0"
            >
              Cari Anggota
            </label>
            <div className="flex items-center gap-2 flex-nowrap w-full sm:w-auto">
              <input
                id="members-search"
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Nama atau kode..."
                className="h-9 sm:h-10 flex-1 min-w-0 sm:w-64 px-3 text-xs sm:text-sm bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
              />
              <div className="sm:hidden shrink-0">
                <ViewModeSwitch
                  value={viewMode}
                  onChange={(m) => updateActiveDataView('members', m)}
                />
              </div>
            </div>
          </div>
          <div className="hidden sm:block shrink-0">
            <ViewModeSwitch
              value={viewMode}
              onChange={(m) => updateActiveDataView('members', m)}
            />
          </div>
        </div>

        {viewMode === 'table' && (
          <Table
            rows={rows}
            rowKey={(r) => r.id}
            emptyText={loading ? 'Memuat daftar anggota...' : 'Tidak ada anggota ditemukan.'}
            columns={[
              { key: 'name', header: 'Nama', render: (r) => <span className="font-medium">{r.name}</span> },
              {
                key: 'code',
                header: 'Nomor Induk',
                render: (r) => <span className="font-mono text-xs">{r.code}</span>,
              },
              {
                key: 'method',
                header: 'Kredensial',
                render: (r) => {
                  const acc = accountMap[r.id];
                  return (
                    <div className="text-xs space-y-0.5">
                      <span>
                        {r.hasPin ? 'PIN 4 Digit' : 'Belum diatur'}
                        {r.rfidUid ? ` · RFID ${r.rfidUid}` : ''}
                      </span>
                      {acc && (
                        <span className="block font-mono text-[var(--color-text-subtle)]">
                          Portal: {acc.username}
                          {acc.boundDeviceId ? ' · Terkunci' : ''}
                        </span>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'active',
                header: 'Status',
                render: (r) =>
                  r.isActive ? (
                    <Badge variant="success" label="Aktif" />
                  ) : (
                    <Badge variant="neutral" label="Nonaktif" />
                  ),
              },
              {
                key: 'actions',
                header: 'Aksi',
                align: 'right',
                render: (r) => (
                  <div className="inline-flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openEditModal(r)}>
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setPinTarget(r);
                        setResetPinValue('');
                        setPinError(null);
                      }}
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      PIN
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleToggleStatus(r)}
                    >
                      {r.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus ${r.name}`}
                      onClick={() => setDeleteTarget(r)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}

        {viewMode === 'cards' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-left">
            {rows.map((m) => {
              const menuOpen = openCardMenuId === m.id;
              return (
                <div
                  key={m.id}
                  className="p-4 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{m.name}</p>
                      <p className="text-xs font-mono text-[var(--color-text-subtle)]">{m.code}</p>
                    </div>
                    {m.isActive ? (
                      <Badge variant="success" label="Aktif" />
                    ) : (
                      <Badge variant="neutral" label="Nonaktif" />
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--color-border)] text-xs">
                    <span className="text-[var(--color-text-muted)] truncate">
                      {m.hasPin ? 'PIN' : 'Tanpa PIN'}
                      {m.rfidUid ? ` · ${m.rfidUid}` : ''}
                    </span>
                    <div className="relative shrink-0" data-member-card-menu>
                      <button
                        type="button"
                        onClick={() => setOpenCardMenuId(menuOpen ? null : m.id)}
                        aria-label={`Aksi untuk ${m.name}`}
                        aria-expanded={menuOpen}
                        title="Modifikasi"
                        className={`w-8 h-8 inline-flex items-center justify-center rounded-[var(--radius-sm)] border transition-colors cursor-pointer ${
                          menuOpen
                            ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                            : 'bg-[var(--color-surface)] text-[var(--color-text-muted)] border-[var(--color-border)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)]'
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>

                      {menuOpen && (
                        <div className="absolute right-0 bottom-full mb-1.5 z-30 w-44 p-1 bg-[var(--color-bg)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)] shadow-lg space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              openEditModal(m);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                            <span>Edit Data</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setPinTarget(m);
                              setResetPinValue('');
                              setPinError(null);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                            <span>Ubah PIN</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              void handleToggleStatus(m);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                          >
                            <Power className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                            <span>{m.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                          </button>
                          <div className="my-1 border-t border-[var(--color-border)]" />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setDeleteTarget(m);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] text-left">
            {rows.map((m, idx) => {
              const menuOpen = openCardMenuId === m.id;
              const openDownward = idx < 2;
              return (
                <div
                  key={m.id}
                  className="px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--color-surface)]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--color-text)] truncate">
                      {m.name}
                    </p>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)] truncate">
                      {m.code}
                      {m.rfidUid ? ` · ${m.rfidUid}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {m.isActive ? (
                      <Badge variant="success" label="Aktif" />
                    ) : (
                      <Badge variant="neutral" label="Nonaktif" />
                    )}
                    <div className="relative shrink-0" data-member-card-menu>
                      <button
                        type="button"
                        onClick={() => setOpenCardMenuId(menuOpen ? null : m.id)}
                        aria-label={`Aksi untuk ${m.name}`}
                        aria-expanded={menuOpen}
                        title="Modifikasi"
                        className={`w-8 h-8 inline-flex items-center justify-center rounded-[var(--radius-sm)] border transition-colors cursor-pointer ${
                          menuOpen
                            ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                            : 'bg-[var(--color-surface)] text-[var(--color-text-muted)] border-[var(--color-border)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)]'
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>

                      {menuOpen && (
                        <div
                          className={`absolute right-0 z-30 w-44 p-1 bg-[var(--color-bg)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)] shadow-lg space-y-0.5 ${
                            openDownward ? 'top-full mt-1.5' : 'bottom-full mb-1.5'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              openEditModal(m);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                            <span>Edit Data</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setPinTarget(m);
                              setResetPinValue('');
                              setPinError(null);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                            <span>Ubah PIN</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              void handleToggleStatus(m);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                          >
                            <Power className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                            <span>{m.isActive ? 'Nonaktifkan' : 'Aktifkan'}</span>
                          </button>
                          <div className="my-1 border-t border-[var(--color-border)]" />
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setDeleteTarget(m);
                            }}
                            className="w-full flex items-center gap-2 px-2.5 py-2 text-xs text-left rounded-[var(--radius-sm)] text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Hapus</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
      </Card>

      {/* Add Member Modal */}
      <Modal
        open={addModalOpen}
        mode="drawer"
        variant="info"
        onClose={() => setAddModalOpen(false)}
        title="Tambah Anggota"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setAddModalOpen(false)}>
              Batal
            </Button>
            <Button size="sm" loading={addSubmitting} onClick={() => void handleCreateMember()}>
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Lengkap"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Masukkan nama lengkap"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="PIN Awal (4 Digit)"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="4 digit angka"
              maxLength={4}
            />
            <Input
              label="UID Kartu RFID (Opsional)"
              value={newRfidUid}
              onChange={(e) => setNewRfidUid(e.target.value.toUpperCase())}
              placeholder="Contoh: RFID-001"
              error={addError || undefined}
            />
          </div>
          <p className="text-xs text-[var(--color-text-subtle)]">
            Nomor induk / ID anggota akan dibuat otomatis secara berurutan (1, 2, 3, dst.).
          </p>
        </div>
      </Modal>

      {/* Merged 2-Tab Edit Member Modal */}
      <Modal
        open={editTarget !== null}
        mode="drawer"
        variant="info"
        onClose={() => setEditTarget(null)}
        title={`Edit Anggota · ${editTarget?.name || ''}`}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditTarget(null)}>
              Batal
            </Button>
            <Button size="sm" loading={editSubmitting} onClick={() => void handleSaveEditModal()}>
              {editTab === 'profile' ? 'Simpan Data Diri' : `Simpan Data ${contextLabel}`}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-left">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
            <button
              type="button"
              onClick={() => {
                setEditTab('profile');
                setEditError(null);
              }}
              className={`py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                editTab === 'profile'
                  ? 'bg-[var(--color-bg)] text-[var(--color-text)] font-semibold shadow-sm'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              Data Diri
            </button>
            <button
              type="button"
              onClick={() => {
                setEditTab('context');
                setEditError(null);
              }}
              className={`py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                editTab === 'context'
                  ? 'bg-[var(--color-bg)] text-[var(--color-text)] font-semibold shadow-sm'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              Data {contextLabel}
            </button>
          </div>

          {editTab === 'profile' ? (
            <div className="space-y-3">
              <Input
                label="Nama Lengkap"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
              <Input
                label="Nomor Induk / Kode"
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="PIN Baru (Opsional)"
                  value={editPin}
                  onChange={(e) => setEditPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Kosongkan jika tetap"
                  maxLength={4}
                />
                <Input
                  label="UID Kartu RFID"
                  value={editRfidUid}
                  onChange={(e) => setEditRfidUid(e.target.value.toUpperCase())}
                  placeholder="Contoh: RFID-001"
                  error={editError || undefined}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <Input
                label="Username Portal"
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                placeholder="Contoh: user1 atau emp-001"
              />
              <Input
                label={
                  editTarget && accountMap[editTarget.id]
                    ? 'Password Baru (Opsional, min. 6 karakter)'
                    : 'Password Awal (Min. 6 karakter)'
                }
                type="password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="••••••"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={portalProfileType === 'employee' ? 'Sisa Jatah Cuti (Hari)' : 'Kuota Izin (Hari)'}
                  type="number"
                  min={0}
                  max={60}
                  value={editLeaveQuota}
                  onChange={(e) => setEditLeaveQuota(e.target.value)}
                />
                <Input
                  label={
                    portalProfileType === 'student'
                      ? 'Kelas'
                      : portalProfileType === 'university'
                        ? 'Program Studi'
                        : 'Divisi / Departemen'
                  }
                  value={editClassDept}
                  onChange={(e) => setEditClassDept(e.target.value)}
                  placeholder="Contoh: Operasional / XII IPA 2"
                />
              </div>
              <Input
                label={
                  portalProfileType === 'student'
                    ? 'Wali Kelas'
                    : portalProfileType === 'university'
                      ? 'Dosen Pembimbing Akademik'
                      : 'Atasan Langsung'
                }
                value={editAdvisor}
                onChange={(e) => setEditAdvisor(e.target.value)}
                placeholder="Nama penanggung jawab"
                error={editError || undefined}
              />

              {editTarget && (
                <div className="p-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Smartphone className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-medium text-[var(--color-text)]">
                        {accountMap[editTarget.id]?.boundDeviceId
                          ? `Terkunci: ${accountMap[editTarget.id].boundDeviceLabel || 'Perangkat Terdaftar'}`
                          : 'Belum terkunci di perangkat mana pun'}
                      </p>
                      {accountMap[editTarget.id]?.boundDeviceId && (
                        <p className="font-mono text-[11px] text-[var(--color-text-subtle)]">
                          ID: {accountMap[editTarget.id].boundDeviceId.slice(0, 14)}...
                        </p>
                      )}
                    </div>
                  </div>
                  {accountMap[editTarget.id]?.boundDeviceId && (
                    <Button
                      variant="outline"
                      size="sm"
                      loading={resettingDevice}
                      onClick={() => void handleResetDeviceLock()}
                    >
                      Reset Kunci Perangkat
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Reset PIN Modal */}
      <Modal
        open={pinTarget !== null}
        mode="drawer"
        variant="info"
        onClose={() => setPinTarget(null)}
        title={`Atur PIN · ${pinTarget?.name || ''}`}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setPinTarget(null)}>
              Batal
            </Button>
            <Button size="sm" loading={pinSubmitting} onClick={() => void handleResetPin()}>
              Simpan PIN
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="PIN Baru (4 Digit)"
            value={resetPinValue}
            onChange={(e) => setResetPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Contoh: 5678"
            maxLength={4}
            error={pinError || undefined}
          />
        </div>
      </Modal>

      {/* Delete Member Confirmation Modal */}
      <Modal
        open={deleteTarget !== null}
        variant="warning"
        onClose={() => setDeleteTarget(null)}
        title="Hapus Anggota"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteSubmitting}
              onClick={() => void handleDeleteMember()}
            >
              Ya, Hapus
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Hapus <strong className="text-[var(--color-text)]">{deleteTarget?.name}</strong> (
          <span className="font-mono">{deleteTarget?.code}</span>)? Seluruh riwayat absensi, kartu RFID,
          dan PIN anggota ini juga akan ikut terhapus.
        </p>
      </Modal>
    </div>
  );
}

export function LogsWireframe() {
  const { pushToast } = useToast();
  const { draftTheme, updateActiveDataView } = useTheme();
  const [statusFilter, setStatusFilter] = useState<'all' | 'on_time' | 'late'>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  // Draft filter states inside floating filter container (applied only on clicking "Terapkan Filter")
  const [filterOpen, setFilterOpen] = useState(false);
  const [draftDateFilter, setDraftDateFilter] = useState('');
  const [draftStatusFilter, setDraftStatusFilter] = useState<'all' | 'on_time' | 'late'>('all');
  const [draftMethodFilter, setDraftMethodFilter] = useState<string>('all');
  const filterRef = useRef<HTMLDivElement | null>(null);

  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Row correction modal
  const [editRow, setEditRow] = useState<AttendanceRow | null>(null);
  const [corrCheckIn, setCorrCheckIn] = useState('08:00');
  const [corrCheckOut, setCorrCheckOut] = useState('');
  const [corrStatus, setCorrStatus] = useState<'on_time' | 'late'>('on_time');
  const [corrNote, setCorrNote] = useState('');
  const [corrError, setCorrError] = useState<string | null>(null);
  const [corrSubmitting, setCorrSubmitting] = useState(false);

  // Delete attendance modal
  const [deleteRow, setDeleteRow] = useState<AttendanceRow | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const viewMode = draftTheme.dataViews.logs;

  useEffect(() => {
    if (!filterOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) {
        setFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [filterOpen]);

  const loadLogs = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
          status: statusFilter,
        });
        if (search.trim()) params.set('search', search.trim());
        if (dateFilter) params.set('date', dateFilter);

        const res = await apiRequest<PaginatedResponse<AttendanceRow>>(
          `/attendances?${params.toString()}`
        );
        setRows(res.data.items);
        setTotal(res.data.total);
        setPage(res.data.page);
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal memuat riwayat',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setLoading(false);
      }
    },
    [dateFilter, pushToast, search, statusFilter]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs(page);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadLogs, page]);

  const displayedRows = rows.filter((r) => {
    if (methodFilter === 'all') return true;
    const normalized = (r.source || 'pin').toLowerCase();
    if (methodFilter === 'pin') {
      return normalized === 'pin' || normalized === 'kiosk' || normalized === '';
    }
    return normalized === methodFilter;
  });

  const activeFilterCount =
    (dateFilter ? 1 : 0) +
    (statusFilter !== 'all' ? 1 : 0) +
    (methodFilter !== 'all' ? 1 : 0);

  const openRowCorrection = (row: AttendanceRow) => {
    setEditRow(row);
    setCorrCheckIn(toTimeInputValue(row.checkInTime) || '08:00');
    setCorrCheckOut(toTimeInputValue(row.checkOutTime));
    setCorrStatus(row.status);
    setCorrNote(row.note || '');
    setCorrError(null);
  };

  const handleSaveCorrection = async () => {
    if (!editRow) return;
    setCorrError(null);
    if (!corrCheckIn || corrNote.trim().length < 3) {
      setCorrError('Jam masuk dan alasan koreksi (min. 3 huruf) wajib diisi.');
      return;
    }

    setCorrSubmitting(true);
    try {
      await apiRequest(`/attendances/${editRow.id}`, {
        method: 'PATCH',
        body: {
          checkInTime: corrCheckIn,
          checkOutTime: corrCheckOut || undefined,
          status: corrStatus,
          note: corrNote.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: 'Koreksi absensi disimpan',
        message: `${editRow.memberName} · ${editRow.dayDateLabel}`,
      });
      setEditRow(null);
      await loadLogs(page);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan koreksi.';
      setCorrError(msg);
      pushToast({ type: 'error', title: 'Gagal menyimpan koreksi', message: msg });
    } finally {
      setCorrSubmitting(false);
    }
  };

  const handleDeleteAttendance = async () => {
    if (!deleteRow) return;
    setDeleteSubmitting(true);
    try {
      const res = await apiRequest<{ deleted: boolean; undoToken?: string | null }>(
        `/attendances/${deleteRow.id}`,
        { method: 'DELETE' }
      );
      const undoToken = res.data?.undoToken || null;
      const deletedLabel = `${deleteRow.memberName} · ${deleteRow.dayDateLabel}`;
      pushToast(
        {
          type: 'success',
          title: 'Catatan absensi dihapus',
          message: deletedLabel,
          action: undoToken
            ? {
                label: 'Urungkan',
                onClick: () => {
                  void (async () => {
                    try {
                      await apiRequest(`/undo/${encodeURIComponent(undoToken)}`, { method: 'POST' });
                      pushToast({
                        type: 'success',
                        title: 'Catatan absensi dikembalikan',
                        message: deletedLabel,
                      });
                      await loadLogs(page);
                    } catch (undoErr) {
                      pushToast({
                        type: 'error',
                        title: 'Gagal mengurungkan penghapusan',
                        message: undoErr instanceof ApiError ? undoErr.message : undefined,
                      });
                    }
                  })();
                },
              }
            : undefined,
        },
        8000
      );
      setDeleteRow(null);
      await loadLogs(page);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus catatan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeleteSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Riwayat Absensi</h1>
      </div>

      <Card>
        <div className="mb-5 space-y-2 sm:space-y-0 sm:flex sm:items-center sm:justify-between sm:gap-4 text-left">
          {/* Container 1: Cari Anggota + Input + Filter icon */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2.5 flex-1 min-w-0">
            <label
              htmlFor="logs-search"
              className="text-xs sm:text-sm font-medium text-[var(--color-text-muted)] sm:text-[var(--color-text)] whitespace-nowrap shrink-0"
            >
              Cari Anggota
            </label>
            <div className="flex items-center gap-2 flex-nowrap w-full sm:w-auto">
              <input
                id="logs-search"
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Nama / kode..."
                className="h-9 sm:h-10 flex-1 min-w-0 sm:w-56 px-3 text-xs sm:text-sm bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
              />

              <div className="relative shrink-0" ref={filterRef}>
                <button
                  type="button"
                  onClick={() => {
                    if (!filterOpen) {
                      setDraftDateFilter(dateFilter);
                      setDraftStatusFilter(statusFilter);
                      setDraftMethodFilter(methodFilter);
                    }
                    setFilterOpen((v) => !v);
                  }}
                  aria-label="Filter riwayat absensi"
                  aria-expanded={filterOpen}
                  title="Filter"
                  className={`relative h-9 w-9 sm:h-10 sm:w-10 inline-flex items-center justify-center rounded-[var(--radius-md)] border-[1.5px] transition-colors cursor-pointer ${
                    filterOpen || activeFilterCount > 0
                      ? 'border-[var(--color-accent)] bg-[var(--color-surface-muted)] text-[var(--color-text)]'
                      : 'border-[var(--color-border-strong)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  <Filter className="w-4 h-4" aria-hidden="true" />
                  {activeFilterCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[var(--color-accent)] ring-2 ring-[var(--color-bg)]" />
                  )}
                </button>

                {filterOpen && (
                  <div className="absolute right-0 sm:left-0 sm:right-auto top-full mt-2 z-30 w-64 sm:w-72 p-4 rounded-[var(--radius-lg)] bg-[var(--color-surface)] border-2 border-[var(--color-border-strong)] shadow-xl space-y-3.5 text-left">
                    <div>
                      <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                        Hari & Tanggal
                      </label>
                      <input
                        type="date"
                        value={draftDateFilter}
                        onChange={(e) => setDraftDateFilter(e.target.value)}
                        className="w-full h-9 px-3 text-xs bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                        Status
                      </label>
                      <select
                        value={draftStatusFilter}
                        onChange={(e) =>
                          setDraftStatusFilter(e.target.value as 'all' | 'on_time' | 'late')
                        }
                        className="w-full h-9 px-2.5 text-xs bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)]"
                      >
                        <option value="all">Semua</option>
                        <option value="on_time">Tepat Waktu</option>
                        <option value="late">Terlambat</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                        Metode
                      </label>
                      <select
                        value={draftMethodFilter}
                        onChange={(e) => setDraftMethodFilter(e.target.value)}
                        className="w-full h-9 px-2.5 text-xs bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)]"
                      >
                        <option value="all">Semua Metode</option>
                        <option value="pin">PIN</option>
                        <option value="rfid">RFID</option>
                        <option value="qr">QR Code</option>
                        <option value="fingerprint">Fingerprint</option>
                        <option value="manual">Manual</option>
                      </select>
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--color-border)]">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDraftDateFilter('');
                          setDraftStatusFilter('all');
                          setDraftMethodFilter('all');
                          setDateFilter('');
                          setStatusFilter('all');
                          setMethodFilter('all');
                          setPage(1);
                          setFilterOpen(false);
                        }}
                      >
                        Reset
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          setDateFilter(draftDateFilter);
                          setStatusFilter(draftStatusFilter);
                          setMethodFilter(draftMethodFilter);
                          setPage(1);
                          setFilterOpen(false);
                        }}
                      >
                        Terapkan Filter
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <div className="sm:hidden shrink-0">
                <ViewModeSwitch
                  value={viewMode}
                  onChange={(m) => updateActiveDataView('logs', m)}
                />
              </div>
            </div>
          </div>

          {/* Container 2: Switch View (Desktop) */}
          <div className="hidden sm:block shrink-0">
            <ViewModeSwitch
              value={viewMode}
              onChange={(m) => updateActiveDataView('logs', m)}
            />
          </div>
        </div>

        {viewMode === 'table' && (
          <Table
            rows={displayedRows}
            rowKey={(r) => r.id}
            emptyText={loading ? 'Memuat riwayat absensi...' : 'Belum ada riwayat absensi.'}
            columns={[
              {
                key: 'name',
                header: 'Nama',
                render: (r) => <span className="font-medium">{r.memberName}</span>,
              },
              { key: 'date', header: 'Hari & Tanggal', render: (r) => r.dayDateLabel },
              {
                key: 'method',
                header: 'Metode',
                render: (r) => (
                  <span className="text-xs font-medium text-[var(--color-text-muted)]">
                    {formatAttendanceSource(r.source)}
                  </span>
                ),
              },
              {
                key: 'code',
                header: 'ID',
                render: (r) => (
                  <span className="font-mono text-xs text-[var(--color-text-muted)]">
                    {r.memberCode}
                  </span>
                ),
              },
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
              {
                key: 'location',
                header: 'Lokasi',
                render: (r) => renderAttendanceLocation(r),
              },
              {
                key: 'actions',
                header: 'Aksi',
                align: 'right',
                render: (r) => (
                  <div className="inline-flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openRowCorrection(r)}>
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Koreksi
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus riwayat ${r.memberName}`}
                      onClick={() => setDeleteRow(r)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}

        {viewMode === 'cards' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-left">
            {displayedRows.map((r) => (
              <div
                key={r.id}
                className="p-4 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold truncate">{r.memberName}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--color-surface-muted)] border border-[var(--color-border)] font-mono text-[10px] font-medium text-[var(--color-text)]">
                        {r.memberCode}
                      </span>
                      <AttendanceMethodIcon source={r.source} />
                      <span className="text-[11px] text-[var(--color-text-subtle)]">
                        {r.dayDateLabel}
                      </span>
                    </div>
                  </div>
                  {r.status === 'on_time' ? (
                    <Badge variant="success" label="Tepat waktu" />
                  ) : (
                    <Badge variant="warning" label="Terlambat" />
                  )}
                </div>
                {r.note && (
                  <p className="text-xs text-[var(--color-text-muted)]">Catatan: {r.note}</p>
                )}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--color-border)] text-xs">
                  <div>
                    <span className="text-[var(--color-text-subtle)] block">Masuk</span>
                    <span className="font-mono font-semibold tabular-nums">{r.checkInTime}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-subtle)] block">Pulang</span>
                    <span className="font-mono font-semibold tabular-nums">{r.checkOutTime}</span>
                  </div>
                </div>
                <div className="pt-1.5 border-t border-[var(--color-border)] flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--color-text-subtle)] shrink-0">Lokasi</span>
                  <div className="min-w-0 truncate">{renderAttendanceLocation(r)}</div>
                </div>
                <div className="flex items-center justify-end gap-1 pt-2 border-t border-[var(--color-border)]">
                  <Button variant="ghost" size="sm" onClick={() => openRowCorrection(r)}>
                    <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Koreksi
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Hapus riwayat ${r.memberName}`}
                    onClick={() => setDeleteRow(r)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)]" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] text-left">
            {displayedRows.map((r) => (
              <div
                key={r.id}
                className="px-3.5 sm:px-4 py-3 space-y-1.5 hover:bg-[var(--color-surface)] transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="text-sm font-semibold text-[var(--color-text)] truncate">
                      {r.memberName}
                    </p>
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--color-surface-muted)] border border-[var(--color-border)] font-mono text-[10px] font-medium text-[var(--color-text)] shrink-0">
                      {r.memberCode}
                    </span>
                    <AttendanceMethodIcon source={r.source} />
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {r.status === 'on_time' ? (
                      <Badge variant="success" label="Tepat waktu" />
                    ) : (
                      <Badge variant="warning" label="Terlambat" />
                    )}
                    <button
                      type="button"
                      onClick={() => openRowCorrection(r)}
                      aria-label={`Koreksi ${r.memberName}`}
                      title="Koreksi"
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">Koreksi</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Hapus riwayat ${r.memberName}`}
                      title="Hapus"
                      onClick={() => setDeleteRow(r)}
                      className="inline-flex items-center justify-center p-1.5 rounded-[var(--radius-sm)] text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--color-text-subtle)]">
                  <span>{r.dayDateLabel}</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[var(--color-text-muted)]">
                    <LogIn className="w-3 h-3 text-[var(--color-success)] shrink-0" aria-hidden="true" />
                    {r.checkInTime}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[var(--color-text-muted)]">
                    <LogOut className="w-3 h-3 text-[var(--color-text-subtle)] shrink-0" aria-hidden="true" />
                    {r.checkOutTime}
                  </span>
                  {typeof r.locationLat === 'number' && typeof r.locationLng === 'number' && (
                    <span className="inline-flex items-center">{renderAttendanceLocation(r)}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
      </Card>

      {/* Edit Attendance Correction Modal */}
      <Modal
        open={editRow !== null}
        mode="drawer"
        variant="info"
        onClose={() => setEditRow(null)}
        title={`Koreksi Absensi · ${editRow?.memberName || ''}`}
        subtitleLeft={editRow?.memberCode}
        subtitleRight={editRow?.dayDateLabel}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditRow(null)}>
              Batal
            </Button>
            <Button size="sm" loading={corrSubmitting} onClick={() => void handleSaveCorrection()}>
              Simpan Koreksi
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-left">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Jam Masuk"
              labelClassName="block text-xs font-medium text-[var(--color-text-muted)]"
              type="time"
              value={corrCheckIn}
              onChange={(e) => setCorrCheckIn(e.target.value)}
            />
            <Input
              label="Jam Pulang"
              labelClassName="block text-xs font-medium text-[var(--color-text-muted)]"
              type="time"
              value={corrCheckOut}
              onChange={(e) => setCorrCheckOut(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
              Status Kehadiran
            </label>
            <select
              value={corrStatus}
              onChange={(e) => setCorrStatus(e.target.value as 'on_time' | 'late')}
              className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)]"
            >
              <option value="on_time">Tepat Waktu</option>
              <option value="late">Terlambat</option>
            </select>
          </div>
          <Input
            label="Alasan Koreksi"
            labelClassName="block text-xs font-medium text-[var(--color-text-muted)]"
            value={corrNote}
            onChange={(e) => setCorrNote(e.target.value)}
            placeholder="Masukkan alasan koreksi"
            error={corrError || undefined}
          />
        </div>
      </Modal>

      {/* Delete Attendance Confirmation Modal */}
      <Modal
        open={deleteRow !== null}
        variant="warning"
        onClose={() => setDeleteRow(null)}
        title="Hapus Catatan Absensi"
        subtitleLeft={deleteRow?.memberCode}
        subtitleRight={deleteRow?.dayDateLabel}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteRow(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteSubmitting}
              onClick={() => void handleDeleteAttendance()}
            >
              Ya, Hapus
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Hapus catatan absensi <strong className="text-[var(--color-text)]">{deleteRow?.memberName}</strong> pada{' '}
          {deleteRow?.dayDateLabel}? Tindakan ini dicatat dalam log audit.
        </p>
      </Modal>
    </div>
  );
}

export function ReportsWireframe() {
  const { pushToast } = useToast();
  const { draftTheme, updateActiveDataView } = useTheme();
  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');
  const [dateFilter, setDateFilter] = useState(() => getTodayIsoLocal());
  const [monthFilter, setMonthFilter] = useState(() => getTodayIsoLocal().slice(0, 7));
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  const viewMode = draftTheme.dataViews.reports;

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportMenuOpen]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ period });
      if (period === 'daily') params.set('date', dateFilter);
      else params.set('month', monthFilter);
      const res = await apiRequest<ReportSummary>(`/reports?${params.toString()}`);
      setReport(res.data);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memuat rekap',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [dateFilter, monthFilter, period, pushToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleDownloadExport = async (format: 'csv' | 'xlsx') => {
    setExportMenuOpen(false);
    setExportingFormat(format);
    try {
      const params = new URLSearchParams({ format, period });
      if (period === 'daily') params.set('date', dateFilter);
      else params.set('month', monthFilter);
      const key = period === 'daily' ? dateFilter : monthFilter;
      const filename = await apiDownload(
        `/reports/export?${params.toString()}`,
        `rekap-absensi-${period}-${key}.${format}`,
        'admin'
      );
      pushToast({
        type: 'success',
        title: `Ekspor ${format.toUpperCase()} selesai`,
        message: filename,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: `Gagal mengekspor ${format.toUpperCase()}`,
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handlePrintPdf = () => {
    setExportMenuOpen(false);
    window.print();
  };

  const rows = report?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Rekap & Ekspor</h1>

        <div className="no-print relative" ref={exportMenuRef}>
          <Button
            variant="primary"
            size="sm"
            loading={exportingFormat !== null}
            onClick={() => setExportMenuOpen((v) => !v)}
            aria-expanded={exportMenuOpen}
            aria-haspopup="menu"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Ekspor</span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                exportMenuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </Button>

          {exportMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-2 z-30 w-48 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-bg)] border-[1.5px] border-[var(--color-border-strong)] shadow-xl text-left"
            >
              <button
                type="button"
                role="menuitem"
                onClick={handlePrintPdf}
                className="w-full px-3.5 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                <span>Unduh PDF</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleDownloadExport('xlsx')}
                className="w-full px-3.5 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                <span>Unduh Excel</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleDownloadExport('csv')}
                className="w-full px-3.5 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                <span>Unduh CSV</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {report && (
        <StatsCarousel
          items={[
            {
              label: 'Anggota Aktif',
              value: report.totals.activeMembers,
              names: report.items.filter((m) => m.isActive).map((m) => m.name),
              showUserIcon: true,
            },
            {
              label: 'Total Hadir',
              value: report.totals.totalPresent,
              names: report.items.filter((m) => m.presentDays > 0).map((m) => m.name),
              showUserIcon: true,
            },
            {
              label: 'Terlambat',
              value: report.totals.totalLate,
              names: report.items.filter((m) => m.lateDays > 0).map((m) => m.name),
              showUserIcon: true,
            },
          ]}
        />
      )}

      <Card>
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 mb-5">
          <div className="flex items-center gap-2 flex-nowrap min-w-0 flex-1 sm:flex-none">
            <div className="flex items-center gap-0.5 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)] shrink-0">
              <button
                type="button"
                onClick={() => setPeriod('daily')}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] cursor-pointer whitespace-nowrap ${
                  period === 'daily'
                    ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                Harian
              </button>
              <button
                type="button"
                onClick={() => setPeriod('monthly')}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] cursor-pointer whitespace-nowrap ${
                  period === 'monthly'
                    ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                Bulanan
              </button>
            </div>

            {period === 'daily' ? (
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter tanggal rekap"
                className="h-9 min-w-0 flex-1 sm:flex-none px-2.5 text-xs bg-[var(--color-bg)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)]"
              />
            ) : (
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                aria-label="Filter bulan rekap"
                className="h-9 min-w-0 flex-1 sm:flex-none px-2.5 text-xs bg-[var(--color-bg)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)]"
              />
            )}
          </div>

          <ViewModeSwitch
            value={viewMode}
            onChange={(m) => updateActiveDataView('reports', m)}
          />
        </div>

        {viewMode === 'table' && (
          <Table
            rows={rows}
            rowKey={(r) => r.memberId}
            emptyText={loading ? 'Memuat rekap absensi...' : 'Belum ada data anggota.'}
            columns={[
              {
                key: 'name',
                header: 'Anggota',
                render: (r) => (
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)]">{r.code}</p>
                  </div>
                ),
              },
              ...(period === 'daily'
                ? [
                    {
                      key: 'in',
                      header: 'Masuk',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => r.lastCheckIn,
                    },
                    {
                      key: 'out',
                      header: 'Pulang',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => r.lastCheckOut,
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (r: ReportMemberRow) =>
                        r.lastStatus === 'on_time' ? (
                          <Badge variant="success" label="Tepat waktu" />
                        ) : r.lastStatus === 'late' ? (
                          <Badge variant="warning" label="Terlambat" />
                        ) : (
                          <Badge variant="neutral" label="Belum hadir" />
                        ),
                    },
                  ]
                : [
                    {
                      key: 'hadir',
                      header: 'Hadir (Hari)',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => String(r.presentDays),
                    },
                    {
                      key: 'on_time',
                      header: 'Tepat Waktu',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => String(r.onTimeDays),
                    },
                    {
                      key: 'telat',
                      header: 'Terlambat',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => String(r.lateDays),
                    },
                  ]),
              {
                key: 'duration',
                header: 'Durasi Kerja',
                align: 'right',
                render: (r) => formatWorkDuration(r.workMinutes),
              },
            ]}
          />
        )}

        {viewMode === 'cards' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-left">
            {rows.map((r) => (
              <div
                key={r.memberId}
                className="p-4 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{r.name}</p>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)]">{r.code}</p>
                  </div>
                  {period === 'daily' && (
                    <Badge
                      variant={
                        r.lastStatus === 'on_time'
                          ? 'success'
                          : r.lastStatus === 'late'
                            ? 'warning'
                            : 'neutral'
                      }
                      label={
                        r.lastStatus === 'on_time'
                          ? 'Tepat waktu'
                          : r.lastStatus === 'late'
                            ? 'Terlambat'
                            : 'Belum hadir'
                      }
                    />
                  )}
                </div>
                <p className="text-xs text-[var(--color-text-muted)] font-mono tabular-nums">
                  {period === 'daily'
                    ? `Masuk ${r.lastCheckIn} · Pulang ${r.lastCheckOut}`
                    : `Hadir ${r.presentDays} · Telat ${r.lateDays} · ${formatWorkDuration(r.workMinutes)}`}
                </p>
              </div>
            ))}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] text-left">
            {rows.map((r) => (
              <div key={r.memberId} className="px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="text-sm font-medium">{r.name}</span>
                  <span className="ml-2 text-xs font-mono text-[var(--color-text-subtle)]">
                    {r.code}
                  </span>
                </div>
                <span className="text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                  {period === 'daily'
                    ? `Masuk ${r.lastCheckIn} · Pulang ${r.lastCheckOut} · ${formatWorkDuration(r.workMinutes)}`
                    : `Hadir ${r.presentDays} · Tepat ${r.onTimeDays} · Telat ${r.lateDays} · ${formatWorkDuration(r.workMinutes)}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function resizeLogoImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Berkas bukan gambar yang valid.'));
      img.onload = () => {
        const maxSide = 256;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function SettingsWireframe() {
  const { pushToast } = useToast();
  const { setOrgBranding } = useTheme();
  const [activeTab, setActiveTab] = useState<'general' | 'audit'>('general');

  const [orgName, setOrgName] = useState('Open Attendance');
  const [orgLogo, setOrgLogo] = useState('');
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(true);

  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const loadSettingsAndAudit = useCallback(async () => {
    setLoadingSettings(true);
    setLoadingAudit(true);
    try {
      const [settingsRes, auditRes] = await Promise.all([
        apiRequest<{ settings: OperationalSettings }>('/settings'),
        apiRequest<{ logs: AuditLogRow[] }>('/system/audit-logs'),
      ]);
      const s = settingsRes.data.settings;
      setOrgName(s.organizationName);
      setOrgLogo(s.organizationLogo || '');
      setAuditLogs(auditRes.data.logs);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memuat pengaturan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoadingSettings(false);
      setLoadingAudit(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSettingsAndAudit();
  }, [loadSettingsAndAudit]);

  const handleLogoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(file.type)) {
      pushToast({
        type: 'warning',
        title: 'Format gambar tidak didukung',
        message: 'Pilih berkas PNG, JPG, WebP, atau GIF.',
      });
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      pushToast({
        type: 'warning',
        title: 'Ukuran gambar terlalu besar',
        message: 'Maksimal ukuran berkas 5 MB.',
      });
      return;
    }

    try {
      const dataUrl = await resizeLogoImageToDataUrl(file);
      setOrgLogo(dataUrl);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memproses gambar',
        message: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleSaveSettings = async () => {
    if (orgName.trim().length < 2) {
      pushToast({
        type: 'warning',
        title: 'Nama organisasi minimal 2 karakter',
      });
      return;
    }

    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: OperationalSettings }>('/settings', {
        method: 'PUT',
        body: {
          organizationName: orgName.trim(),
          organizationLogo: orgLogo,
        },
      });
      const updated = res.data.settings;
      setOrgBranding(updated.organizationName, updated.organizationLogo || '');
      pushToast({
        type: 'success',
        title: 'Pengaturan disimpan',
        message: 'Nama dan icon organisasi berhasil diperbarui.',
      });
      const auditRes = await apiRequest<{ logs: AuditLogRow[] }>('/system/audit-logs');
      setAuditLogs(auditRes.data.logs);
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

  return (
    <div className="space-y-6">
      {/* Header: Title Left, Tab Switch Right */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Pengaturan</h1>

        <div
          role="tablist"
          aria-label="Tab Pengaturan"
          className="inline-flex items-center gap-1 p-1 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
        >
          {(
            [
              ['general', 'Umum'],
              ['audit', 'Log Aktivitas Admin'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === id
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Single Card Container */}
      <Card>
        {activeTab === 'general' ? (
          <div className="space-y-6 text-left">
            <div className="space-y-5 max-w-xl">
              <Input
                label="Nama Organisasi"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Nama organisasi atau instansi"
                disabled={loadingSettings}
              />

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--color-text-muted)]">
                  Icon / Logo Organisasi
                </label>
                <div className="flex flex-wrap items-center gap-4">
                  <div className="w-16 h-16 overflow-hidden flex items-center justify-center rounded-[var(--radius-lg)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] font-mono text-lg font-bold text-[var(--color-text)] shrink-0">
                    {orgLogo ? (
                      <img
                        src={orgLogo}
                        alt="Pratinjau icon organisasi"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      'OA'
                    )}
                  </div>

                  <div className="space-y-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => void handleLogoFileChange(e)}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={loadingSettings}
                        onClick={() => logoInputRef.current?.click()}
                      >
                        <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Pilih Gambar
                      </Button>
                      {orgLogo && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={loadingSettings}
                          onClick={() => setOrgLogo('')}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
                          Reset
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      Format PNG, JPG, WebP, atau GIF. Icon ditampilkan pada splash screen dan identitas aplikasi.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-5 border-t border-[var(--color-border)]">
              <Button
                size="sm"
                loading={savingSettings}
                disabled={loadingSettings}
                onClick={() => void handleSaveSettings()}
              >
                <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                Simpan Pengaturan
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-left">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-[var(--color-text)]">
                Riwayat Perubahan Admin
              </h2>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadSettingsAndAudit()}
                aria-label="Segarkan log aktivitas"
                title="Segarkan"
              >
                <RefreshCw
                  className={`w-4 h-4 shrink-0 ${loadingAudit ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Segarkan</span>
              </Button>
            </div>

            <Table
              rows={auditLogs}
              rowKey={(r) => r.id}
              emptyText={loadingAudit ? 'Memuat log aktivitas...' : 'Belum ada catatan aktivitas.'}
              columns={[
                {
                  key: 'action',
                  header: 'Aktivitas',
                  render: (r) => <span className="font-mono text-xs font-semibold">{r.action}</span>,
                },
                {
                  key: 'target',
                  header: 'Detail',
                  render: (r) => <span className="text-xs text-[var(--color-text-muted)]">{r.target}</span>,
                },
                {
                  key: 'time',
                  header: 'Waktu',
                  align: 'right',
                  render: (r) => (
                    <span className="font-mono text-xs tabular-nums">
                      {new Date(r.created_at).toLocaleString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        )}
      </Card>
    </div>
  );
}

interface KioskAttendResponse {
  action: 'check_in' | 'check_out';
  attendanceId: number;
  member: { id: number; name: string; code: string };
  timeLabel: string;
  dateLabel: string;
  status: 'on_time' | 'late';
  source?: 'kiosk' | 'rfid' | 'qr';
}

export function KioskWireframe({
  scheduleConfig,
  initialSimulateClosed = false,
  aslabMode = false,
  isSplitPane = false,
  onEnterSplit,
  onExitSplit,
}: {
  scheduleConfig?: ScheduleSopConfig;
  initialSimulateClosed?: boolean;
  aslabMode?: boolean;
  isSplitPane?: boolean;
  onEnterSplit?: () => void;
  onExitSplit?: () => void;
}) {
  const { pushToast } = useToast();
  const [kioskMode, setKioskMode] = useState<'pin' | 'rfid' | 'qr'>(() =>
    aslabMode ? 'qr' : 'rfid'
  );
  const effectiveKioskMode: 'pin' | 'rfid' | 'qr' = aslabMode ? 'qr' : kioskMode;
  const [pin, setPin] = useState('');
  const [rfidUid, setRfidUid] = useState('');
  const [rfidFailCount, setRfidFailCount] = useState(0);
  const [lastFailedUid, setLastFailedUid] = useState('');
  const [showRfidReport, setShowRfidReport] = useState(false);
  const [reportMemberCode, setReportMemberCode] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const [qrToken, setQrToken] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(20);
  const [qrLoading, setQrLoading] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<KioskAttendResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [simulateClosed, setSimulateClosed] = useState(initialSimulateClosed);

  const rfidInputRef = useRef<HTMLInputElement | null>(null);
  const kioskFullscreenRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleForceQr = () => setKioskMode('qr');
    window.addEventListener('oa:tour-force-qr', handleForceQr);
    return () => window.removeEventListener('oa:tour-force-qr', handleForceQr);
  }, []);

  useEffect(() => {
    if (!displayMenuOpen) return;
    const handleClick = () => setDisplayMenuOpen(false);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDisplayMenuOpen(false);
    };
    window.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [displayMenuOpen]);

  const todayKey = getCurrentWeekdayKey();
  const schedule = scheduleConfig?.schedule;
  const isSunday = todayKey === 'sun';
  const isHolidayOverride = Boolean(schedule?.isHolidayOverride);
  const isScheduleLocked = Boolean(
    !aslabMode &&
      schedule?.enforceClosedState &&
      (schedule.isHolidayOverride || !schedule.activeDays[todayKey])
  );
  const isClosed = isSunday || isHolidayOverride || isScheduleLocked || simulateClosed;
  const holidayMessage =
    isSunday || (simulateClosed && !isHolidayOverride)
      ? 'Ups, sepertinya kamu terlalu rajin sampai harus membuka absen di hari Minggu.'
      : 'Ups, sepertinya kamu terlalu rajin sampai harus membuka absen di hari libur.';

  useEffect(() => {
    if (!feedback && !errorMessage) return;
    const timer = window.setTimeout(() => {
      setFeedback(null);
      setErrorMessage(null);
      setPin('');
      if (kioskMode === 'rfid') {
        rfidInputRef.current?.focus();
      }
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [errorMessage, feedback, kioskMode]);

  useEffect(() => {
    if (kioskMode === 'rfid' && !isClosed && !feedback && !showRfidReport) {
      const t = window.setTimeout(() => rfidInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [feedback, isClosed, kioskMode, showRfidReport]);

  const enterFullscreenQr = useCallback(async () => {
    setKioskMode('qr');
    setErrorMessage(null);
    setFeedback(null);
    setIsFullscreen(true);
    try {
      const target = kioskFullscreenRef.current;
      if (target && target.requestFullscreen && !document.fullscreenElement) {
        await target.requestFullscreen();
      }
    } catch {
      // Fallback to full-viewport fixed overlay when native Fullscreen API is blocked (e.g. iframe)
    }
  }, []);

  const exitFullscreenQr = useCallback(async () => {
    setIsFullscreen(false);
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore exit error
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        void exitFullscreenQr();
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exitFullscreenQr, isFullscreen]);

  const fetchQrToken = useCallback(async () => {
    setQrLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        secondsRemaining: number;
      }>('/kiosk/qr-token', { authScope: 'none' });
      setQrToken(res.data.token);
      setQrSecondsLeft(res.data.secondsRemaining);
      const url = await QRCode.toDataURL(res.data.token, {
        width: 300,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrDataUrl(url);
    } catch {
      // keep previous QR if transient failure
    } finally {
      setQrLoading(false);
    }
  }, []);

  useEffect(() => {
    if ((effectiveKioskMode !== 'qr' && !isFullscreen) || isClosed) return undefined;
    void fetchQrToken();
    const tick = window.setInterval(() => {
      setQrSecondsLeft((prev) => {
        if (prev <= 1) {
          void fetchQrToken();
          return 20;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tick);
  }, [effectiveKioskMode, fetchQrToken, isClosed, isFullscreen]);

  const handlePinSubmit = async (submittedPin: string) => {
    if (submitting || isClosed) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await apiRequest<KioskAttendResponse>('/kiosk/attend', {
        method: 'POST',
        body: { pin: submittedPin },
      });
      setFeedback(res.data);
      setPin('');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Gagal mencatat absensi. Silakan coba lagi.';
      setPin('');
      setErrorMessage(msg);
      pushToast({
        type: err instanceof ApiError && err.status === 429 ? 'warning' : 'error',
        title: 'Absensi gagal',
        message: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRfidSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const cleanUid = rfidUid.trim().toUpperCase();
    if (!cleanUid || submitting || isClosed) return;

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiRequest<KioskAttendResponse>('/kiosk/rfid', {
        method: 'POST',
        body: { uid: cleanUid },
      });
      setFeedback(res.data);
      setRfidUid('');
      setRfidFailCount(0);
      setLastFailedUid('');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Kartu RFID tidak dikenali. Silakan coba lagi.';
      const nextFails = rfidFailCount + 1;
      setRfidFailCount(nextFails);
      setLastFailedUid(cleanUid);
      setRfidUid('');
      setErrorMessage(msg);
      pushToast({
        type: nextFails > 3 ? 'warning' : 'error',
        title: nextFails > 3 ? 'Kartu gagal > 3 kali' : 'Tap RFID gagal',
        message:
          nextFails > 3
            ? 'Gunakan PIN 4 digit untuk absen dan segera laporkan kartu bermasalah.'
            : msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReportRfidIssue = async (e: FormEvent) => {
    e.preventDefault();
    if (reportMemberCode.trim().length < 1) {
      pushToast({
        type: 'warning',
        title: 'Nomor Induk wajib diisi',
        message: 'Masukkan ID / Nomor Induk anggota (contoh: 1) agar admin tahu kartu siapa yang bermasalah.',
      });
      return;
    }
    setReportSubmitting(true);
    try {
      await apiRequest('/kiosk/rfid-report', {
        method: 'POST',
        authScope: 'none',
        body: {
          memberCode: reportMemberCode.trim(),
          lastUid: lastFailedUid,
          note: reportNote.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: 'Laporan kartu terkirim',
        message: 'Admin telah menerima laporan kartu RFID Anda. Gunakan PIN untuk absen sekarang.',
      });
      setShowRfidReport(false);
      setReportMemberCode('');
      setReportNote('');
      setKioskMode('pin');
      setRfidFailCount(0);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengirim laporan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setReportSubmitting(false);
    }
  };

  return (
    <div
      className={
        isSplitPane
          ? 'relative flex flex-col flex-1 min-h-0 h-full overflow-hidden'
          : 'relative min-h-[calc(100vh-8rem)] flex flex-col justify-center'
      }
    >
      {/* Mobile Disabled Notice (hidden when rendered as desktop split pane) */}
      {!isSplitPane && (
        <div className="md:hidden my-auto py-8 flex items-center justify-center">
          <Card className="w-full max-w-sm text-center" layoutPreset="centered">
            <div className="flex flex-col items-center gap-3 py-4">
              <div className="w-12 h-12 rounded-[var(--radius-lg)] bg-[var(--color-surface-muted)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-text-muted)]">
                <Monitor className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-[var(--color-text)]">
                  Layar QR Nonaktif di Mobile
                </h2>
                <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                  Layar QR hanya tersedia pada perangkat tablet atau desktop agar tampilan RFID, PIN, dan QR dapat digunakan secara optimal.
                </p>
              </div>
              <Badge variant="neutral" label="Khusus Desktop / Tablet" />
            </div>
          </Card>
        </div>
      )}

      {/* Desktop / Tablet Kiosk View */}
      <div
        ref={kioskFullscreenRef}
        className={
          isFullscreen
            ? 'fixed inset-0 z-50 flex flex-col justify-center bg-[var(--color-surface)] p-6'
            : isSplitPane
              ? 'flex flex-col flex-1 min-h-0 h-full relative overflow-hidden'
              : 'hidden md:flex flex-col justify-center flex-1 relative pb-14'
        }
      >
        {/* Top bar controls: Fullscreen / Split Dropdown (or Exit Fullscreen / Split pane header) */}
        {isFullscreen ? (
          <div className="absolute top-5 right-5 z-20">
            <button
              type="button"
              onClick={() => void exitFullscreenQr()}
              title="Keluar Layar Penuh (Esc)"
              aria-label="Keluar Layar Penuh"
              className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)] transition-colors cursor-pointer"
            >
              <Minimize2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        ) : isSplitPane ? (
          <div className="shrink-0 h-14 px-5 flex items-center justify-between gap-2 border-b border-[var(--color-border)]/80 bg-[var(--color-bg)] rounded-t-[28px]">
            <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-2">
              <Monitor className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
              Layar QR
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void enterFullscreenQr()}
                title="Perbesar ke Layar Penuh"
                aria-label="Perbesar ke Layar Penuh"
                className="oa-press inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)]/70 text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onExitSplit?.()}
                title="Tutup Layar Terbagi"
                aria-label="Tutup Layar Terbagi"
                className="oa-press inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)]/70 text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div
            className="absolute top-0 right-0 z-20"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setDisplayMenuOpen((o) => !o)}
              aria-expanded={displayMenuOpen}
              aria-label="Pilih mode tampilan Kios"
              title="Mode Tampilan (Layar Penuh / Layar Terbagi)"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                  displayMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {displayMenuOpen && (
              <div className="absolute right-0 top-10 z-30 w-48 rounded-[var(--radius-md)] border border-[var(--color-border-strong)]/40 bg-[var(--color-surface)] shadow-lg py-1 text-left">
                <button
                  type="button"
                  onClick={() => {
                    setDisplayMenuOpen(false);
                    void enterFullscreenQr();
                  }}
                  className="w-full px-3 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                  <span>Layar Penuh</span>
                </button>
                {onEnterSplit && (
                  <button
                    type="button"
                    onClick={() => {
                      setDisplayMenuOpen(false);
                      onEnterSplit();
                    }}
                    className="w-full px-3 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2 cursor-pointer"
                  >
                    <Columns2 className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                    <span>Split Layar (70 / 30)</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div
          className={`flex flex-col items-center justify-center ${
            isSplitPane
              ? 'flex-1 min-h-0 w-full overflow-y-auto px-4 py-5 gap-4'
              : 'my-auto py-6 gap-6'
          }`}
        >
          <LiveClock compact={isSplitPane} />

        {!isClosed && !isFullscreen && !aslabMode && (
          <div
            role="tablist"
            aria-label="Metode Absensi Kiosk"
            className="inline-flex items-center gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--color-bg)] border border-[var(--color-border)]"
          >
            {(
              [
                ['rfid', 'Tap RFID', CreditCard],
                ['pin', 'PIN 4 Digit', KeyRound],
                ['qr', 'QR Dinamis 20s', QrCode],
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={kioskMode === mode}
                onClick={() => {
                  setKioskMode(mode);
                  setErrorMessage(null);
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                  kioskMode === mode
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {isClosed ? (
          <Card className="w-full max-w-md text-center" layoutPreset="centered">
            <div className="flex flex-col items-center gap-3.5 py-4">
              <StoryIllustration variant="holiday" className="w-48" />
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-[var(--color-text)]">
                  {isSunday || (simulateClosed && !isHolidayOverride)
                    ? 'Hari Minggu · Libur'
                    : 'Hari Libur'}
                </h2>
                <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
                  {holidayMessage}
                </p>
                {isHolidayOverride && schedule?.holidayNote && (
                  <p className="text-xs text-[var(--color-text-subtle)] pt-0.5">
                    {schedule.holidayNote}
                  </p>
                )}
              </div>
            </div>
          </Card>
        ) : feedback ? (
          <Card className="w-full max-w-sm text-center" layoutPreset="centered">
            <div className="flex flex-col items-center gap-3 py-4">
              <CheckCircle2 className="w-10 h-10 text-[var(--color-success)]" aria-hidden="true" />
              <div>
                <h2 className="text-xl font-bold">{feedback.member.name}</h2>
                <p className="text-xs font-mono text-[var(--color-text-subtle)]">
                  {feedback.member.code} · {formatAttendanceSource(feedback.source)}
                </p>
                <p className="mt-1 text-sm font-mono tabular-nums text-[var(--color-text-muted)]">
                  {feedback.action === 'check_in' ? 'ABSEN MASUK' : 'ABSEN PULANG'} ·{' '}
                  {feedback.timeLabel}
                </p>
                <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
                  {feedback.dateLabel}
                </p>
              </div>
              <Badge
                variant={feedback.status === 'on_time' ? 'success' : 'warning'}
                label={feedback.status === 'on_time' ? 'Tepat waktu' : 'Terlambat'}
              />
            </div>
          </Card>
        ) : effectiveKioskMode === 'rfid' ? (
          <div className="w-full max-w-md space-y-4">
            <Card className="w-full text-center" layoutPreset="centered">
              <form onSubmit={(e) => void handleRfidSubmit(e)} className="space-y-4">
                <div className="flex flex-col items-center gap-2">
                  <CreditCard className="w-8 h-8 text-[var(--color-accent)]" aria-hidden="true" />
                  <h2 className="text-base font-bold">Silahkan Tempel Kartu pada Card Reader</h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Reader otomatis membaca UID kartu dan langsung mengirim absensi.
                  </p>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="px-4 py-3 rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-bg)] text-xs text-[var(--color-danger)] flex flex-col items-center justify-center gap-2 text-center"
                  >
                    <StoryIllustration variant="error" className="w-24" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <input
                  ref={rfidInputRef}
                  type="text"
                  value={rfidUid}
                  disabled={submitting}
                  onChange={(e) => setRfidUid(e.target.value)}
                  placeholder="Tap kartu RFID atau ketik UID (misal: RFID-001) + Enter"
                  aria-label="UID Kartu RFID"
                  autoFocus
                  className="w-full h-11 px-4 text-center font-mono text-sm tracking-wider bg-[var(--color-surface)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)] focus:outline-none focus:border-[var(--color-accent)]"
                />

                <div className="flex items-center justify-center gap-2">
                  <Button type="submit" loading={submitting} className="w-full">
                    <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Deteksi & Kirim Absensi
                  </Button>
                </div>
              </form>
            </Card>

            {rfidFailCount > 3 && (
              <div className="p-4 rounded-[var(--radius-md)] border border-[var(--color-warning)] bg-[var(--color-warning-bg)] space-y-3 text-left">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-[var(--color-warning)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-[var(--color-text)]">
                      Tap RFID gagal {rfidFailCount}x berturut-turut
                    </p>
                    <p className="text-[var(--color-text-muted)]">
                      Segera absen menggunakan <strong>PIN 4 digit</strong> dan laporkan kartu
                      bermasalah ke Admin agar dapat dicek.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => setKioskMode('pin')}>
                    <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Gunakan PIN 4 Digit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowRfidReport(true)}
                  >
                    <Flag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Laporkan Kartu Bermasalah
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : effectiveKioskMode === 'qr' || isFullscreen ? (
          <div
            data-tour="kiosk-qr"
            className={`w-full flex justify-center ${
              isFullscreen ? 'max-w-md' : isSplitPane ? 'max-w-full' : 'max-w-sm'
            }`}
          >
          <Card
            className="w-full text-center"
            layoutPreset="centered"
          >
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="flex items-center justify-between w-full text-xs text-[var(--color-text-muted)]">
                <span className="font-semibold">QR Absensi Dinamis</span>
                <Badge
                  variant={qrSecondsLeft <= 5 ? 'warning' : 'neutral'}
                  label={`Perbarui ${qrSecondsLeft}d`}
                />
              </div>

              {qrDataUrl ? (
                <div className="p-2.5 bg-white border border-[var(--color-border)] rounded-[var(--radius-md)]">
                  <img
                    src={qrDataUrl}
                    alt="QR Code Absensi Dinamis 20 Detik"
                    className={
                      isFullscreen
                        ? 'w-64 h-64 block'
                        : isSplitPane
                          ? 'w-44 h-44 xl:w-52 xl:h-52 block'
                          : 'w-52 h-52 block'
                    }
                  />
                </div>
              ) : (
                <div
                  className={`${
                    isFullscreen
                      ? 'w-68 h-68'
                      : isSplitPane
                        ? 'w-48 h-48'
                        : 'w-56 h-56'
                  } flex items-center justify-center border border-[var(--color-border)] rounded-[var(--radius-md)] text-xs text-[var(--color-text-muted)]`}
                >
                  Membuat QR...
                </div>
              )}

              <p className="text-xs text-[var(--color-text-muted)]">
                Pindai menggunakan menu <strong>Pindai QR Absensi</strong> di Portal Pengguna dari perangkat
                yang terdaftar.
              </p>

              <div className="w-full pt-2 border-t border-[var(--color-border)] flex items-center justify-between gap-2">
                <code className="text-[10px] font-mono text-[var(--color-text-subtle)] truncate max-w-[190px]">
                  {qrToken || '—'}
                </code>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={qrLoading}
                  loadingLabel="Memuat..."
                  onClick={() => void fetchQrToken()}
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </Card>
          </div>
        ) : (
          <div className="w-full flex flex-col items-center gap-4">
            <p className="text-sm text-[var(--color-text-muted)] flex items-center gap-2">
              <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              {submitting ? 'Memverifikasi PIN...' : 'Masukkan 4 digit PIN'}
            </p>
            {errorMessage && (
              <div
                role="alert"
                className="w-full max-w-xs px-4 py-3 rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-bg)] text-xs text-[var(--color-danger)] flex flex-col items-center gap-2 text-center"
              >
                <StoryIllustration variant="error" className="w-24" />
                <span>{errorMessage}</span>
              </div>
            )}
            <PinPad
              value={pin}
              disabled={submitting}
              onChange={setPin}
              onSubmit={(val) => void handlePinSubmit(val)}
            />
          </div>
        )}
      </div>

        {!isFullscreen && !isSplitPane && (
          <div className="absolute bottom-0 right-0 z-20">
            <Button
              variant={simulateClosed ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setSimulateClosed((prev) => !prev)}
            >
              <CalendarOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {simulateClosed ? 'Mode Normal' : 'Uji Mode Libur'}
            </Button>
          </div>
        )}
      </div>

      {/* Report Broken RFID Card Modal */}
      <Modal
        open={showRfidReport}
        mode="drawer"
        variant="warning"
        onClose={() => setShowRfidReport(false)}
        title="Laporkan Kartu RFID Bermasalah"
        description="Laporan akan masuk ke kotak pengajuan Admin agar kartu dapat diperiksa atau diganti."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setShowRfidReport(false)}>
              Batal
            </Button>
            <Button
              size="sm"
              loading={reportSubmitting}
              onClick={(e) => void handleReportRfidIssue(e)}
            >
              Kirim Laporan
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleReportRfidIssue(e)} className="space-y-3 text-left">
          <Input
            label="Nomor Induk / Kode Anggota"
            value={reportMemberCode}
            onChange={(e) => setReportMemberCode(e.target.value)}
            placeholder="Contoh: 1"
            required
          />
          <Input
            label="Catatan Kerusakan (Opsional)"
            value={reportNote}
            onChange={(e) => setReportNote(e.target.value)}
            placeholder="Contoh: Kartu tidak terbaca di mesin tap"
          />
          {lastFailedUid && (
            <p className="text-xs font-mono text-[var(--color-text-subtle)]">
              UID terbaca terakhir: {lastFailedUid}
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
}
