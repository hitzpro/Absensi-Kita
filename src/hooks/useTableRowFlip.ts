import { useLayoutEffect, useRef } from 'react';

/**
 * Lightweight FLIP (First, Last, Invert, Play) hook for HTML table rows.
 * Smoothly glides rows to their new vertical positions whenever sorting
 * or filtering reorders the table (e.g. row 3 morphing up into row 1).
 */
export function useTableRowFlip<T extends string | number>(orderedKeys: T[]) {
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const prevTopsRef = useRef<Map<string, number>>(new Map());
  const hasMeasuredRef = useRef(false);
  const orderSignature = orderedKeys.join('|');

  useLayoutEffect(() => {
    const tbody = tbodyRef.current;
    if (!tbody) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const rows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));
    const nextTops = new Map<string, number>();

    const rootStyles = getComputedStyle(document.documentElement);
    const hoverBg = rootStyles.getPropertyValue('--color-surface-muted').trim() || 'var(--color-surface-muted)';
    const accentColor = rootStyles.getPropertyValue('--color-accent').trim() || 'var(--color-accent)';

    let moveIndex = 0;
    let newIndex = 0;

    for (const row of rows) {
      const key = row.dataset.rowKey;
      if (!key) continue;

      if (!prefersReduced && typeof row.getAnimations === 'function') {
        for (const anim of row.getAnimations()) {
          anim.cancel();
        }
      }

      const rect = row.getBoundingClientRect();
      nextTops.set(key, rect.top);

      if (prefersReduced || typeof row.animate !== 'function') continue;

      const prevTop = prevTopsRef.current.get(key);
      if (prevTop !== undefined) {
        const dy = prevTop - rect.top;
        if (Math.abs(dy) >= 1) {
          const baseBg = getComputedStyle(row).backgroundColor || 'rgba(0, 0, 0, 0)';
          const movingUp = dy > 0;
          const delay = 60 + Math.min(moveIndex * 32, 160);
          moveIndex += 1;

          row.animate(
            [
              {
                transform: `translate3d(0, ${dy}px, 0)`,
                backgroundColor: hoverBg,
                boxShadow: `inset 3px 0 0 ${accentColor}, 0 6px 16px rgba(15, 23, 42, 0.1)`,
                zIndex: movingUp ? 6 : 3,
                offset: 0,
              },
              {
                transform: `translate3d(0, ${dy}px, 0)`,
                backgroundColor: hoverBg,
                boxShadow: `inset 3px 0 0 ${accentColor}, 0 6px 16px rgba(15, 23, 42, 0.1)`,
                zIndex: movingUp ? 6 : 3,
                offset: 0.18,
              },
              {
                transform: 'translate3d(0, 0, 0)',
                backgroundColor: hoverBg,
                boxShadow: `inset 3px 0 0 ${accentColor}, 0 2px 6px rgba(15, 23, 42, 0.04)`,
                zIndex: movingUp ? 5 : 2,
                offset: 0.82,
              },
              {
                transform: 'translate3d(0, 0, 0)',
                backgroundColor: baseBg,
                boxShadow: 'none',
                zIndex: 1,
                offset: 1,
              },
            ],
            {
              duration: 540,
              delay,
              fill: 'backwards',
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }
          );
        }
      } else if (hasMeasuredRef.current) {
        const baseBg = getComputedStyle(row).backgroundColor || 'rgba(0, 0, 0, 0)';
        const delay = 50 + Math.min(newIndex * 28, 140);
        newIndex += 1;

        row.animate(
          [
            {
              opacity: 0,
              transform: 'translate3d(0, 10px, 0)',
              backgroundColor: hoverBg,
            },
            {
              opacity: 1,
              transform: 'translate3d(0, 0, 0)',
              backgroundColor: hoverBg,
              offset: 0.72,
            },
            {
              opacity: 1,
              transform: 'translate3d(0, 0, 0)',
              backgroundColor: baseBg,
            },
          ],
          {
            duration: 320,
            delay,
            fill: 'backwards',
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
      }
    }

    prevTopsRef.current = nextTops;
    hasMeasuredRef.current = true;
  }, [orderSignature]);

  return tbodyRef;
}
