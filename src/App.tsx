import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileBarChart2,
  FileCheck2,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Monitor,
  Moon,
  Palette,
  Save,
  Search,
  Settings,
  Sun,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  ADMIN_TOUR_STORAGE_KEY,
  AdminTourOverlay,
  type AdminTourPage,
  type DocSectionId,
} from './components/AdminTourOverlay';
import { AtLateOverviewPanel } from './components/AtLateOverviewPanel';
import {
  ModeOnboardingOverlay,
  type AppUsageMode,
} from './components/ModeOnboardingOverlay';
import { SplashScreen } from './components/SplashScreen';
import { Button } from './components/ui/Button';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Input } from './components/ui/Input';
import { LiveClock } from './components/ui/LiveClock';
import { Modal } from './components/ui/Modal';
import { OfflineChoiceOverlay, OfflineModeBanner } from './components/ui/OfflineModeShell';
import { ToastProvider, useToast } from './components/ui/Toast';
import { useColorMode } from './hooks/useColorMode';
import { checkConnectivityNow, useOnlineStatus } from './hooks/usePWAInstall';
import { readLocalAslabMode, writeLocalAslabMode } from './config/aslabConfig';
import {
  DEFAULT_SCHEDULE_SOP_CONFIG,
  getCurrentWeekdayKey,
  mergeScheduleSopConfig,
  type ScheduleSopConfig,
} from './config/scheduleSopConfig';
import {
  DEFAULT_USER_PORTAL_CONFIG,
  mergeUserPortalConfig,
  type UserPortalConfig,
} from './config/userPortalConfig';
import {
  DashboardWireframe,
  KioskWireframe,
  LogsWireframe,
  MembersWireframe,
  ReportsWireframe,
  SettingsWireframe,
} from './pages/AdminWireframes';
import { AslabAssignPage } from './pages/AslabAssignPage';
import { AslabSettingsPage } from './pages/AslabSettingsPage';
import { ErrorPage } from './pages/ErrorPages';
import { FullScreenThemeEditor } from './pages/FullScreenThemeEditor';
import { LoginPage, type AdminUser } from './pages/LoginPage';
import { AdminRequestsPage } from './pages/AdminRequestsPage';
import { ScheduleSopPage } from './pages/ScheduleSopPage';
import { ThemeEditorPage } from './pages/ThemeEditorPage';
import { UserPortalConfigPage } from './pages/UserPortalConfigPage';
import { UserPortalWireframe } from './pages/UserPortalWireframe';
import { apiRequest, ApiError, setSessionToken, setUserSessionToken } from './services/api';
import {
  clearAllClientCache,
  fetchAndCache,
  getCachedData,
  invalidateCache,
  invalidateCachePrefix,
  setCachedData,
} from './services/clientCache';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import {
  applyAslabThemeFlag,
  type AdminPageId,
  type SidebarItemConfig,
  type ThemeBundle,
  type ThemeConfig,
} from './theme/themeConfig';
import { getOrCreateDeviceId } from './utils/deviceId';
import {
  showLocalDesktopNotification,
  syncAdminWebPushSubscription,
} from './utils/webPush';

interface AtCandidate {
  memberId: number;
  name: string;
  code: string;
  isScheduledToday: boolean;
  shiftNumbersToday: number[];
  isActive: boolean;
}

interface AdminSelfAttendanceStatus {
  adminUsername: string;
  activeHolderName: string | null;
  memberId: number | null;
  memberName: string;
  memberCode: string;
  todayDate: string;
  todayLabel: string;
  checkedIn: boolean;
  checkInTime: string | null;
  status: 'on_time' | 'late' | null;
  shift5EndTime?: string;
  isShift5Ended?: boolean;
  attendanceRecorded?: boolean;
  isPastLateThreshold?: boolean;
  atLateDeadlineLabel?: string;
  isCompensationMode?: boolean;
  atSelfScannedToday?: boolean;
  compensationActivated?: boolean;
  atCandidates?: AtCandidate[];
}

interface BootstrapResponse {
  auth: {
    needsSetup: boolean;
    showDefaultAdminHint: boolean;
    authenticated: boolean;
    token: string | null;
    admin: AdminUser | null;
  };
  userSession: {
    authenticated: boolean;
    token: string | null;
  };
  aslabMode: boolean;
  userPortalConfig: Partial<UserPortalConfig> | null;
  scheduleSopConfig: Partial<ScheduleSopConfig> | null;
  theme: {
    bundle: ThemeBundle | null;
    legacyTheme: Partial<ThemeConfig> | null;
    organizationName: string;
    organizationLogo?: string;
  };
}

const NAV_ICONS: Record<AdminPageId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  assign: ClipboardCheck,
  members: Users,
  logs: CalendarClock,
  reports: FileBarChart2,
  requests: FileCheck2,
  theme: Palette,
  user_portal: UserCheck,
  kiosk: Monitor,
  schedule_sop: CalendarRange,
  settings: Settings,
};

const STANDARD_MENU_GROUPS: Array<{ title: string; ids: AdminPageId[] }> = [
  { title: 'Absensi Utama', ids: ['dashboard', 'members', 'logs', 'reports', 'requests'] },
  { title: 'Tampilan & Kiosk', ids: ['theme', 'user_portal', 'kiosk'] },
  { title: 'Sistem', ids: ['schedule_sop', 'settings'] },
];

const ASLAB_MENU_GROUPS: Array<{ title: string; ids: AdminPageId[] }> = [
  { title: 'Menu Aslab', ids: ['dashboard', 'kiosk', 'assign', 'settings'] },
];

const ASLAB_SIDEBAR_ITEMS: SidebarItemConfig[] = [
  { id: 'dashboard', label: 'Dasbor', visible: true },
  { id: 'kiosk', label: 'Layar QR', visible: true },
  { id: 'assign', label: 'Penugasan', visible: true },
  { id: 'settings', label: 'Pengaturan', visible: true },
];

let hasPlayedSplash = false;

function CapsuleDock({
  menuGroups,
  itemById,
  activePage,
  pendingRequestsCount,
  onSelect,
  onLogout,
  compact = false,
}: {
  menuGroups: Array<{ title: string; ids: AdminPageId[] }>;
  itemById: Map<AdminPageId, SidebarItemConfig>;
  activePage: AdminPageId;
  pendingRequestsCount: number;
  onSelect: (id: AdminPageId) => void;
  onLogout: () => void;
  compact?: boolean;
}) {
  const btnSize = compact ? 'w-8 h-8' : 'w-9 h-9';
  const iconSize = compact ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <nav
      aria-label="Navigasi Kapsul"
      className="inline-flex items-center gap-0.5 p-1 rounded-full bg-[var(--color-bg)] border border-[var(--color-border-strong)] shadow-sm max-w-full overflow-x-auto"
    >
      {menuGroups.map((group, groupIdx) => {
        const groupItems = group.ids
          .map((id) => itemById.get(id))
          .filter((x): x is SidebarItemConfig => Boolean(x));
        if (groupItems.length === 0) return null;

        return (
          <div key={group.title} className="flex items-center gap-0.5 shrink-0">
            {groupIdx > 0 && (
              <span className="w-px h-4 mx-1 bg-[var(--color-border)]" aria-hidden="true" />
            )}
            {groupItems.map((item) => {
              const Icon = NAV_ICONS[item.id] || LayoutDashboard;
              const active = activePage === item.id;
              const showDot = item.id === 'requests' && pendingRequestsCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-tour={`nav-${item.id}`}
                  title={showDot ? `${item.label} (${pendingRequestsCount})` : item.label}
                  aria-label={item.label}
                  onClick={() => onSelect(item.id)}
                  className={`relative ${btnSize} flex items-center justify-center rounded-full transition-colors cursor-pointer shrink-0 ${
                    active
                      ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  <Icon className={iconSize} aria-hidden="true" />
                  {showDot && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[var(--color-danger)] ring-1 ring-[var(--color-bg)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        );
      })}

      <span className="w-px h-4 mx-1 bg-[var(--color-border)] shrink-0" aria-hidden="true" />
      <button
        type="button"
        title="Keluar"
        aria-label="Keluar"
        onClick={onLogout}
        className={`${btnSize} flex items-center justify-center rounded-full text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0`}
      >
        <LogOut className={iconSize} aria-hidden="true" />
      </button>
    </nav>
  );
}

function AppShell() {
  const { pushToast } = useToast();
  const { draftTheme, orgName, editorSession, hydrateThemePayload } = useTheme();

  const [showSplash, setShowSplash] = useState<boolean>(() => !hasPlayedSplash);
  const dismissSplash = useCallback(() => {
    hasPlayedSplash = true;
    setShowSplash(false);
  }, []);

  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [authChecked, setAuthChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [showDefaultAdminHint, setShowDefaultAdminHint] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);

  const [userPortalConfig, setUserPortalConfig] = useState<UserPortalConfig>(
    DEFAULT_USER_PORTAL_CONFIG
  );
  const [userPortalSaving, setUserPortalSaving] = useState(false);
  const [userPortalView, setUserPortalView] = useState<'admin-preview' | 'user-session' | null>(
    null
  );

  const [scheduleSopConfig, setScheduleSopConfig] = useState<ScheduleSopConfig>(
    DEFAULT_SCHEDULE_SOP_CONFIG
  );
  const [scheduleSopSaving, setScheduleSopSaving] = useState(false);

  const [aslabMode, setAslabMode] = useState<boolean>(() => {
    const initial = readLocalAslabMode();
    applyAslabThemeFlag(initial);
    return initial;
  });
  const [modeOnboardingDone, setModeOnboardingDone] = useState(false);
  const [reopenedModePicker, setReopenedModePicker] = useState(false);
  const userPickedModeRef = useRef(false);
  const [activePage, setActivePage] = useState<AdminPageId>('dashboard');
  const [requestedArchiveDate, setRequestedArchiveDate] = useState<string | undefined>(undefined);
  const { isDark, toggleColorMode } = useColorMode();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [kioskSplitMode, setKioskSplitMode] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries([...STANDARD_MENU_GROUPS, ...ASLAB_MENU_GROUPS].map((g) => [g.title, true]))
  );
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [pendingScanShortcut, setPendingScanShortcut] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('action') === 'scan'
  );

  // AT (Asisten Tetap / Admin) self-attendance banner & daily holder modal state
  const [atStatus, setAtStatus] = useState<AdminSelfAttendanceStatus | null>(() =>
    getCachedData<AdminSelfAttendanceStatus>('admin_self_attendance')
  );
  const [atBannerPhase, setAtBannerPhase] = useState<'idle' | 'late' | 'present' | 'dismissed'>('idle');
  const [atModalOpen, setAtModalOpen] = useState(false);
  const [atHolderInput, setAtHolderInput] = useState('');
  const [atSelectedCandidate, setAtSelectedCandidate] = useState<AtCandidate | null>(null);
  const [atSearchQuery, setAtSearchQuery] = useState('');
  const [atDropdownOpen, setAtDropdownOpen] = useState(false);
  const [atConfirmUnscheduled, setAtConfirmUnscheduled] = useState<{
    holderName: string;
    memberId: number | null;
  } | null>(null);
  const [atModalError, setAtModalError] = useState<string | null>(null);
  const [atSubmitting, setAtSubmitting] = useState(false);
  const [atLocationState, setAtLocationState] = useState<
    'idle' | 'requesting' | 'ready' | 'denied' | 'unsupported'
  >('idle');
  const [atLocation, setAtLocation] = useState<{
    lat: number;
    lng: number;
    accuracy: number | null;
    capturedAt: string;
  } | null>(null);
  const atLocationRef = useRef<{
    lat: number;
    lng: number;
    accuracy: number | null;
    capturedAt: string;
  } | null>(null);
  const [dashboardRefreshTick, setDashboardRefreshTick] = useState(0);
  const atDismissTimerRef = useRef<number | null>(null);

  // Admin interactive onboarding walkthrough state (auto-runs once on first dashboard visit)
  const [tourCompleted, setTourCompleted] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ADMIN_TOUR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [tourOpen, setTourOpen] = useState(false);
  const [tourDeepLink, setTourDeepLink] = useState<{
    section?: DocSectionId;
    slide?: number;
  }>({});

  // Offline mode state (gate + persistent header banner + auto-reconnect toast)
  const isOnline = useOnlineStatus();
  const [offlineModeAccepted, setOfflineModeAccepted] = useState(false);
  const [offlineRetrying, setOfflineRetrying] = useState(false);
  const wasOfflineRef = useRef(!isOnline);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setOfflineModeAccepted(false);
      setOfflineRetrying(false);
      setDashboardRefreshTick((t) => t + 1);
      pushToast({
        type: 'success',
        title: 'Kembali online!',
        message: 'Koneksi internet pulih. Data aplikasi sedang disegarkan kembali.',
      });
    }
  }, [isOnline, pushToast]);

  const handleRetryOnline = useCallback(() => {
    if (offlineRetrying) return;
    setOfflineRetrying(true);
    void (async () => {
      const started = performance.now();
      const reachable = await checkConnectivityNow(3000);
      const elapsed = performance.now() - started;
      if (elapsed < 420) {
        await new Promise((r) => window.setTimeout(r, 420 - elapsed));
      }
      setOfflineRetrying(false);
      if (!reachable) {
        pushToast({
          type: 'warning',
          title: 'Masih offline',
          message: 'Belum ada koneksi internet. Periksa jaringan Anda lalu coba lagi.',
        });
      }
      // If reachable is true, checkConnectivityNow already updated the shared online state
      // and the useEffect above cleanly clears offlineModeAccepted, refreshes, and fires the toast once.
    })();
  }, [offlineRetrying, pushToast]);

  // Allow any toast action (e.g. Excel warning toast) to jump straight into a tutorial section/slide
  useEffect(() => {
    const onOpenGuide = (ev: Event) => {
      const custom = ev as CustomEvent<{ section?: DocSectionId; slide?: number }>;
      setKioskSplitMode(false);
      setMobileSidebarOpen(false);
      setTourDeepLink({
        section: custom.detail?.section,
        slide: custom.detail?.slide,
      });
      setTourOpen(true);
    };
    window.addEventListener('oa:open-tour-guide', onOpenGuide as EventListener);
    return () => window.removeEventListener('oa:open-tour-guide', onOpenGuide as EventListener);
  }, []);

  // Forced credential change modal state for default initial admin
  const [credNewUsername, setCredNewUsername] = useState('');
  const [credNewPassword, setCredNewPassword] = useState('');
  const [showCredPassword, setShowCredPassword] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);

  // Keep Mode Aslab DESIGN.md theme flag synchronized with document root
  useEffect(() => {
    applyAslabThemeFlag(aslabMode);
  }, [aslabMode]);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Cleanup AT banner dismiss timer on unmount
  useEffect(() => {
    return () => {
      if (atDismissTimerRef.current !== null) {
        window.clearTimeout(atDismissTimerRef.current);
      }
    };
  }, []);

  // Auto-open interactive onboarding tour once on first admin dashboard visit
  useEffect(() => {
    if (
      !authChecked ||
      !adminUser ||
      userPortalView !== null ||
      showSplash ||
      tourCompleted ||
      tourOpen ||
      atModalOpen ||
      showDefaultAdminHint
    ) {
      return;
    }
    if (activePage !== 'dashboard') return;
    const t = window.setTimeout(() => {
      setTourOpen(true);
    }, 350);
    return () => window.clearTimeout(t);
  }, [
    activePage,
    adminUser,
    atModalOpen,
    authChecked,
    showDefaultAdminHint,
    showSplash,
    tourCompleted,
    tourOpen,
    userPortalView,
  ]);

  const markTourFinished = useCallback(() => {
    setTourOpen(false);
    setTourCompleted(true);
    try {
      window.localStorage.setItem(ADMIN_TOUR_STORAGE_KEY, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleRestartTour = useCallback(() => {
    setKioskSplitMode(false);
    setMobileSidebarOpen(false);
    setTourDeepLink({});
    setActivePage('dashboard');
    setTourOpen(true);
  }, []);

  const handleTourNavigate = useCallback((page: AdminTourPage) => {
    setKioskSplitMode(false);
    setMobileSidebarOpen(false);
    setActivePage(page);
  }, []);

  const handleUpdateInitialAdminCredentials = async (e: FormEvent) => {
    e.preventDefault();
    setCredError(null);
    const cleanUser = credNewUsername.trim();
    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(cleanUser)) {
      setCredError('Username harus 3-32 karakter (huruf, angka, titik, atau underscore).');
      return;
    }
    if (credNewPassword.length < 8) {
      setCredError('Password baru minimal 8 karakter.');
      return;
    }
    setSavingCreds(true);
    try {
      const res = await apiRequest<{ token: string; admin: AdminUser }>('/auth/credentials', {
        method: 'PUT',
        body: { username: cleanUser, password: credNewPassword },
      });
      setSessionToken(res.data.token);
      setAdminUser(res.data.admin);
      setShowDefaultAdminHint(false);
      setCredNewUsername('');
      setCredNewPassword('');
      setShowCredPassword(false);
      pushToast({
        type: 'success',
        title: 'Akun admin diperbarui',
        message: `Sekarang Anda masuk sebagai ${res.data.admin.username}.`,
      });
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memperbarui kredensial admin.';
      setCredError(msg);
      pushToast({ type: 'error', title: 'Gagal memperbarui akun', message: msg });
    } finally {
      setSavingCreds(false);
    }
  };

  const handleAslabModeChange = useCallback((enabled: boolean) => {
    userPickedModeRef.current = true;
    setAslabMode(enabled);
    writeLocalAslabMode(enabled);
    applyAslabThemeFlag(enabled);
    if (enabled) {
      setActivePage((prev) =>
        prev === 'dashboard' || prev === 'kiosk' || prev === 'assign' || prev === 'settings'
          ? prev
          : 'dashboard'
      );
    }
    void apiRequest('/aslab/mode', {
      method: 'PUT',
      authScope: 'none',
      body: { enabled },
    }).catch(() => {});
  }, []);

  const handleOnboardingPreviewMode = useCallback((mode: AppUsageMode) => {
    userPickedModeRef.current = true;
    const enabled = mode === 'aslab';
    setAslabMode(enabled);
    applyAslabThemeFlag(enabled);
  }, []);

  const handleOnboardingConfirm = useCallback(
    (mode: AppUsageMode) => {
      handleAslabModeChange(mode === 'aslab');
      setModeOnboardingDone(true);
    },
    [handleAslabModeChange]
  );

  const refreshPendingRequestsCount = useCallback(async () => {
    try {
      const res = await apiRequest<{ pendingCount: number }>('/requests/pending-count');
      setPendingRequestsCount(res.data.pendingCount);
    } catch {
      // ignore if session expired
    }
  }, []);

  // Load AT (Admin) self-attendance status (backend auto-checks in on first load of a new day)
  useEffect(() => {
    if (!adminUser) {
      setAtStatus(null);
      setAtBannerPhase('idle');
      setAtModalOpen(false);
      return;
    }
    let active = true;
    const syncAtStatus = (force = false) => {
      if (force) {
        invalidateCache('admin_self_attendance');
      }
      fetchAndCache<AdminSelfAttendanceStatus & { autoCheckedIn?: boolean }>(
        'admin_self_attendance',
        '/admin/self-attendance'
      )
        .then((res) => {
          if (!active) return;
          const data = res.data;
          setAtStatus((prev) => {
            if (prev && prev.todayDate !== data.todayDate) {
              setAtBannerPhase('idle');
            }
            return data;
          });

          // If AT holder name has not been set yet today (before Shift 5 ends), open selector modal automatically
          if (!data.activeHolderName && !data.isShift5Ended) {
            setAtModalOpen(true);
          }

          // Banner ONLY appears when AT is recorded LATE (auto-dismisses after 5s)
          if (data.checkedIn && data.status === 'late') {
            setAtBannerPhase((phase) => {
              if (phase === 'idle') {
                if (atDismissTimerRef.current !== null) {
                  window.clearTimeout(atDismissTimerRef.current);
                }
                atDismissTimerRef.current = window.setTimeout(() => {
                  setAtBannerPhase('dismissed');
                }, 5000);
                return 'late';
              }
              return phase;
            });
          } else if (data.autoCheckedIn) {
            invalidateCache('dashboard_snapshot');
            setDashboardRefreshTick((t) => t + 1);
          }
        })
        .catch(() => {});
    };

    syncAtStatus(true);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncAtStatus(true);
      }
    }, 60_000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [adminUser]);

  // Background push & pop-up notification monitor for incoming assistant password/device resets & late confirmations
  const seenPendingResetIdsRef = useRef<Set<string> | null>(null);
  const seenPendingLateIdsRef = useRef<Set<string> | null>(null);
  const seenAutoResetLogIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!adminUser) {
      seenPendingResetIdsRef.current = null;
      seenPendingLateIdsRef.current = null;
      seenAutoResetLogIdRef.current = null;
      return;
    }

    void syncAdminWebPushSubscription();

    let active = true;
    const pollResets = async () => {
      try {
        const res = await apiRequest<{
          items: Array<{
            id: string;
            type?: 'password' | 'device';
            name: string;
            phone: string;
            status: 'pending' | 'resolved';
            matchedMemberName?: string | null;
          }>;
          deviceResetLogs?: Array<{
            id: string;
            memberName: string;
            previousDeviceLabel: string;
            resetType: 'auto' | 'admin';
            dateLabel: string;
            timeLabel: string;
          }>;
          lateConfirmations?: Array<{
            id: string;
            memberName: string;
            shiftLabel: string;
            loginTimeLabel: string;
            submitTimeLabel: string;
            deadlineLabel: string;
            status: 'pending' | 'approved' | 'rejected';
          }>;
        }>('/aslab/password-reset-requests');
        if (!active) return;

        const pendingItems = (res.data.items || []).filter((item) => item.status === 'pending');
        const nextIds = new Set(pendingItems.map((i) => i.id));
        const pendingLate = (res.data.lateConfirmations || []).filter((item) => item.status === 'pending');
        const nextLateIds = new Set(pendingLate.map((i) => i.id));
        const logs = res.data.deviceResetLogs || [];
        const latestLog = logs[0] || null;

        if (seenPendingResetIdsRef.current === null) {
          seenPendingResetIdsRef.current = nextIds;
          seenPendingLateIdsRef.current = nextLateIds;
          seenAutoResetLogIdRef.current = latestLog ? latestLog.id : '';
          return;
        }

        const newRequests = pendingItems.filter((item) => !seenPendingResetIdsRef.current?.has(item.id));
        for (const reqItem of newRequests) {
          const isDevice = reqItem.type === 'device';
          const title = isDevice ? 'Permintaan Reset Device' : 'Permintaan Reset Password';
          const msg = `${reqItem.matchedMemberName || reqItem.name} (${reqItem.phone})`;
          pushToast({ type: 'warning', title, message: msg });
          showLocalDesktopNotification(title, msg, `reset-req-${reqItem.id}`, () => {
            setActivePage('dashboard');
          });
        }

        const newLateAppeals = pendingLate.filter((item) => !seenPendingLateIdsRef.current?.has(item.id));
        for (const lateItem of newLateAppeals) {
          const title = 'Konfirmasi Keterlambatan (Jaringan Lambat)';
          const msg = `${lateItem.memberName}: Scan ${lateItem.loginTimeLabel} → Submit ${lateItem.submitTimeLabel} (Batas ${lateItem.deadlineLabel})`;
          pushToast({ type: 'warning', title, message: msg });
          showLocalDesktopNotification(title, msg, `late-appeal-${lateItem.id}`, () => {
            setActivePage('dashboard');
          });
        }

        if (
          latestLog &&
          latestLog.resetType === 'auto' &&
          latestLog.id !== seenAutoResetLogIdRef.current
        ) {
          const title = 'Reset Device Otomatis';
          const msg = `${latestLog.memberName} mereset perangkat (${latestLog.previousDeviceLabel}) pukul ${latestLog.timeLabel}.`;
          pushToast({ type: 'info', title, message: msg });
          showLocalDesktopNotification(title, msg, `auto-reset-${latestLog.id}`, () => {
            setActivePage('dashboard');
          });
        }

        if (
          newRequests.length > 0 ||
          newLateAppeals.length > 0 ||
          (latestLog && latestLog.id !== seenAutoResetLogIdRef.current)
        ) {
          invalidateCache('aslab_password_reset_requests');
          setDashboardRefreshTick((t) => t + 1);
        }

        seenPendingResetIdsRef.current = nextIds;
        seenPendingLateIdsRef.current = nextLateIds;
        seenAutoResetLogIdRef.current = latestLog ? latestLog.id : seenAutoResetLogIdRef.current;
      } catch {
        // ignore silent polling errors
      }
    };

    void pollResets();
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void pollResets();
      }
    }, 20_000);

    return () => {
      active = false;
      window.clearInterval(pollTimer);
    };
  }, [adminUser, pushToast]);

  const requestAtLocationFix = useCallback(async (timeoutMs = 7000) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setAtLocationState('unsupported');
      return null;
    }
    setAtLocationState('requesting');
    return new Promise<{
      lat: number;
      lng: number;
      accuracy: number | null;
      capturedAt: string;
    } | null>((resolve) => {
      let settled = false;
      const done = (
        val: { lat: number; lng: number; accuracy: number | null; capturedAt: string } | null
      ) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      const timer = window.setTimeout(() => {
        if (!atLocationRef.current) setAtLocationState('idle');
        done(atLocationRef.current);
      }, timeoutMs);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(timer);
          const fix = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
            capturedAt: new Date(pos.timestamp || Date.now()).toISOString(),
          };
          atLocationRef.current = fix;
          setAtLocation(fix);
          setAtLocationState('ready');
          done(fix);
        },
        (err) => {
          window.clearTimeout(timer);
          if (err.code === err.PERMISSION_DENIED) {
            setAtLocationState('denied');
          } else if (!atLocationRef.current) {
            setAtLocationState('idle');
          }
          done(atLocationRef.current);
        },
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 }
      );
    });
  }, []);

  // Automatically request location access when the daily AT check-in modal opens
  useEffect(() => {
    if (!atModalOpen || !adminUser) return;
    if (atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday) return;
    if (!atLocationRef.current && atLocationState === 'idle') {
      void requestAtLocationFix(7000);
    }
  }, [
    adminUser,
    atLocationState,
    atModalOpen,
    atStatus?.atSelfScannedToday,
    atStatus?.isPastLateThreshold,
    requestAtLocationFix,
  ]);

  const submitAtHolder = useCallback(
    async (payload: {
      holderName: string;
      memberId: number | null;
      confirmedUnscheduled?: boolean;
      compensationMode?: boolean;
    }) => {
      if (atSubmitting) return;
      const isComp = Boolean(payload.compensationMode);
      const cleanName = payload.holderName.trim().replace(/\s+/g, ' ');
      if (!isComp && cleanName.length < 2) {
        const msg = 'Pilih nama asisten AT yang valid.';
        setAtModalError(msg);
        pushToast({ type: 'warning', title: 'Input ditolak', message: msg });
        return;
      }

      setAtModalError(null);
      setAtSubmitting(true);
      try {
        let capturedLocation = atLocationRef.current;
        if (
          !isComp &&
          !capturedLocation &&
          atLocationState !== 'denied' &&
          atLocationState !== 'unsupported'
        ) {
          capturedLocation = await requestAtLocationFix(3500);
        }

        const res = await apiRequest<AdminSelfAttendanceStatus>('/admin/self-attendance/holder', {
          method: 'PUT',
          body: {
            holderName: isComp ? cleanName || 'Mode Kompensasi (AT Belum Hadir)' : cleanName,
            memberId: payload.memberId ?? undefined,
            confirmedUnscheduled: Boolean(payload.confirmedUnscheduled),
            compensationMode: isComp,
            ...(capturedLocation ? { location: capturedLocation } : {}),
          },
        });

        setAtStatus(res.data);
        setCachedData('admin_self_attendance', res.data);
        invalidateCache('dashboard_snapshot');
        invalidateCachePrefix('aslab_day:');
        setDashboardRefreshTick((t) => t + 1);
        setAtConfirmUnscheduled(null);
        setAtModalOpen(false);
        setAtHolderInput('');
        setAtSelectedCandidate(null);
        setAtSearchQuery('');
        setAtDropdownOpen(false);

        if (res.data.compensationActivated || isComp) {
          setActivePage('kiosk');
          pushToast({
            type: 'warning',
            title: 'Mode Kompensasi Aktif',
            message:
              'Layar QR dibuka untuk kompensasi asisten. AT tetap belum hadir sampai scan QR melalui aplikasi asisten.',
          });
        } else {
          pushToast({
            type: 'success',
            title: 'Asisten Tetap (AT) dipilih',
            message:
              res.data.attendanceRecorded === false
                ? `${cleanName} dicatat di Log kendali admin tanpa absensi.`
                : `${cleanName} ditetapkan sebagai AT & ditandai hadir hari ini.`,
          });
        }
      } catch (err) {
        if (err instanceof ApiError && err.code === 'UNSCHEDULED_AT_CONFIRM_REQUIRED') {
          setAtConfirmUnscheduled({ holderName: cleanName, memberId: payload.memberId });
          return;
        }
        const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan nama pemegang AT.';
        setAtModalError(msg);
        pushToast({ type: 'error', title: 'Gagal Menyimpan', message: msg });
      } finally {
        setAtSubmitting(false);
      }
    },
    [atLocationState, atSubmitting, pushToast, requestAtLocationFix]
  );

  const handleAtSelfAttendSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (atSubmitting) return;
      const chosenName = atSelectedCandidate?.name || atHolderInput.trim().replace(/\s+/g, ' ');
      if (chosenName.length < 2) {
        const msg = 'Pilih salah satu asisten AT terlebih dahulu.';
        setAtModalError(msg);
        pushToast({ type: 'warning', title: 'Pilih Asisten AT', message: msg });
        return;
      }

      const mustCompensate = Boolean(
        atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday
      );
      if (mustCompensate) {
        await submitAtHolder({
          holderName: chosenName,
          memberId: atSelectedCandidate?.memberId ?? null,
          compensationMode: true,
        });
        return;
      }

      if (atSelectedCandidate && !atSelectedCandidate.isScheduledToday) {
        setAtConfirmUnscheduled({
          holderName: atSelectedCandidate.name,
          memberId: atSelectedCandidate.memberId,
        });
        return;
      }

      await submitAtHolder({
        holderName: chosenName,
        memberId: atSelectedCandidate?.memberId ?? null,
        confirmedUnscheduled: false,
      });
    },
    [atHolderInput, atSelectedCandidate, atStatus, atSubmitting, pushToast, submitAtHolder]
  );

  // Single fast combined bootstrap request on startup
  useEffect(() => {
    let active = true;
    const currentDeviceId = getOrCreateDeviceId();
    const initialPath = window.location.pathname || '/';
    const isInitialAdminRoute =
      initialPath === '/login-admin' || initialPath === '/login-admin/';
    const initialActionScan =
      new URLSearchParams(window.location.search).get('action') === 'scan';

    const safetyTimer = window.setTimeout(() => {
      if (active) setAuthChecked(true);
    }, 6500);

    apiRequest<BootstrapResponse>(
      `/bootstrap?deviceId=${encodeURIComponent(currentDeviceId)}`,
      { retries: 0 }
    )
      .then((res) => {
        if (!active) return;
        const data = res.data;

        setNeedsSetup(data.auth.needsSetup);
        setShowDefaultAdminHint(Boolean(data.auth.showDefaultAdminHint));

        const hasAdmin = Boolean(data.auth.authenticated && data.auth.admin);
        if (hasAdmin && data.auth.token) {
          setSessionToken(data.auth.token);
        }
        setAdminUser(hasAdmin ? data.auth.admin : null);

        setUserPortalConfig(mergeUserPortalConfig(data.userPortalConfig));
        setScheduleSopConfig(mergeScheduleSopConfig(data.scheduleSopConfig));

        if (!userPickedModeRef.current && (hasAdmin || data.userSession.authenticated)) {
          setAslabMode(data.aslabMode);
          writeLocalAslabMode(data.aslabMode);
          applyAslabThemeFlag(data.aslabMode);
        } else if (!userPickedModeRef.current) {
          setAslabMode(true);
          applyAslabThemeFlag(true);
        }

        if (data.theme) {
          hydrateThemePayload(data.theme);
        }

        if (data.userSession.authenticated && data.userSession.token) {
          setUserSessionToken(data.userSession.token);
          if (
            !isInitialAdminRoute &&
            (!hasAdmin || initialPath.startsWith('/portal') || initialActionScan)
          ) {
            setUserPortalView('user-session');
          }
        }
      })
      .catch(() => {
        // Fallback: allow UI to render with local defaults
      })
      .finally(() => {
        window.clearTimeout(safetyTimer);
        if (active) setAuthChecked(true);
      });

    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
    };
  }, [hydrateThemePayload]);

  useEffect(() => {
    if (!adminUser || aslabMode) {
      setPendingRequestsCount(0);
      return;
    }
    void refreshPendingRequestsCount();
  }, [adminUser, aslabMode, activePage, refreshPendingRequestsCount]);

  const saveUserPortalConfig = useCallback(async () => {
    setUserPortalSaving(true);
    try {
      const res = await apiRequest<{ saved: boolean; config: Partial<UserPortalConfig> }>(
        '/user-portal',
        {
          method: 'PUT',
          body: userPortalConfig,
        }
      );
      setUserPortalConfig(mergeUserPortalConfig(res.data.config));
    } finally {
      setUserPortalSaving(false);
    }
  }, [userPortalConfig]);

  const saveScheduleSopConfig = useCallback(async () => {
    setScheduleSopSaving(true);
    try {
      const res = await apiRequest<{ saved: boolean; config: Partial<ScheduleSopConfig> }>(
        '/schedule-sop',
        {
          method: 'PUT',
          body: scheduleSopConfig,
        }
      );
      setScheduleSopConfig(mergeScheduleSopConfig(res.data.config));
    } finally {
      setScheduleSopSaving(false);
    }
  }, [scheduleSopConfig]);

  const executeLogout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    } finally {
      clearAllClientCache();
      setSessionToken(null);
      setUserSessionToken(null);
      setAdminUser(null);
      setAtStatus(null);
      setAtBannerPhase('idle');
      setUserPortalView(null);
      setKioskSplitMode(false);
      setActivePage('dashboard');
      if (window.location.pathname !== '/login-admin') {
        window.history.pushState({}, '', '/login-admin');
        setPathname('/login-admin');
      }
      pushToast({ type: 'info', title: 'Sesi admin ditutup.' });
    }
  }, [pushToast]);

  const navigateHome = () => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
      setPathname('/');
    }
  };

  const isAdminLoginRoute = pathname === '/login-admin' || pathname === '/login-admin/';
  const isPortalRoute = pathname === '/portal' || pathname === '/portal/';
  const isKnownRoute =
    pathname === '/' || pathname === '' || isPortalRoute || isAdminLoginRoute;
  if (!isKnownRoute) {
    return <ErrorPage code={404} onBackHome={navigateHome} />;
  }

  const splashTitle = orgName || draftTheme.orgTitle || 'Open Attendance';

  const renderWithSplash = (content: ReactNode) => (
    <>
      {content}
      {showSplash && (
        <SplashScreen title={splashTitle} isDark={isDark} onComplete={dismissSplash} />
      )}
    </>
  );

  if (!authChecked) {
    return renderWithSplash(
      showSplash ? (
        <div
          className={`min-h-screen ${
            isDark ? 'bg-[#0f1829]' : 'bg-white'
          }`}
        />
      ) : (
        <div className="min-h-screen bg-[var(--color-surface)] text-[var(--color-text-muted)] flex items-center justify-center p-6">
          <div className="flex flex-col items-center gap-3">
            <div className="w-6 h-6 rounded-full border-2 border-[var(--color-border-strong)] border-t-[var(--color-accent)] animate-spin" />
            <p className="text-xs font-medium">Memuat aplikasi...</p>
          </div>
        </div>
      )
    );
  }

  if (userPortalView !== null) {
    return renderWithSplash(
      <UserPortalWireframe
        config={userPortalConfig}
        scheduleConfig={scheduleSopConfig}
        aslabMode={aslabMode}
        isAdminPreview={userPortalView === 'admin-preview'}
        initialOpenScanner={userPortalView === 'user-session' && pendingScanShortcut}
        onScannerOpened={() => {
          setPendingScanShortcut(false);
          if (window.location.search.includes('action=scan')) {
            window.history.replaceState({}, '', '/portal');
            setPathname('/portal');
          }
        }}
        onExit={() => {
          if (userPortalView === 'user-session') {
            clearAllClientCache();
            setUserSessionToken(null);
            void apiRequest('/user/logout', { method: 'POST', authScope: 'none' }).catch(
              () => {}
            );
            if (window.location.pathname !== '/') {
              window.history.pushState({}, '', '/');
              setPathname('/');
            }
          }
          setUserPortalView(null);
        }}
      />
    );
  }

  if (!adminUser) {
    if (!modeOnboardingDone) {
      return renderWithSplash(
        <ModeOnboardingOverlay
          initialMode={aslabMode ? 'aslab' : 'general'}
          enterFromBottom={reopenedModePicker}
          onPreviewMode={handleOnboardingPreviewMode}
          onConfirm={handleOnboardingConfirm}
        />
      );
    }

    return renderWithSplash(
      <LoginPage
        mode={isAdminLoginRoute ? 'admin' : 'user'}
        needsSetup={needsSetup}
        showDefaultAdminHint={showDefaultAdminHint}
        portalProfileType={userPortalConfig.profileType}
        aslabMode={aslabMode}
        onChangeMode={() => {
          setReopenedModePicker(true);
          setModeOnboardingDone(false);
        }}
        onSuccess={(admin) => {
          setNeedsSetup(false);
          setAdminUser(admin);
          if (aslabMode) {
            setActivePage('dashboard');
          }
        }}
        onUserWireframeLogin={() => {
          if (!window.location.pathname.startsWith('/portal')) {
            window.history.pushState({}, '', '/portal');
            setPathname('/portal');
          }
          setUserPortalView('user-session');
        }}
      />
    );
  }

  if (editorSession && !aslabMode) {
    return renderWithSplash(<FullScreenThemeEditor />);
  }

  const activeMenuGroups = aslabMode ? ASLAB_MENU_GROUPS : STANDARD_MENU_GROUPS;
  const visibleItems = aslabMode
    ? ASLAB_SIDEBAR_ITEMS
    : draftTheme.sidebarItems.filter((item) => item.visible || item.id === 'theme');
  const itemById = new Map(visibleItems.map((item) => [item.id, item]));
  const safeActivePage: AdminPageId = aslabMode
    ? activePage === 'dashboard' ||
      activePage === 'kiosk' ||
      activePage === 'assign' ||
      activePage === 'settings'
      ? activePage
      : 'dashboard'
    : activePage;

  const todayWeekdayKey = getCurrentWeekdayKey();
  const isHolidayToday = aslabMode
    ? todayWeekdayKey === 'sun' || Boolean(scheduleSopConfig.schedule.isHolidayOverride)
    : todayWeekdayKey === 'sun' ||
      Boolean(scheduleSopConfig.schedule.isHolidayOverride) ||
      Boolean(
        scheduleSopConfig.schedule.enforceClosedState &&
          !scheduleSopConfig.schedule.activeDays[todayWeekdayKey]
      );

  const showAtBanner =
    safeActivePage === 'dashboard' &&
    !isHolidayToday &&
    atBannerPhase === 'late';

  const activeAdminDisplayName = atStatus?.activeHolderName || adminUser.username;

  const isSidebarMode = aslabMode ? true : draftTheme.navMode === 'sidebar';
  const isCapsuleTop =
    !aslabMode && draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'top';
  const isCapsuleBottom =
    !aslabMode && draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'bottom';

  const selectPage = (page: AdminPageId) => {
    if (kioskSplitMode && page === 'kiosk') {
      setMobileSidebarOpen(false);
      pushToast({
        type: 'info',
        title: 'Layar QR sudah terbuka di panel kanan.',
      });
      return;
    }
    setActivePage(page);
    setMobileSidebarOpen(false);
  };

  return renderWithSplash(
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[var(--color-surface)] text-[var(--color-text)] print:h-auto print:overflow-visible">
      {/* FIXED LEFT SIDEBAR (hidden during Kiosk Split Mode — collapses to burger drawer) */}
      {isSidebarMode && !kioskSplitMode && (
        <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-64 z-30 flex-col justify-between bg-[var(--color-surface)] py-5 overflow-y-auto">
          <div className="space-y-5">
            <nav className="space-y-4" aria-label="Navigasi Panel Admin">
              {activeMenuGroups.map((group, groupIdx) => {
                const groupItems = group.ids
                  .map((id) => itemById.get(id))
                  .filter((x): x is SidebarItemConfig => Boolean(x));

                if (groupItems.length === 0) return null;

                const isExpanded = expandedGroups[group.title] ?? true;

                return (
                  <div
                    key={group.title}
                    className={groupIdx > 0 ? 'pt-4 border-t border-[var(--color-border)]/70' : ''}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGroups((prev) => ({
                          ...prev,
                          [group.title]: !(prev[group.title] ?? true),
                        }))
                      }
                      aria-expanded={isExpanded}
                      className="w-full flex items-center justify-between gap-2 px-5 py-1.5 mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
                    >
                      <span>{group.title}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                          isExpanded ? 'rotate-0' : '-rotate-90'
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {isExpanded && (
                      <div className="space-y-0.5">
                        {groupItems.map((item) => {
                          const Icon = NAV_ICONS[item.id] || LayoutDashboard;
                          const active = safeActivePage === item.id;
                          const showDot = item.id === 'requests' && pendingRequestsCount > 0;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              data-tour={`nav-${item.id}`}
                              onClick={() => selectPage(item.id)}
                              className={`oa-press relative w-full flex flex-row items-center justify-between gap-2 pl-5 pr-4 py-2.5 text-sm transition-colors cursor-pointer ${
                                active
                                  ? 'text-[var(--color-accent)] font-semibold bg-[var(--color-bg)]/55'
                                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]/60'
                              }`}
                            >
                              {active && (
                                <span
                                  aria-hidden="true"
                                  className="absolute left-0 top-1.5 bottom-1.5 w-[3.5px] bg-[var(--color-accent)]"
                                />
                              )}
                              <span className="flex items-center gap-3 min-w-0">
                                <Icon
                                  className={`w-[18px] h-[18px] shrink-0 ${
                                    active ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-subtle)]'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="truncate">{item.label}</span>
                              </span>
                              {showDot && (
                                <span
                                  aria-label={`${pendingRequestsCount} pengajuan menunggu`}
                                  className="w-2 h-2 rounded-full bg-[var(--color-danger)] shrink-0"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="pt-2 mt-4">
            <button
              type="button"
              onClick={() => void executeLogout()}
              className="oa-press w-full flex flex-row items-center gap-3 pl-5 pr-4 py-2.5 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)]/60 transition-colors cursor-pointer"
            >
              <LogOut className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </aside>
      )}

      {/* SLIDE-OVER SIDEBAR DRAWER (mobile always, desktop when Kiosk Split Mode is active) */}
      {isSidebarMode && mobileSidebarOpen && (
        <div
          className={`fixed inset-0 z-50 flex ${kioskSplitMode ? '' : 'md:hidden'}`}
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[82vw] h-full flex flex-col justify-between bg-[var(--color-surface)] border-r border-[var(--color-border)] py-5 overflow-y-auto shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between px-5 pb-3 border-b border-[var(--color-border)]/70">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                  Menu Admin
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  aria-label="Tutup menu"
                  className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <nav className="space-y-4" aria-label="Navigasi Panel Admin Mobile">
                {activeMenuGroups.map((group, groupIdx) => {
                  const groupItems = group.ids
                    .map((id) => itemById.get(id))
                    .filter((x): x is SidebarItemConfig => Boolean(x));

                  if (groupItems.length === 0) return null;

                  const isExpanded = expandedGroups[group.title] ?? true;

                  return (
                    <div
                      key={group.title}
                      className={groupIdx > 0 ? 'pt-4 border-t border-[var(--color-border)]/70' : ''}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGroups((prev) => ({
                            ...prev,
                            [group.title]: !(prev[group.title] ?? true),
                          }))
                        }
                        aria-expanded={isExpanded}
                        className="w-full flex items-center justify-between gap-2 px-5 py-1.5 mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
                      >
                        <span>{group.title}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                            isExpanded ? 'rotate-0' : '-rotate-90'
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                      {isExpanded && (
                        <div className="space-y-0.5">
                          {groupItems.map((item) => {
                            const Icon = NAV_ICONS[item.id] || LayoutDashboard;
                            const active = safeActivePage === item.id;
                            const showDot = item.id === 'requests' && pendingRequestsCount > 0;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                data-tour={`nav-${item.id}`}
                                onClick={() => selectPage(item.id)}
                                className={`oa-press relative w-full flex flex-row items-center justify-between gap-2 pl-5 pr-4 py-2.5 text-sm transition-colors cursor-pointer ${
                                  active
                                    ? 'text-[var(--color-accent)] font-semibold bg-[var(--color-bg)]/55'
                                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]/60'
                                }`}
                              >
                                {active && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute left-0 top-1.5 bottom-1.5 w-[3.5px] bg-[var(--color-accent)]"
                                  />
                                )}
                                <span className="flex items-center gap-3 min-w-0">
                                  <Icon
                                    className={`w-[18px] h-[18px] shrink-0 ${
                                      active ? 'text-[var(--color-accent)]' : 'text-[var(--color-text-subtle)]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{item.label}</span>
                                </span>
                                {showDot && (
                                  <span
                                    aria-label={`${pendingRequestsCount} pengajuan menunggu`}
                                    className="w-2 h-2 rounded-full bg-[var(--color-danger)] shrink-0"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </nav>
            </div>

            <div className="pt-2 mt-4">
              <button
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  void executeLogout();
                }}
                className="oa-press w-full flex flex-row items-center gap-3 pl-5 pr-4 py-2.5 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)]/60 transition-colors cursor-pointer"
              >
                <LogOut className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* BOTTOM FLOATING CAPSULE (when capsulePosition === 'bottom') */}
      {isCapsuleBottom && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 max-w-full">
          <CapsuleDock
            menuGroups={activeMenuGroups}
            itemById={itemById}
            activePage={safeActivePage}
            pendingRequestsCount={pendingRequestsCount}
            onSelect={selectPage}
            onLogout={() => void executeLogout()}
          />
        </div>
      )}

      {/* Main Content Wrapper (70% Left Admin + 30% Right Kiosk when Split Mode is active) */}
      <div className={kioskSplitMode ? 'flex w-full min-h-screen md:h-screen md:overflow-hidden' : 'w-full min-h-screen md:h-screen md:overflow-hidden print:h-auto print:overflow-visible'}>
        <div
          className={`min-h-screen md:min-h-0 md:h-screen flex flex-col min-w-0 print:h-auto print:overflow-visible ${
            kioskSplitMode
              ? 'w-full md:w-[70%] md:p-3 md:pr-1.5'
              : isSidebarMode
                ? 'md:pl-64 md:py-3 md:pr-3 print-main-wrapper print:p-0'
                : 'md:p-3'
          }`}
        >
          {/* Rounded Main Content Surface Container (header fixed, bottom inset gap, only inner main scrolls) */}
          <div
            className={`flex-1 flex flex-col min-w-0 min-h-0 bg-[var(--color-bg)] ${
              isSidebarMode || kioskSplitMode
                ? 'md:pb-3 md:rounded-[28px] md:border md:border-[var(--color-border)]/80 md:shadow-[0_2px_20px_rgba(15,23,42,0.06)] md:overflow-hidden print:pb-0 print:rounded-none print:border-0 print:shadow-none print:overflow-visible'
                : 'md:pb-3 md:rounded-[28px] md:border md:border-[var(--color-border)]/80 md:overflow-hidden'
            }`}
          >
            {/* Fixed Top Navbar inside Card */}
            <header
              className={`shrink-0 sticky md:static top-0 z-30 bg-[var(--color-bg)]/95 backdrop-blur-sm border-b border-[var(--color-border)]/80 ${
                isSidebarMode || kioskSplitMode ? 'md:rounded-t-[28px]' : ''
              }`}
            >
              <div className="px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 shrink-0">
                  {isSidebarMode && (
                    <button
                      type="button"
                      onClick={() => setMobileSidebarOpen(true)}
                      aria-label="Buka menu navigasi"
                      className={`${
                        kioskSplitMode ? '' : 'md:hidden'
                      } oa-press w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer`}
                    >
                      <Menu className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  {!isCapsuleTop && (
                    <div className={isSidebarMode && !kioskSplitMode ? 'hidden md:block' : ''}>
                      <LiveClock compact />
                    </div>
                  )}
                </div>

                {/* Center: Compact Upper Capsule Inline inside Navbar */}
                {isCapsuleTop && (
                  <div className="hidden sm:flex items-center justify-center min-w-0">
                    <CapsuleDock
                      compact
                      menuGroups={activeMenuGroups}
                      itemById={itemById}
                      activePage={safeActivePage}
                      pendingRequestsCount={pendingRequestsCount}
                      onSelect={selectPage}
                      onLogout={() => void executeLogout()}
                    />
                  </div>
                )}

                {/* Right: Clock (mobile/capsule) + Single Light/Dark Mode Switch Button */}
                <div className="flex items-center gap-2.5 shrink-0">
                  {isCapsuleTop ? (
                    <LiveClock compact />
                  ) : (
                    isSidebarMode &&
                    !kioskSplitMode && (
                      <div className="md:hidden">
                        <LiveClock compact />
                      </div>
                    )
                  )}

                  {tourCompleted && !tourOpen && (
                    <button
                      type="button"
                      onClick={handleRestartTour}
                      aria-label="Mulai ulang panduan aplikasi"
                      title="Panduan Penggunaan Aplikasi (Mulai dari Awal)"
                      className="oa-press w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/70 text-[var(--color-text-muted)] hover:text-[var(--color-accent)] hover:border-[var(--color-accent)]/40 hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                    >
                      <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleColorMode}
                    aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
                    title={
                      isDark
                        ? 'Mode Gelap aktif — klik untuk Mode Terang (Otomatis 06:00–18:00)'
                        : 'Mode Terang aktif — klik untuk Mode Gelap (Otomatis 18:00–06:00)'
                    }
                    className="oa-press w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]/70 text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                  >
                    {isDark ? (
                      <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Moon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* Mobile Capsule Top fallback row */}
              {isCapsuleTop && (
                <div className="flex sm:hidden justify-center px-3 pb-2.5">
                  <CapsuleDock
                    compact
                    menuGroups={activeMenuGroups}
                    itemById={itemById}
                    activePage={safeActivePage}
                    pendingRequestsCount={pendingRequestsCount}
                    onSelect={selectPage}
                    onLogout={() => void executeLogout()}
                  />
                </div>
              )}
            </header>

        {/* Animated Offline Mode Banner directly below header across every menu */}
        <OfflineModeBanner
          visible={!isOnline && offlineModeAccepted}
          retrying={offlineRetrying}
          onRetryOnline={handleRetryOnline}
        />

        {/* Teasing banner shown directly below top navbar ONLY when Admin (AT) arrived late (auto-hides after 5s) */}
        {showAtBanner && (
          <div
            role="status"
            aria-live="polite"
            className="shrink-0 oa-banner-in border-b transition-colors bg-[var(--color-warning-bg)] border-[var(--color-warning)]/35 text-[var(--color-warning)]"
          >
            <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-3 flex items-center gap-2">
              <p className="text-sm font-semibold flex items-center gap-2">
                <span aria-hidden="true" className="text-base leading-none">
                  😢
                </span>
                <span>masa asisten tetap datangnya terlambat sih...</span>
              </p>
            </div>
          </div>
        )}

        {/* Compensation Mode Banner while late AT has NOT personally scanned QR yet */}
        {aslabMode && atStatus?.isCompensationMode && !atStatus?.atSelfScannedToday && (
          <div
            role="status"
            aria-live="polite"
            className="shrink-0 oa-banner-in border-b bg-[var(--color-warning-bg)] border-[var(--color-warning)]/40 text-[var(--color-text)]"
          >
            <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start sm:items-center gap-2 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--color-warning)] mt-0.5 sm:mt-0" aria-hidden="true" />
                <span>
                  <strong className="text-[var(--color-warning)]">Mode Kompensasi Asisten Aktif</strong> — AT tetap belum hadir (login dashboard tidak mencatat absen AT). AT wajib scan QR lewat aplikasi asisten untuk tercatat hadir &amp; mengambil alih kendali.
                </span>
              </div>
              {safeActivePage !== 'kiosk' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActivePage('kiosk')}
                >
                  Buka Layar QR
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Full-width dismissible AT Late Tolerance banner directly below header */}
        {aslabMode && (
          <div className="shrink-0">
            <AtLateOverviewPanel refreshTrigger={dashboardRefreshTick} />
          </div>
        )}

        {/* Scrollable inner content area (page itself stays fixed, smooth scrolling + crisp bottom gap) */}
        <main
          className={`oa-scroll-smooth scroll-smooth flex-1 min-h-0 md:overflow-y-auto print:overflow-visible ${
            isCapsuleBottom ? 'pb-24' : ''
          }`}
        >
          <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 pt-6 pb-8">
          {safeActivePage === 'dashboard' ? (
            <DashboardWireframe
              refreshTrigger={dashboardRefreshTick}
              greetingName={activeAdminDisplayName}
            />
          ) : safeActivePage === 'assign' ? (
            <AslabAssignPage
              scheduleConfig={scheduleSopConfig}
              externalDate={requestedArchiveDate}
              onConsumeExternalDate={() => setRequestedArchiveDate(undefined)}
            />
          ) : safeActivePage === 'members' ? (
            <MembersWireframe portalProfileType={userPortalConfig.profileType} />
          ) : safeActivePage === 'logs' ? (
            <LogsWireframe />
          ) : safeActivePage === 'reports' ? (
            <ReportsWireframe />
          ) : safeActivePage === 'requests' ? (
            <AdminRequestsPage onPendingCountChange={setPendingRequestsCount} />
          ) : safeActivePage === 'theme' ? (
            <ThemeEditorPage />
          ) : safeActivePage === 'user_portal' ? (
            <UserPortalConfigPage
              config={userPortalConfig}
              saving={userPortalSaving}
              onChange={setUserPortalConfig}
              onSave={saveUserPortalConfig}
            />
          ) : safeActivePage === 'schedule_sop' ? (
            <ScheduleSopPage
              config={scheduleSopConfig}
              saving={scheduleSopSaving}
              onChange={setScheduleSopConfig}
              onSave={saveScheduleSopConfig}
            />
          ) : safeActivePage === 'settings' ? (
            aslabMode ? (
              <AslabSettingsPage
                isSplitPane={kioskSplitMode}
                onFactoryResetComplete={() => {
                  clearAllClientCache();
                  setSessionToken(null);
                  setUserSessionToken(null);
                  setAdminUser(null);
                  setAtStatus(null);
                  setAtBannerPhase('idle');
                  setUserPortalView(null);
                  setKioskSplitMode(false);
                  setActivePage('dashboard');
                  if (window.location.pathname !== '/login-admin') {
                    window.history.pushState({}, '', '/login-admin');
                    setPathname('/login-admin');
                  }
                }}
              />
            ) : (
              <SettingsWireframe />
            )
          ) : (
            <KioskWireframe
              scheduleConfig={scheduleSopConfig}
              aslabMode={aslabMode}
              onEnterSplit={() => {
                setKioskSplitMode(true);
                setActivePage('dashboard');
                setMobileSidebarOpen(false);
              }}
            />
          )}
          </div>
        </main>
          </div>
        </div>

        {/* Right 30% Sticky Layar QR Split Pane — styled as a matching rounded card */}
        {kioskSplitMode && (
          <aside
            aria-label="Layar QR Split"
            className="hidden md:flex md:w-[30%] md:h-screen shrink-0 p-3 pl-1.5 bg-[var(--color-surface)] flex-col min-h-0"
          >
            <div className="flex-1 flex flex-col min-h-0 rounded-[28px] border border-[var(--color-border)]/80 bg-[var(--color-bg)] shadow-[0_2px_20px_rgba(15,23,42,0.06)] overflow-hidden">
              <KioskWireframe
                scheduleConfig={scheduleSopConfig}
                aslabMode={aslabMode}
                isSplitPane
                onExitSplit={() => setKioskSplitMode(false)}
              />
            </div>
          </aside>
        )}
      </div>

      {/* Daily AT (Asisten Tetap) Holder Selection Modal */}
      <Modal
        open={atModalOpen}
        onClose={() => {
          if (!atSubmitting && (atStatus?.activeHolderName || atStatus?.isCompensationMode)) {
            setAtModalOpen(false);
            setAtDropdownOpen(false);
            setAtModalError(null);
          }
        }}
        title={
          atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday
            ? 'AT Belum Hadir (Melewati Batas)'
            : 'Siapa Asisten Tetap (AT) Hari Ini?'
        }
        description={
          atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday
            ? `Batas waktu (${atStatus.atLateDeadlineLabel || '07:40'}) sudah terlewati. Login dashboard tidak mencatat AT hadir agar tidak terjadi absen palsu.`
            : 'Pilih asisten AT pemegang kendali admin hari ini. AT yang terjadwal otomatis ditandai hadir.'
        }
      >
        <form onSubmit={(e) => void handleAtSelfAttendSubmit(e)} className="space-y-4 text-left">
          {atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday && (
            <div className="rounded-[var(--radius-md)] border border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] px-3.5 py-3 space-y-1.5 text-xs text-[var(--color-text)]">
              <p className="font-semibold flex items-center gap-1.5 text-[var(--color-warning)]">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                Mode Kompensasi Asisten
              </p>
              <p className="text-[var(--color-text-muted)] leading-relaxed">
                Asisten biasa dapat membuka <strong>Layar QR</strong> agar absensi tetap mendapat toleransi. AT tetap berstatus <strong>tidak hadir</strong> sampai AT sendiri login melalui aplikasi asisten lalu <strong>scan QR</strong> untuk tercatat hadir dan mengambil alih kendali.
              </p>
            </div>
          )}

          {(() => {
            const candidates = atStatus?.atCandidates ?? [];
            const query = atSearchQuery.trim().toLowerCase();
            const filtered = query
              ? candidates.filter((c) => c.name.toLowerCase().includes(query))
              : candidates;
            const scheduledList = filtered.filter((c) => c.isScheduledToday);
            const unscheduledList = filtered.filter((c) => !c.isScheduledToday);

            const renderOption = (c: AtCandidate) => {
              const selected = atSelectedCandidate?.memberId === c.memberId;
              return (
                <button
                  key={c.memberId}
                  type="button"
                  onClick={() => {
                    setAtSelectedCandidate(c);
                    setAtHolderInput(c.name);
                    setAtModalError(null);
                    setAtDropdownOpen(false);
                    setAtSearchQuery('');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--color-accent)]/15 text-[var(--color-text)]'
                      : 'hover:bg-[var(--color-surface-muted)] text-[var(--color-text)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{c.name}</p>
                    <p
                      className={`text-[11px] ${
                        c.isScheduledToday
                          ? 'text-[var(--color-success)]'
                          : 'text-[var(--color-text-subtle)]'
                      }`}
                    >
                      {c.isScheduledToday
                        ? c.shiftNumbersToday.length > 0
                          ? `Terjadwal hari ini • Shift ${c.shiftNumbersToday.join(', ')}`
                          : 'Terjadwal hari ini'
                        : 'Tidak terjadwal hari ini'}
                    </p>
                  </div>
                  {selected && (
                    <Check className="w-4 h-4 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
                  )}
                </button>
              );
            };

            if (candidates.length === 0) {
              return (
                <Input
                  label="Nama Pemegang Akun AT Hari Ini"
                  value={atHolderInput}
                  onChange={(e) => {
                    setAtHolderInput(e.target.value);
                    setAtSelectedCandidate(null);
                    setAtModalError(null);
                  }}
                  placeholder="Contoh: Budi Santoso"
                  autoComplete="name"
                  autoFocus
                  error={atModalError || undefined}
                  required
                />
              );
            }

            return (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[var(--color-text)]">
                  Pilih Asisten Tetap (AT)
                </label>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setAtDropdownOpen((v) => !v)}
                    aria-expanded={atDropdownOpen}
                    className={`w-full h-11 px-3.5 rounded-[var(--radius-md)] border bg-[var(--color-bg)] flex items-center justify-between gap-2 text-left text-sm transition-colors cursor-pointer ${
                      atModalError
                        ? 'border-[var(--color-danger)]'
                        : atDropdownOpen
                          ? 'border-[var(--color-accent)] ring-2 ring-[var(--color-accent)]/20'
                          : 'border-[var(--color-border-strong)] hover:border-[var(--color-text-muted)]'
                    }`}
                  >
                    <span
                      className={
                        atSelectedCandidate
                          ? 'text-[var(--color-text)] font-medium truncate'
                          : 'text-[var(--color-text-subtle)] truncate'
                      }
                    >
                      {atSelectedCandidate
                        ? atSelectedCandidate.name
                        : 'Cari & pilih nama asisten AT...'}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-[var(--color-text-muted)] transition-transform ${
                        atDropdownOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {atDropdownOpen && (
                    <div className="mt-1.5 rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] shadow-lg overflow-hidden">
                      <div className="p-2 border-b border-[var(--color-border)] flex items-center gap-2">
                        <Search className="w-4 h-4 text-[var(--color-text-subtle)] shrink-0" aria-hidden="true" />
                        <input
                          type="text"
                          value={atSearchQuery}
                          onChange={(e) => setAtSearchQuery(e.target.value)}
                          placeholder="Cari nama asisten AT..."
                          autoFocus
                          className="w-full bg-transparent text-sm text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)] focus:outline-none"
                        />
                        {atSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setAtSearchQuery('')}
                            aria-label="Hapus pencarian"
                            className="p-0.5 text-[var(--color-text-subtle)] hover:text-[var(--color-text)] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div className="max-h-56 overflow-y-auto p-1.5 space-y-1">
                        {scheduledList.length > 0 && (
                          <div className="space-y-0.5">
                            <p className="px-3 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-success)]">
                              Terjadwal Hari Ini
                            </p>
                            {scheduledList.map(renderOption)}
                          </div>
                        )}
                        {unscheduledList.length > 0 && (
                          <div className={`space-y-0.5 ${scheduledList.length > 0 ? 'pt-1.5 border-t border-[var(--color-border)]' : ''}`}>
                            <p className="px-3 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)]">
                              Tidak Terjadwal Hari Ini
                            </p>
                            {unscheduledList.map(renderOption)}
                          </div>
                        )}
                        {filtered.length === 0 && (
                          <p className="px-3 py-4 text-center text-xs text-[var(--color-text-muted)]">
                            Asisten AT tidak ditemukan.
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {atSelectedCandidate && !atSelectedCandidate.isScheduledToday && (
                  <p className="flex items-start gap-1.5 text-[11px] text-amber-500 pt-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Tidak ada di jadwal hari ini. Saat disimpan, kamu akan diminta konfirmasi dan absensi tidak tercatat.
                    </span>
                  </p>
                )}
                {atModalError && (
                  <p className="text-xs text-[var(--color-danger)]">{atModalError}</p>
                )}
              </div>
            );
          })()}

          {!(atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday) && (
            <div
              className={`rounded-[var(--radius-md)] border px-3 py-2 flex items-center justify-between gap-2 text-[11px] ${
                atLocationState === 'ready'
                  ? 'border-[var(--color-success)]/35 bg-[var(--color-success)]/10 text-[var(--color-success)]'
                  : atLocationState === 'denied'
                    ? 'border-[var(--color-warning)]/40 bg-[var(--color-warning-bg)] text-[var(--color-warning)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface)]/70 text-[var(--color-text-muted)]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {atLocationState === 'requesting' ? (
                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  {atLocationState === 'ready' && atLocation
                    ? `Lokasi tercatat${atLocation.accuracy !== null ? ` (±${atLocation.accuracy} m)` : ''}`
                    : atLocationState === 'requesting'
                      ? 'Meminta izin akses lokasi untuk log absensi AT...'
                      : atLocationState === 'denied'
                        ? 'Izin lokasi ditolak. Aktifkan di browser agar tercatat di Log.'
                        : atLocationState === 'unsupported'
                          ? 'Perangkat tidak mendukung akses lokasi.'
                          : 'Lokasi akan dicatat saat menyimpan absensi AT.'}
                </span>
              </div>
              {atLocationState !== 'ready' &&
                atLocationState !== 'requesting' &&
                atLocationState !== 'unsupported' && (
                  <button
                    type="button"
                    onClick={() => void requestAtLocationFix(7000)}
                    className="shrink-0 font-semibold underline cursor-pointer hover:opacity-80"
                  >
                    Izinkan
                  </button>
                )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--color-border)]">
            {atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday && (
              <Button
                type="button"
                variant="outline"
                size="md"
                loading={atSubmitting}
                loadingLabel="Membuka..."
                onClick={() =>
                  void submitAtHolder({
                    holderName: 'Mode Kompensasi (AT Belum Hadir)',
                    memberId: null,
                    compensationMode: true,
                  })
                }
              >
                Buka Mode Kompensasi (AT Belum Hadir)
              </Button>
            )}
            <Button type="submit" size="md" loading={atSubmitting} loadingLabel="Menyimpan...">
              {atStatus?.isPastLateThreshold && !atStatus?.atSelfScannedToday
                ? 'Simpan & Aktifkan Kompensasi'
                : 'Simpan AT Hari Ini'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirmation Modal when selecting an AT who is NOT scheduled today */}
      <Modal
        open={Boolean(atConfirmUnscheduled)}
        variant="warning"
        mode="dialog"
        onClose={() => {
          if (!atSubmitting) setAtConfirmUnscheduled(null);
        }}
        title={`Yakin ingin memilih ${atConfirmUnscheduled?.holderName ?? ''}?`}
        description="Padahal asisten ini tidak ada di jadwal hari ini. Jika tetap dipilih, namanya hanya dicatat pada Log kendali admin dan tidak ditandai hadir di absensi."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={atSubmitting}
              onClick={() => setAtConfirmUnscheduled(null)}
            >
              Batal
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={atSubmitting}
              loadingLabel="Menyimpan..."
              onClick={() => {
                if (!atConfirmUnscheduled) return;
                void submitAtHolder({
                  holderName: atConfirmUnscheduled.holderName,
                  memberId: atConfirmUnscheduled.memberId,
                  confirmedUnscheduled: true,
                });
              }}
            >
              Ya, Tetap Pilih
            </Button>
          </>
        }
      >
        <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
          Pastikan memang <strong>{atConfirmUnscheduled?.holderName}</strong> yang menggantikan kendali admin hari ini.
        </p>
      </Modal>

      {/* Mandatory initial admin credential update modal */}
      <Modal
        open={Boolean(adminUser?.mustChangeCredentials)}
        variant="warning"
        mode="dialog"
        onClose={() => {
          // Non-dismissible until default admin changes username & password
        }}
        title="Perbarui Akun Admin Awal"
        description="Demi keamanan, ganti username dan password akun admin bawaan terlebih dahulu."
        footer={
          <Button
            size="sm"
            type="submit"
            form="initial-admin-credentials-form"
            loading={savingCreds}
            loadingLabel="Menyimpan..."
          >
            <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Simpan &amp; Lanjutkan
          </Button>
        }
      >
        <form
          id="initial-admin-credentials-form"
          onSubmit={(e) => void handleUpdateInitialAdminCredentials(e)}
          className="space-y-3.5 text-left"
        >
          <Input
            label="Username Baru"
            value={credNewUsername}
            onChange={(e) => setCredNewUsername(e.target.value)}
            placeholder="Contoh: koordinator_lab"
            autoComplete="username"
            autoFocus
            required
          />
          <Input
            label="Password Baru"
            type={showCredPassword ? 'text' : 'password'}
            value={credNewPassword}
            onChange={(e) => setCredNewPassword(e.target.value)}
            placeholder="Minimal 8 karakter"
            autoComplete="new-password"
            error={credError || undefined}
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowCredPassword((v) => !v)}
                aria-label={showCredPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
              >
                {showCredPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            }
          />
        </form>
      </Modal>

      <AdminTourOverlay
        open={tourOpen}
        skipIntro={tourCompleted || Boolean(tourDeepLink.section)}
        initialSection={tourDeepLink.section}
        initialSlide={tourDeepLink.slide ?? 0}
        activePage={safeActivePage}
        onNavigate={handleTourNavigate}
        onFinish={() => {
          setTourDeepLink({});
          markTourFinished();
          setActivePage('dashboard');
          pushToast({
            type: 'success',
            title: 'Panduan selesai!',
            message: 'Klik ikon buku di sebelah tombol tema kapan saja untuk mengulang panduan.',
          });
        }}
        onSkip={() => {
          setTourDeepLink({});
          markTourFinished();
          pushToast({
            type: 'info',
            title: 'Panduan dilewati',
            message: 'Anda bisa membukanya lagi lewat ikon panduan di sebelah tombol tema.',
          });
        }}
      />

      {!isOnline && !offlineModeAccepted && (
        <OfflineChoiceOverlay
          checking={offlineRetrying}
          onRetry={handleRetryOnline}
          onEnterOfflineMode={() => {
            setOfflineModeAccepted(true);
            pushToast({
              type: 'info',
              title: 'Mode Offline aktif',
              message: 'Menampilkan UI dan data cache yang tersedia di perangkat Anda.',
            });
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <ThemeProvider>
        <ErrorBoundary onReset={() => window.location.reload()}>
          <AppShell />
        </ErrorBoundary>
      </ThemeProvider>
    </ToastProvider>
  );
}
