import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

/* ── Shared real-time connectivity store (events + API error hooks + lightweight heartbeat) ── */
type ConnectivityListener = (online: boolean) => void;

const listeners = new Set<ConnectivityListener>();
let currentOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
let activeProbePromise: Promise<boolean> | null = null;
let heartbeatTimer: number | null = null;
let windowEventsBound = false;

function setOnlineState(next: boolean): void {
  if (currentOnline === next) return;
  currentOnline = next;
  listeners.forEach((fn) => fn(next));
}

/**
 * Called by API helpers whenever a real HTTP request succeeds or fails with a network error.
 * Immediately updates every subscribed component across the app.
 */
export function reportNetworkStatus(online: boolean): void {
  if (online) {
    setOnlineState(true);
    return;
  }
  setOnlineState(false);
}

/**
 * Performs an active, cache-bypassed liveness probe against `/api/v1/health/live`
 * so offline detection works reliably even when `navigator.onLine` stays `true`.
 */
export async function checkConnectivityNow(timeoutMs = 2800): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setOnlineState(false);
    return false;
  }
  if (activeProbePromise) return activeProbePromise;

  activeProbePromise = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`/api/v1/health/live?_t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'OpenAttendance',
        },
        signal: controller.signal,
      });
      // Any HTTP response means the network path to the server is reachable.
      const reachable = res.status > 0;
      setOnlineState(reachable);
      return reachable;
    } catch {
      setOnlineState(false);
      return false;
    } finally {
      window.clearTimeout(timer);
      activeProbePromise = null;
    }
  })();

  return activeProbePromise;
}

function handleBrowserOnline() {
  // Confirm with a real probe before announcing recovery
  void checkConnectivityNow(2500);
}

function handleBrowserOffline() {
  setOnlineState(false);
}

function handleVisibilityOrFocus() {
  if (document.visibilityState === 'visible') {
    void checkConnectivityNow(2500);
  }
}

function startSharedMonitor() {
  if (typeof window === 'undefined') return;
  if (!windowEventsBound) {
    windowEventsBound = true;
    window.addEventListener('online', handleBrowserOnline);
    window.addEventListener('offline', handleBrowserOffline);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  }
  if (heartbeatTimer === null) {
    // Active probe every 3.5s while online (and every 8s while offline) so idle tabs still detect disconnects promptly
    const schedule = () => {
      const delay = currentOnline ? 3500 : 8000;
      heartbeatTimer = window.setTimeout(async () => {
        if (listeners.size === 0) {
          heartbeatTimer = null;
          return;
        }
        if (document.visibilityState === 'visible') {
          await checkConnectivityNow(2600);
        }
        schedule();
      }, delay);
    };
    schedule();
  }
}

function stopSharedMonitorIfIdle() {
  if (typeof window === 'undefined' || listeners.size > 0) return;
  if (heartbeatTimer !== null) {
    window.clearTimeout(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (windowEventsBound) {
    windowEventsBound = false;
    window.removeEventListener('online', handleBrowserOnline);
    window.removeEventListener('offline', handleBrowserOffline);
    window.removeEventListener('focus', handleVisibilityOrFocus);
    document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
  }
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() => currentOnline);

  useEffect(() => {
    listeners.add(setIsOnline);
    setIsOnline(currentOnline);
    startSharedMonitor();

    return () => {
      listeners.delete(setIsOnline);
      stopSharedMonitorIfIdle();
    };
  }, []);

  return isOnline;
}
