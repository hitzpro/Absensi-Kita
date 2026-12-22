import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../components/ui/Toast';

/**
 * Prevents spamming Segarkan / Reload buttons so skeletons and API calls are rate-limited.
 */
export function useRefreshCooldown(cooldownMs = 4000) {
  const { pushToast } = useToast();
  const lastRefreshRef = useRef<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  useEffect(() => {
    if (remainingSeconds <= 0) return;
    const id = window.setInterval(() => {
      const leftMs = cooldownMs - (Date.now() - lastRefreshRef.current);
      if (leftMs <= 0) {
        setRemainingSeconds(0);
      } else {
        setRemainingSeconds(Math.ceil(leftMs / 1000));
      }
    }, 300);
    return () => window.clearInterval(id);
  }, [cooldownMs, remainingSeconds]);

  const tryRefresh = useCallback(
    (action: () => void | Promise<void>) => {
      const elapsed = Date.now() - lastRefreshRef.current;
      if (lastRefreshRef.current > 0 && elapsed < cooldownMs) {
        const waitSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
        setRemainingSeconds(waitSec);
        pushToast({
          type: 'warning',
          title: 'Tunggu sebentar',
          message: `Anda baru saja menyegarkan data. Coba lagi dalam ${waitSec} detik.`,
        });
        return false;
      }
      lastRefreshRef.current = Date.now();
      setRemainingSeconds(Math.ceil(cooldownMs / 1000));
      void action();
      return true;
    },
    [cooldownMs, pushToast]
  );

  return {
    tryRefresh,
    isCoolingDown: remainingSeconds > 0,
    remainingSeconds,
  };
}
