import { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from './Button';
import { StoryIllustration } from './StoryIllustration';

/**
 * Full-screen offline decision gate displayed when no internet connection is detected
 * and the user has not yet chosen to browse in Offline Mode.
 */
export function OfflineChoiceOverlay({
  checking,
  onRetry,
  onEnterOfflineMode,
}: {
  checking: boolean;
  onRetry: () => void;
  onEnterOfflineMode: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Koneksi internet terputus"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-[var(--color-bg)]/95 backdrop-blur-sm p-6"
    >
      <div className="oa-smart-pop w-full max-w-md rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-7 sm:p-8 text-center shadow-2xl space-y-5">
        <div className="flex justify-center">
          <StoryIllustration variant="offline" className="w-52" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-bold tracking-tight text-[var(--color-text)]">
            Tidak Ada Koneksi Internet
          </h2>
          <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
            Perangkat Anda sedang tidak terhubung ke internet. Anda dapat mencoba menyambung ulang
            atau melanjutkan dalam <strong>Mode Offline</strong> menggunakan data cache yang tersedia.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-2">
          <Button
            variant="outline"
            size="md"
            onClick={onEnterOfflineMode}
            className="w-full sm:w-auto"
          >
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            Mode Offline
          </Button>
          <Button
            size="md"
            loading={checking}
            loadingLabel="Memeriksa..."
            onClick={onRetry}
            className="w-full sm:w-auto"
          >
            <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
            Coba Lagi
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Animated persistent banner rendered directly below the app header while browsing
 * in Offline Mode. Slides in from top -> bottom when active and reverses upward when online.
 */
export function OfflineModeBanner({
  visible,
  retrying,
  onRetryOnline,
}: {
  visible: boolean;
  retrying: boolean;
  onRetryOnline: () => void;
}) {
  const [rendered, setRendered] = useState(visible);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    setClosing(true);
    const id = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, 260);
    return () => window.clearTimeout(id);
  }, [visible, rendered]);

  if (!rendered) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`shrink-0 overflow-hidden border-b border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] ${
        closing ? 'oa-offline-banner-out' : 'oa-offline-banner-in'
      }`}
    >
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <WifiOff className="w-4 h-4 shrink-0 text-[var(--color-warning)]" aria-hidden="true" />
          <p className="text-xs sm:text-sm font-semibold truncate">
            Kamu sekarang berada di mode offline
          </p>
        </div>

        <button
          type="button"
          onClick={onRetryOnline}
          disabled={retrying}
          title="Coba muat ulang koneksi online"
          aria-label="Coba muat online"
          className="oa-press inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[var(--radius-sm)] border border-[var(--color-warning-border)] bg-[var(--color-bg)]/85 text-[11px] font-semibold text-[var(--color-text)] hover:bg-[var(--color-bg)] transition-colors cursor-pointer shrink-0 disabled:opacity-60"
        >
          {retrying ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--color-success)] shrink-0 oa-check-pop" aria-hidden="true" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{retrying ? 'Memuat...' : 'Coba Muat Online'}</span>
        </button>
      </div>
    </div>
  );
}
