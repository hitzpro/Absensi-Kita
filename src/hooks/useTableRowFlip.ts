import { useLayoutEffect, useRef } from 'react';

/**
 * Lightweight FLIP (First, Last, Invert, Play) hook for HTML table rows.
 * Smoothly glides rows to their new vertical positions whenever sorting
 * or filtering reorders the table (e.g. row 3 morphing up into row 1).
 */
export function useTableRowFlip<T extends string | number>(orderedKeys: T[]) {
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const prevTopsRef = useRef<Map<string, number>>(new Map());
  const orderSignature = orderedKeys.join('|');

  useLayoutEffect(() => {
    const tbody = tbodyRef.current;
    if (!tbody) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const rows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));
    const nextTops = new Map<string, number>();

    for (const row of rows) {
      const key = row.dataset.rowKey;
      if (!key) continue;
      const rect = row.getBoundingClientRect();
      nextTops.set(key, rect.top);

      if (prefersReduced || typeof row.animate !== 'function') continue;

      const prevTop = prevTopsRef.current.get(key);
      if (prevTop !== undefined) {
        const dy = prevTop - rect.top;
        if (Math.abs(dy) >= 1) {
          row.animate(
            [
              { transform: `translate3d(0, ${dy}px, 0)`, zIndex: 2 },
              { transform: 'translate3d(0, 0, 0)', zIndex: 1 },
            ],
            {
              duration: 380,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }
          );
        }
      } else {
        // Newly revealed row glides softly into place
        row.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 8px, 0) scale(0.99)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          {
            duration: 240,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }
        );
      }
    }

    prevTopsRef.current = nextTops;
  }, [orderSignature]);

  return tbodyRef;
}
