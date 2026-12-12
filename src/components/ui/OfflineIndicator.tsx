import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--color-warning)] bg-[var(--color-warning-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] shadow-sm"
    >
      <WifiOff className="w-3.5 h-3.5 text-[var(--color-warning)] shrink-0" aria-hidden="true" />
      <span>Sedang offline — data tersimpan sementara digunakan.</span>
    </div>
  );
}
