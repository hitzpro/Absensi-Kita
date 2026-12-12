import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  CalendarRange,
  FileBarChart2,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Monitor,
  Palette,
  Settings,
  UserCheck,
  Users,
} from 'lucide-react';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { LiveClock } from './components/ui/LiveClock';
import { ToastProvider, useToast } from './components/ui/Toast';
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
import { ErrorPage, type ErrorCodeType } from './pages/ErrorPages';
import { FullScreenThemeEditor } from './pages/FullScreenThemeEditor';
import { LoginPage, type AdminUser } from './pages/LoginPage';
import { AdminRequestsPage } from './pages/AdminRequestsPage';
import { ScheduleSopPage } from './pages/ScheduleSopPage';
import { ThemeEditorPage } from './pages/ThemeEditorPage';
import { UserPortalConfigPage } from './pages/UserPortalConfigPage';
import { UserPortalWireframe } from './pages/UserPortalWireframe';
import { apiRequest, setSessionToken, setUserSessionToken } from './services/api';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import type { AdminPageId, SidebarItemConfig } from './theme/themeConfig';
import { getOrCreateDeviceId } from './utils/deviceId';

const NAV_ICONS: Record<AdminPageId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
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

const MENU_GROUPS: Array<{ title: string; ids: AdminPageId[] }> = [
  { title: 'Absensi Utama', ids: ['dashboard', 'members', 'logs', 'reports', 'requests'] },
  { title: 'Tampilan & Kiosk', ids: ['theme', 'user_portal', 'kiosk'] },
  { title: 'Sistem', ids: ['schedule_sop', 'settings'] },
];

function CapsuleDock({
  itemById,
  activePage,
  previewErrorCode,
  pendingRequestsCount,
  onSelect,
  onLogout,
  compact = false,
}: {
  itemById: Map<AdminPageId, SidebarItemConfig>;
  activePage: AdminPageId;
  previewErrorCode: ErrorCodeType | null;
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
      {MENU_GROUPS.map((group, groupIdx) => {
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
              const active = activePage === item.id && !previewErrorCode;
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
  const [publicKioskPreview, setPublicKioskPreview] = useState(false);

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

  const [activePage, setActivePage] = useState<AdminPageId>('dashboard');
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [previewErrorCode, setPreviewErrorCode] = useState<ErrorCodeType | null>(null);
  const [triggerCrash, setTriggerCrash] = useState(false);
  const [pendingScanShortcut, setPendingScanShortcut] = useState<boolean>(
    () => new URLSearchParams(window.location.search).get('action') === 'scan'
  );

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
      apiRequest<{ needsSetup: boolean; authenticated: boolean; admin: AdminUser | null }>(
        '/auth/status'
      ),
      apiRequest<{ config: Partial<UserPortalConfig> | null }>('/user-portal'),
      apiRequest<{ config: Partial<ScheduleSopConfig> | null }>('/schedule-sop'),
      apiRequest<{ authenticated: boolean; token: string | null }>(
        `/user/session?deviceId=${encodeURIComponent(currentDeviceId)}`,
        { authScope: 'none' }
      ),
    ])
      .then(([authResult, portalResult, scheduleResult, userSessionResult]) => {
        if (!active) return;
        let hasAdmin = false;
        if (authResult.status === 'fulfilled') {
          setNeedsSetup(authResult.value.data.needsSetup);
          hasAdmin = authResult.value.data.authenticated;
          setAdminUser(hasAdmin ? authResult.value.data.admin : null);
        }
        if (portalResult.status === 'fulfilled') {
          setUserPortalConfig(mergeUserPortalConfig(portalResult.value.data.config));
        }
        if (scheduleResult.status === 'fulfilled') {
          setScheduleSopConfig(mergeScheduleSopConfig(scheduleResult.value.data.config));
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
    setPreviewErrorCode(null);
    setTriggerCrash(false);
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
      setPathname('/');
    }
  };

  if (triggerCrash) {
    throw new Error('Simulasi crash runtime UI ditangkap oleh ErrorBoundary.');
  }

  const isPortalRoute = pathname === '/portal' || pathname === '/portal/';
  const isKnownRoute = pathname === '/' || pathname === '' || isPortalRoute;
  if (!isKnownRoute) {
    return <ErrorPage code={404} onBackHome={navigateHome} />;
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--color-surface)] text-sm text-[var(--color-text-muted)]">
        Memuat...
      </div>
    );
  }

  if (userPortalView !== null) {
    return (
      <UserPortalWireframe
        config={userPortalConfig}
        scheduleConfig={scheduleSopConfig}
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

  if (!adminUser && publicKioskPreview) {
    return (
      <div className="min-h-screen bg-[var(--color-surface)] text-[var(--color-text)] p-6">
        <div className="max-w-4xl mx-auto">
          <KioskWireframe
            scheduleConfig={scheduleSopConfig}
            onBackToAdmin={() => setPublicKioskPreview(false)}
          />
        </div>
      </div>
    );
  }

  if (!adminUser) {
    return (
      <LoginPage
        needsSetup={needsSetup}
        portalProfileType={userPortalConfig.profileType}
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
        onOpenKioskPreview={() => setPublicKioskPreview(true)}
      />
    );
  }

  if (editorSession) {
    return <FullScreenThemeEditor />;
  }

  const visibleItems = draftTheme.sidebarItems.filter(
    (item) => item.visible || item.id === 'theme'
  );
  const itemById = new Map(visibleItems.map((item) => [item.id, item]));

  const isSidebarMode = draftTheme.navMode === 'sidebar';
  const isCapsuleTop = draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'top';
  const isCapsuleBottom =
    draftTheme.navMode === 'capsule' && draftTheme.capsulePosition === 'bottom';

  const selectPage = (page: AdminPageId) => {
    setPreviewErrorCode(null);
    setActivePage(page);
  };

  return (
    <div className="min-h-screen bg-[var(--color-surface)] text-[var(--color-text)]">
      {/* FIXED LEFT SIDEBAR */}
      {isSidebarMode && (
        <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-64 z-30 flex-col justify-between bg-[var(--color-bg)] border-r border-[var(--color-border)] p-4 overflow-y-auto">
          <div className="space-y-5">
            <div className="flex items-center gap-3 px-2 py-1">
              {draftTheme.showOrgLogo && (
                <div className="w-8 h-8 flex items-center justify-center border border-[var(--color-border-strong)] rounded-[var(--radius-sm)] bg-[var(--color-surface)] font-mono text-xs font-bold shrink-0">
                  OA
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight truncate">{draftTheme.orgTitle}</p>
                {draftTheme.orgSubtitle && (
                  <p className="text-xs text-[var(--color-text-subtle)] truncate">
                    {draftTheme.orgSubtitle}
                  </p>
                )}
              </div>
            </div>

            <nav className="space-y-4" aria-label="Navigasi Panel Admin">
              {MENU_GROUPS.map((group, groupIdx) => {
                const groupItems = group.ids
                  .map((id) => itemById.get(id))
                  .filter((x): x is SidebarItemConfig => Boolean(x));

                if (groupItems.length === 0) return null;

                return (
                  <div
                    key={group.title}
                    className={groupIdx > 0 ? 'pt-4 border-t border-[var(--color-border)]' : ''}
                  >
                    <p className="px-3 mb-2 text-[11px] font-semibold text-[var(--color-text-subtle)]">
                      {group.title}
                    </p>
                    <div className="space-y-1">
                      {groupItems.map((item) => {
                        const Icon = NAV_ICONS[item.id] || LayoutDashboard;
                        const active = activePage === item.id && !previewErrorCode;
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

      {/* BOTTOM FLOATING CAPSULE (when capsulePosition === 'bottom') */}
      {isCapsuleBottom && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 max-w-full">
          <CapsuleDock
            itemById={itemById}
            activePage={activePage}
            previewErrorCode={previewErrorCode}
            pendingRequestsCount={pendingRequestsCount}
            onSelect={selectPage}
            onLogout={() => void executeLogout()}
          />
        </div>
      )}

      {/* Main Content Wrapper */}
      <div className={`min-h-screen flex flex-col ${isSidebarMode ? 'md:pl-64 print-main-wrapper' : ''}`}>
        {/* Top Navbar: Title Left | Upper Capsule Center (when capsulePosition === 'top') | Clock Right */}
        <header className="sticky top-0 z-30 bg-[var(--color-bg)] border-b border-[var(--color-border)]">
          <div className="px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            {/* Left: Brand Title */}
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              {draftTheme.showOrgLogo && (
                <div
                  className={`w-7 h-7 flex items-center justify-center border border-[var(--color-border-strong)] rounded-[var(--radius-sm)] font-mono text-[10px] font-bold shrink-0 ${
                    isSidebarMode ? 'md:hidden' : ''
                  }`}
                >
                  OA
                </div>
              )}
              <span
                className={`text-sm font-bold tracking-tight truncate ${
                  isSidebarMode ? 'md:hidden' : ''
                }`}
              >
                {draftTheme.orgTitle}
              </span>
              {isSidebarMode && (
                <span className="hidden md:inline text-xs font-medium text-[var(--color-text-muted)]">
                  {itemById.get(activePage)?.label || 'Dashboard'}
                </span>
              )}
            </div>

            {/* Center: Compact Upper Capsule Inline inside Navbar */}
            {isCapsuleTop && (
              <div className="hidden sm:flex items-center justify-center min-w-0">
                <CapsuleDock
                  compact
                  itemById={itemById}
                  activePage={activePage}
                  previewErrorCode={previewErrorCode}
                  pendingRequestsCount={pendingRequestsCount}
                  onSelect={selectPage}
                  onLogout={() => void executeLogout()}
                />
              </div>
            )}

            {/* Right: Clock */}
            <div className="flex items-center gap-3 shrink-0">
              <LiveClock compact />
            </div>
          </div>

          {/* Mobile Capsule Top fallback row */}
          {isCapsuleTop && (
            <div className="flex sm:hidden justify-center px-3 pb-2.5">
              <CapsuleDock
                compact
                itemById={itemById}
                activePage={activePage}
                previewErrorCode={previewErrorCode}
                pendingRequestsCount={pendingRequestsCount}
                onSelect={selectPage}
                onLogout={() => void executeLogout()}
              />
            </div>
          )}

          {/* Mobile horizontal navigation when in sidebar mode */}
          {isSidebarMode && (
            <div className="flex md:hidden items-center gap-1.5 px-4 pb-2.5 overflow-x-auto">
              {visibleItems.map((item) => {
                const showDot = item.id === 'requests' && pendingRequestsCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectPage(item.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-[var(--radius-sm)] whitespace-nowrap shrink-0 cursor-pointer ${
                      activePage === item.id
                        ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-medium'
                        : 'text-[var(--color-text-muted)] bg-[var(--color-surface)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {showDot && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-danger)] shrink-0" />
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => void executeLogout()}
                className="px-3 py-1.5 text-xs rounded-[var(--radius-sm)] text-[var(--color-danger)] bg-[var(--color-surface)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Logout
              </button>
            </div>
          )}
        </header>

        <main
          className={`flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-7 ${
            isCapsuleBottom ? 'pb-24' : ''
          }`}
        >
          {previewErrorCode ? (
            <ErrorPage
              code={previewErrorCode}
              onBackHome={() => setPreviewErrorCode(null)}
              onRetry={() => setPreviewErrorCode(null)}
            />
          ) : activePage === 'dashboard' ? (
            <DashboardWireframe />
          ) : activePage === 'members' ? (
            <MembersWireframe portalProfileType={userPortalConfig.profileType} />
          ) : activePage === 'logs' ? (
            <LogsWireframe />
          ) : activePage === 'reports' ? (
            <ReportsWireframe />
          ) : activePage === 'requests' ? (
            <AdminRequestsPage onPendingCountChange={setPendingRequestsCount} />
          ) : activePage === 'theme' ? (
            <ThemeEditorPage />
          ) : activePage === 'user_portal' ? (
            <UserPortalConfigPage
              config={userPortalConfig}
              saving={userPortalSaving}
              onChange={setUserPortalConfig}
              onSave={saveUserPortalConfig}
              onOpenPreview={() => setUserPortalView('admin-preview')}
            />
          ) : activePage === 'schedule_sop' ? (
            <ScheduleSopPage
              config={scheduleSopConfig}
              saving={scheduleSopSaving}
              onChange={setScheduleSopConfig}
              onSave={saveScheduleSopConfig}
              onPreviewClosedKiosk={() => selectPage('kiosk')}
            />
          ) : activePage === 'settings' ? (
            <SettingsWireframe
              onPreviewError={(code) => setPreviewErrorCode(code)}
              onTriggerCrash={() => setTriggerCrash(true)}
              onSettingsUpdated={(s) => {
                setScheduleSopConfig((prev) => ({
                  ...prev,
                  schedule: {
                    ...prev.schedule,
                    workStartTime: s.workStartTime,
                    closeTime: s.workEndTime,
                    lateToleranceMinutes: s.lateToleranceMinutes,
                  },
                }));
              }}
            />
          ) : (
            <KioskWireframe
              scheduleConfig={scheduleSopConfig}
              onBackToAdmin={() => selectPage('dashboard')}
            />
          )}
        </main>
      </div>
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
