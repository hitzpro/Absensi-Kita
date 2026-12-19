import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const RECOVERY_KEY = 'oa_chunk_recovery_ts';

function triggerSafeRecoveryReload(): void {
  try {
    const last = Number(window.sessionStorage.getItem(RECOVERY_KEY) || '0');
    const now = Date.now();
    if (now - last < 15_000) return;
    window.sessionStorage.setItem(RECOVERY_KEY, String(now));
  } catch {
    // ignore storage errors
  }
  window.location.reload();
}

if (typeof window !== 'undefined') {
  // Recover automatically if a stale chunk fails to load after a new deployment or idle tab wake-up
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    triggerSafeRecoveryReload();
  });

  window.addEventListener(
    'error',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
        triggerSafeRecoveryReload();
      }
    },
    true
  );

  // If browser restores a stale page from bfcache after idle with an empty root, reload cleanly
  window.addEventListener('pageshow', (event) => {
    const root = document.getElementById('root');
    if (event.persisted && (!root || root.childElementCount === 0)) {
      triggerSafeRecoveryReload();
    }
  });

  if ('serviceWorker' in navigator) {
    let swRegistration: ServiceWorkerRegistration | undefined;
    const updateSW = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        swRegistration = registration;
      },
      onNeedRefresh() {
        void updateSW(true);
      },
    });

    // Check for fresh SW/assets whenever user returns to an idle tab
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && swRegistration) {
        void swRegistration.update().catch(() => {});
      }
    });
  }
}

createRoot(document.getElementById('root')!).render(<App />);
