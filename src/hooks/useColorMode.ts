import { useCallback, useEffect, useState } from 'react';

type DayPeriod = 'day' | 'night';

interface StoredColorModeOverride {
  mode: 'light' | 'dark';
  period: DayPeriod;
}

const STORAGE_KEY = 'oa_color_mode_override';

function getCurrentDayPeriod(date = new Date()): DayPeriod {
  const hour = date.getHours();
  // Auto light mode: 06:00–17:59, Auto dark mode: 18:00–05:59
  return hour >= 6 && hour < 18 ? 'day' : 'night';
}

function getAutoDarkMode(date = new Date()): boolean {
  return getCurrentDayPeriod(date) === 'night';
}

function readOverrideForPeriod(currentPeriod: DayPeriod): 'light' | 'dark' | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredColorModeOverride>;
    if (
      (parsed.mode === 'light' || parsed.mode === 'dark') &&
      parsed.period === currentPeriod
    ) {
      return parsed.mode;
    }
    // Period crossed (e.g. passed 06:00 or 18:00) -> resume automatic schedule
    window.localStorage.removeItem(STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

export function resolveInitialIsDark(): boolean {
  const period = getCurrentDayPeriod();
  const override = readOverrideForPeriod(period);
  if (override === 'dark') return true;
  if (override === 'light') return false;
  return period === 'night';
}

export function useColorMode() {
  const [isDark, setIsDark] = useState<boolean>(() => resolveInitialIsDark());

  // Apply .dark class to <html> immediately whenever isDark changes
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Periodically check local time so automatic 06:00 / 18:00 switch fires cleanly
  useEffect(() => {
    const syncWithSchedule = () => {
      const period = getCurrentDayPeriod();
      const override = readOverrideForPeriod(period);
      if (override === 'dark') {
        setIsDark(true);
      } else if (override === 'light') {
        setIsDark(false);
      } else {
        setIsDark(getAutoDarkMode());
      }
    };

    syncWithSchedule();
    const timer = window.setInterval(syncWithSchedule, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const toggleColorMode = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      const period = getCurrentDayPeriod();
      const autoDark = period === 'night';
      try {
        if (next === autoDark) {
          // Matches automatic schedule again -> remove override cleanly
          window.localStorage.removeItem(STORAGE_KEY);
        } else {
          const payload: StoredColorModeOverride = {
            mode: next ? 'dark' : 'light',
            period,
          };
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        }
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  return { isDark, toggleColorMode };
}
