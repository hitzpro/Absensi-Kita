import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CalendarClock,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  Eye,
  EyeOff,
  FileBarChart2,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Palette,
  Save,
  Settings,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Button } from './components/ui/Button';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Input } from './components/ui/Input';
import { LiveClock } from './components/ui/LiveClock';
import { Modal } from './components/ui/Modal';
import { ToastProvider, useToast } from './components/ui/Toast';
import { readLocalAslabMode, writeLocalAslabMode } from './config/aslabConfig';
import {
  DEFAULT_SCHEDULE_SOP_CONFIG,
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
import { ErrorPage } from './pages/ErrorPages';
import { FullScreenThemeEditor } from './pages/FullScreenThemeEditor';
import { LoginPage, type AdminUser } from './pages/LoginPage';
import { AdminRequestsPage } from './pages/AdminRequestsPage';
import { ScheduleSopPage } from './pages/ScheduleSopPage';
import { ThemeEditorPage } from './pages/ThemeEditorPage';
import { UserPortalConfigPage } from './pages/UserPortalConfigPage';
import { UserPortalWireframe } from './pages/UserPortalWireframe';
import { apiRequest, ApiError, setSessionToken, setUserSessionToken } from './services/api';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import type { AdminPageId, SidebarItemConfig } from './theme/themeConfig';
import { getOrCreateDeviceId } from './utils/deviceId';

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
  { title: 'Menu Aslab', ids: ['dashboard', 'kiosk', 'assign'] },
];

const ASLAB_SIDEBAR_ITEMS: SidebarItemConfig[] = [
  { id: 'dashboard', label: 'Dashboard', visible: true },
  { id: 'kiosk', label: 'Layar Kiosk', visible: true },
  { id: 'assign', label: 'Assign', visible: true },
];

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
        title="Logout"
        aria-label="Logout"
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
  const { draftTheme, editorSession } = useTheme();

  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [authChecked, setAuthChecked] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(true);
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

  const [aslabMode, setAslabMode] = useState<boolean>(() => readLocalAslabMode());
  const [activePage, setActivePage] = useState<AdminPageId>('dashboard');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries([...STANDARD_MENU_GROUPS, ...ASLAB_MENU_GROUPS].map((g) => [g.title, true]))
  );
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [pendingScanShortcut, setPendingScanShortcut] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('action') === 'scan'
  );

  // Forced credential change modal state for default initial admin
  const [credNewUsername, setCredNewUsername] = useState('');
  const [credNewPassword, setCredNewPassword] = useState('');
  const [showCredPassword, setShowCredPassword] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);
  const [credError, setCredError] = useState<string | null>(null);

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
    setAslabMode(enabled);
    writeLocalAslabMode(enabled);
    if (enabled) {
      setActivePage((prev) =>
        prev === 'dashboard' || prev === 'kiosk' || prev === 'assign' ? prev : 'dashboard'
      );
    }
    void apiRequest('/aslab/mode', {
      method: 'PUT',
      authScope: 'none',
      body: { enabled },
    }).catch(() => {});
  }, []);

  const refreshPendingRequestsCount = useCallback(async () => {
    try {
      const res = await apiRequest<{ pendingCount: number }>('/requests/pending-count');
      setPendingRequestsCount(res.data.pendingCount);
    } catch {
      // ignore if session expired
    }
  }, []);

  useEffect(() => {
    let active = true;
    const currentDeviceId = getOrCreateDeviceId();
    const initialPath = window.location.pathname || '/';
    const initialActionScan =
      new URLSearchParams(window.location.search).get('action') === 'scan';

    Promise.allSettled([
      apiRequest<{
        needsSetup: boolean;
        authenticated: boolean;
        token?: string | null;
        admin: AdminUser | null;
      }>(`/auth/status?deviceId=${encodeURIComponent(currentDeviceId)}`),
      apiRequest<{ config: Partial<UserPortalConfig> | null }>('/user-portal'),
      apiRequest<{ config: Partial<ScheduleSopConfig> | null }>('/schedule-sop'),
      apiRequest<{ authenticated: boolean; token: string | null }>(
        `/user/session?deviceId=${encodeURIComponent(currentDeviceId)}`,
        { authScope: 'none' }
      ),
      apiRequest<{ enabled: boolean }>('/aslab/mode', { authScope: 'none' }),
    ])
      .then(([authResult, portalResult, scheduleResult, userSessionResult, aslabResult]) => {
        if (!active) return;
        let hasAdmin = false;
        if (authResult.status === 'fulfilled') {
          setNeedsSetup(authResult.value.data.needsSetup);
          hasAdmin = authResult.value.data.authenticated;
          if (hasAdmin && authResult.value.data.token) {
            setSessionToken(authResult.value.data.token);
          }
          setAdminUser(hasAdmin ? authResult.value.data.admin : null);
        }
        if (portalResult.status === 'fulfilled') {
          setUserPortalConfig(mergeUserPortalConfig(portalResult.value.data.config));
        }
        if (scheduleResult.status === 'fulfilled') {
          setScheduleSopConfig(mergeScheduleSopConfig(scheduleResult.value.data.config));
        }
        if (aslabResult.status === 'fulfilled') {
          setAslabMode(aslabResult.value.data.enabled);
          writeLocalAslabMode(aslabResult.value.data.enabled);
        }
        if (
          userSessionResult.status === 'fulfilled' &&
          userSessionResult.value.data.authenticated &&
          userSessionResult.value.data.token
        ) {
          setUserSessionToken(userSessionResult.value.data.token);
          if (!hasAdmin || initialPath.startsWith('/portal') || initialActionScan) {
            setUserPortalView('user-session');
          }
        }
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!adminUser) {
      setPendingRequestsCount(0);
      return;
    }
    void refreshPendingRequestsCount();
  }, [adminUser, activePage, refreshPendingRequestsCount]);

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
      setSessionToken(null);
      setUserSessionToken(null);
      setAdminUser(null);
      setUserPortalView(null);
      setActivePage('dashboard');
      apiRequest<{ config: Partial<UserPortalConfig> | null }>('/user-portal')
        .then((res) => setUserPortalConfig(mergeUserPortalConfig(res.data.config)))
        .catch(() => {});
      apiRequest<{ config: Partial<ScheduleSopConfig> | null }>('/schedule-sop')
        .then((res) => setScheduleSopConfig(mergeScheduleSopConfig(res.data.config)))
        .catch(() => {});
      pushToast({ type: 'info', title: 'Sesi admin ditutup.' });
    }
  }, [pushToast]);

  const navigateHome = () => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
      setPathname('/');
    }
  };

  const isPortalRoute = pathname === '/portal' || pathname === '/portal/';
  const isKnownRoute = pathname === '/' || pathname === '' || isPortalRoute;
  if (!isKnownRoute) {
    return <ErrorPage code={404} onBackHome={navigateHome} />;
  }

  if (!authChecked) {
    return <div className="min-h-screen bg-[var(--color-surface)]" />;
  }

  if (userPortalView !== null) {
    return (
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
            setUserSessionToken(null);
            void apiRequest('/user/logout', { method: 'POST', authScope: 'none' }).catch(
              () => {}
            );
          }
          setUserPortalView(null);
        }}
      />
    );
  }

  if (!adminUser) {
    return (
      <LoginPage
        needsSetup={needsSetup}
        portalProfileType={userPortalConfig.profileType}
        aslabMode={aslabMode}
        onAslabModeChange={handleAslabModeChange}
        initialMode={isPortalRoute ? 'user' : 'admin'}
        onModeSwitch={(mode) => {
          const targetPath = mode === 'user' ? '/portal' : '/';
          if (window.location.pathname !== targetPath) {
            window.history.pushState({}, '', targetPath);
            setPathname(targetPath);
          }
        }}
        onSuccess={(admin) => {
          setNeedsSetup(false);
          setAdminUser(admin);
          if (aslabMode) {
            setActivePage('dashboard');
          }
          if (window.location.pathname !== '/') {
            window.history.pushState({}, '', '/');
            setPathname('/');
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
    return <FullScreenThemeEditor />;
  }

  const activeMenuGroups = aslabMode ? ASLAB_MENU_GROUPS : STANDARD_MENU_GROUPS;
  const visibleItems = aslabMode
    ? ASLAB_SIDEBAR_ITEMS
    : draftTheme.sidebarItems.filter((item) => item.visible || item.id === 'theme');
  const itemById = new Map(visibleItems.map((item) => [item.id, item]));
  const safeActivePage: AdminPageId = aslabMode
    ? activePage === 'dashboard' || activePage === 'kiosk' || activePage === 'assign'
      ? activePage
      : 'dashboard'
    : activePage;

  const isSidebarMode = aslabMode ? true : draftTheme.navMode === 'sidebar';
  const isCapsuleTop =
    !aslabMode && draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'top';
  const isCapsuleBottom =
    !aslabMode && draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'bottom';

  const selectPage = (page: AdminPageId) => {
    setActivePage(page);
    setMobileSidebarOpen(false);
  };

  return (
    <div className="min-h-screen bg-[var(--color-surface)] text-[var(--color-text)]">
      {/* FIXED LEFT SIDEBAR */}
      {isSidebarMode && (
        <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-64 z-30 flex-col justify-between bg-[var(--color-bg)] border-r border-[var(--color-border)] p-4 overflow-y-auto">
          <div className="space-y-4">
            <nav className="space-y-3" aria-label="Navigasi Panel Admin">
              {activeMenuGroups.map((group, groupIdx) => {
                const groupItems = group.ids
                  .map((id) => itemById.get(id))
                  .filter((x): x is SidebarItemConfig => Boolean(x));

                if (groupItems.length === 0) return null;

                const isExpanded = expandedGroups[group.title] ?? true;

                return (
                  <div
                    key={group.title}
                    className={groupIdx > 0 ? 'pt-3 border-t border-[var(--color-border)]' : ''}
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
                      className="w-full flex items-center justify-between gap-2 px-3 py-1.5 mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)] hover:text-[var(--color-text)] rounded-[var(--radius-sm)] transition-colors cursor-pointer"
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
                      <div className="space-y-1">
                        {groupItems.map((item) => {
                          const Icon = NAV_ICONS[item.id] || LayoutDashboard;
                          const active = safeActivePage === item.id;
                          const showDot = item.id === 'requests' && pendingRequestsCount > 0;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => selectPage(item.id)}
                              className={`w-full flex flex-row items-center justify-between gap-2 px-3 py-2 text-sm rounded-[var(--radius-md)] transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-medium'
                                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                              }`}
                            >
                              <span className="flex items-center gap-3 min-w-0">
                                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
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

          <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
            <div className="px-3 text-xs text-[var(--color-text-subtle)]">
              {adminUser.username}
            </div>
            <button
              type="button"
              onClick={() => void executeLogout()}
              className="w-full flex flex-row items-center gap-3 px-3 py-2 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] rounded-[var(--radius-md)] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </aside>
      )}

      {/* MOBILE SLIDE-OVER SIDEBAR DRAWER (when navMode === 'sidebar') */}
      {isSidebarMode && mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[82vw] h-full flex flex-col justify-between bg-[var(--color-bg)] border-r border-[var(--color-border)] p-4 overflow-y-auto shadow-2xl">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border)]">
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

              <nav className="space-y-3" aria-label="Navigasi Panel Admin Mobile">
                {activeMenuGroups.map((group, groupIdx) => {
                  const groupItems = group.ids
                    .map((id) => itemById.get(id))
                    .filter((x): x is SidebarItemConfig => Boolean(x));

                  if (groupItems.length === 0) return null;

                  const isExpanded = expandedGroups[group.title] ?? true;

                  return (
                    <div
                      key={group.title}
                      className={groupIdx > 0 ? 'pt-3 border-t border-[var(--color-border)]' : ''}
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
                        className="w-full flex items-center justify-between gap-2 px-3 py-1.5 mb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-subtle)] hover:text-[var(--color-text)] rounded-[var(--radius-sm)] transition-colors cursor-pointer"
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
                        <div className="space-y-1">
                          {groupItems.map((item) => {
                            const Icon = NAV_ICONS[item.id] || LayoutDashboard;
                            const active = safeActivePage === item.id;
                            const showDot = item.id === 'requests' && pendingRequestsCount > 0;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => selectPage(item.id)}
                                className={`w-full flex flex-row items-center justify-between gap-2 px-3 py-2 text-sm rounded-[var(--radius-md)] transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-medium'
                                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                                }`}
                              >
                                <span className="flex items-center gap-3 min-w-0">
                                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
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

            <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
              <div className="px-3 text-xs text-[var(--color-text-subtle)]">
                {adminUser.username}
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  void executeLogout();
                }}
                className="w-full flex flex-row items-center gap-3 px-3 py-2 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] rounded-[var(--radius-md)] transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Logout</span>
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

      {/* Main Content Wrapper */}
      <div className={`min-h-screen flex flex-col ${isSidebarMode ? 'md:pl-64 print-main-wrapper' : ''}`}>
        {/* Top Navbar: Mobile Sidebar = Burger Left + Clock Right | Desktop = Clock */}
        <header className="sticky top-0 z-30 bg-[var(--color-bg)] border-b border-[var(--color-border)]">
          <div className="px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 shrink-0">
              {isSidebarMode && (
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  aria-label="Buka menu navigasi"
                  className="md:hidden w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                >
                  <Menu className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              {!isCapsuleTop && (
                <div className={isSidebarMode ? 'hidden md:block' : ''}>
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

            {/* Right: Clock on mobile sidebar mode or when capsule top is active */}
            <div className="flex items-center gap-3 shrink-0">
              {isCapsuleTop ? (
                <LiveClock compact />
              ) : (
                isSidebarMode && (
                  <div className="md:hidden">
                    <LiveClock compact />
                  </div>
                )
              )}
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

        <main
          className={`flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-7 ${
            isCapsuleBottom ? 'pb-24' : ''
          }`}
        >
          {safeActivePage === 'dashboard' ? (
            <DashboardWireframe />
          ) : safeActivePage === 'assign' ? (
            <AslabAssignPage />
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
            <SettingsWireframe />
          ) : (
            <KioskWireframe scheduleConfig={scheduleSopConfig} aslabMode={aslabMode} />
          )}
        </main>
      </div>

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
