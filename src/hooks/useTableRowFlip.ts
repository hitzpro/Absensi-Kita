import { useLayoutEffect, useRef, useState } from 'react';

const MOVE_DURATION_MS = 1000; // Exact 1000ms vertical FLIP glide as requested
const EXIT_DURATION_MS = 220;  // Exit slide right before DOM reorder
const ENTER_DURATION_MS = 500; // Enter slide from left

/**
 * Bulletproof FLIP (First, Last, Invert, Play) table row animation using Web Animations API.
 * - `prefers-reduced-motion` check intentionally bypassed per user request so animation always plays.
 * - Stores exact `posisiLama` (relative to tbody) before any DOM reorder and compares against live
 *   `posisiBaru` in `useLayoutEffect` after React updates the DOM.
 * - Reuses existing `<tr>` DOM nodes via unique stable keys (IDs, never array indices).
 * - Moving rows glide simultaneously via `element.animate([{ transform: 'translateY(dy)' }, { transform: 'translateY(0)' }], { duration: 1000, easing: 'cubic-bezier(.6, 0, .2, 1)', fill: 'backwards' })`.
 * - Filtered-out rows slide right (`translateX(40px)`) fading out first before remaining rows close the gap.
 * - Newly appearing rows slide in from left (`translateX(-40px)`) fading in.
 * - Mid-flight clicks capture live computed animated positions, cancel running animations, and continue smoothly.
 */
export function useAnimatedTableRows<T>(rows: T[], getKey: (row: T) => string | number) {
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const [displayedRows, setDisplayedRows] = useState<T[]>(rows);

  const displayedRowsRef = useRef<T[]>(displayedRows);
  displayedRowsRef.current = displayedRows;

  const getKeyRef = useRef(getKey);
  getKeyRef.current = getKey;

  const latestRowsRef = useRef<T[]>(rows);
  latestRowsRef.current = rows;

  const turnRef = useRef(0);
  const hasMeasuredRef = useRef(false);
  const lastTopsRef = useRef<Map<string, number>>(new Map());
  const pendingFlipRef = useRef<{
    id: number;
    lama: Map<string, number>;
    hadPrevious: boolean;
  } | null>(null);

  const incomingSignature = rows.map((r) => String(getKey(r))).join('|');
  const prevIncomingSigRef = useRef<string>(incomingSignature);
  const overflowTimerRef = useRef<number | null>(null);
  const lockedWrapperRef = useRef<HTMLElement | null>(null);

  const lockWrapperOverflow = (tbody: HTMLTableSectionElement, durationMs: number) => {
    const wrapper = tbody.closest('.overflow-x-auto, .overflow-auto, .overflow-y-auto') as HTMLElement | null;
    if (!wrapper) return;
    if (overflowTimerRef.current !== null) {
      window.clearTimeout(overflowTimerRef.current);
      overflowTimerRef.current = null;
    }
    if (lockedWrapperRef.current && lockedWrapperRef.current !== wrapper) {
      lockedWrapperRef.current.style.overflow = '';
    }
    wrapper.style.overflow = 'hidden';
    lockedWrapperRef.current = wrapper;
    overflowTimerRef.current = window.setTimeout(() => {
      if (lockedWrapperRef.current) {
        lockedWrapperRef.current.style.overflow = '';
        lockedWrapperRef.current = null;
      }
      overflowTimerRef.current = null;
    }, durationMs);
  };

  // Sync incoming row changes: measure FIRST, exit filtered rows if any, then commit reorder
  useLayoutEffect(() => {
    const tbody = tbodyRef.current;

    if (incomingSignature === prevIncomingSigRef.current) {
      if (tbody) {
        const atas = tbody.getBoundingClientRect().top;
        const domRows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));
        if (domRows.length > 0) {
          const map = new Map<string, number>();
          for (const tr of domRows) {
            const k = tr.dataset.rowKey;
            if (k) map.set(k, tr.getBoundingClientRect().top - atas);
          }
          lastTopsRef.current = map;
          hasMeasuredRef.current = true;
        }
      }
      if (displayedRowsRef.current !== latestRowsRef.current) {
        setDisplayedRows(latestRowsRef.current);
      }
      return;
    }

    prevIncomingSigRef.current = incomingSignature;

    const currentTurn = ++turnRef.current;
    const nextRows = latestRowsRef.current;
    const nextKeySet = new Set(nextRows.map((r) => String(getKeyRef.current(r))));

    if (!tbody) {
      setDisplayedRows(nextRows);
      return;
    }

    // 1. FIRST: measure live animated top positions relative to tbody BEFORE cancelling animations
    const atas = tbody.getBoundingClientRect().top;
    const domRows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));
    const lama = new Map<string, number>(lastTopsRef.current);

    for (const tr of domRows) {
      const key = tr.dataset.rowKey;
      if (!key) continue;
      lama.set(key, tr.getBoundingClientRect().top - atas);
    }

    // Cancel running animations & clear moving z-index layer before exit/reorder
    for (const tr of domRows) {
      if (typeof tr.getAnimations === 'function') {
        for (const a of tr.getAnimations()) {
          a.cancel();
        }
      }
      tr.classList.remove('moving');
    }

    // 2. EXIT: animate filtered-out rows out to the right FIRST
    const keluarTrs = hasMeasuredRef.current
      ? domRows.filter((tr) => {
          const k = tr.dataset.rowKey;
          return k !== undefined && !nextKeySet.has(k);
        })
      : [];

    const commitReorder = () => {
      if (currentTurn !== turnRef.current) return;
      pendingFlipRef.current = {
        id: currentTurn,
        lama,
        hadPrevious: hasMeasuredRef.current && lama.size > 0,
      };
      setDisplayedRows(nextRows);
    };

    if (keluarTrs.length > 0 && typeof keluarTrs[0].animate === 'function') {
      lockWrapperOverflow(tbody, EXIT_DURATION_MS + MOVE_DURATION_MS + 100);
      void Promise.allSettled(
        keluarTrs.map(
          (tr) =>
            tr.animate(
              [{ opacity: 1 }, { opacity: 0, transform: 'translateX(40px)' }],
              { duration: EXIT_DURATION_MS, fill: 'forwards' }
            ).finished
        )
      ).then(commitReorder);
    } else {
      commitReorder();
    }
  }, [incomingSignature]);

  // 3. LAST + INVERT + PLAY: runs synchronously right after React commits reordered DOM rows
  useLayoutEffect(() => {
    const tbody = tbodyRef.current;
    if (!tbody) return;

    const pending = pendingFlipRef.current;
    const domRows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));

    // Measure final resting positions (cancel any leftover exit fill first)
    for (const tr of domRows) {
      if (typeof tr.getAnimations === 'function') {
        for (const a of tr.getAnimations()) {
          a.cancel();
        }
      }
      tr.classList.remove('moving');
    }

    const dasar = tbody.getBoundingClientRect().top;
    const nextTops = new Map<string, number>();

    for (const tr of domRows) {
      const key = tr.dataset.rowKey;
      if (key) {
        nextTops.set(key, tr.getBoundingClientRect().top - dasar);
      }
    }

    if (!pending) {
      if (nextTops.size > 0) {
        lastTopsRef.current = nextTops;
        hasMeasuredRef.current = true;
      }
      return;
    }

    pendingFlipRef.current = null;
    if (pending.id !== turnRef.current || !pending.hadPrevious) {
      lastTopsRef.current = nextTops;
      hasMeasuredRef.current = nextTops.size > 0;
      return;
    }

    let maxAnimMs = 0;
    for (const tr of domRows) {
      const key = tr.dataset.rowKey;
      if (!key || typeof tr.animate !== 'function') continue;

      const posisiBaru = nextTops.get(key) ?? 0;

      if (!pending.lama.has(key)) {
        // Newly appearing row enters from left fading in
        maxAnimMs = Math.max(maxAnimMs, ENTER_DURATION_MS);
        tr.animate(
          [
            { opacity: 0, transform: 'translateX(-40px)' },
            { opacity: 1, transform: 'translateX(0)' },
          ],
          {
            duration: ENTER_DURATION_MS,
            easing: 'cubic-bezier(.3, .8, .3, 1)',
            fill: 'backwards',
          }
        );
        continue;
      }

      const posisiLama = pending.lama.get(key) ?? posisiBaru;
      const deltaY = posisiLama - posisiBaru;
      if (Math.abs(deltaY) < 1) continue;

      // Exact requested animation: translateY(posisiLama - posisiBaru) -> translateY(0), 1000ms
      maxAnimMs = Math.max(maxAnimMs, MOVE_DURATION_MS);
      tr.classList.add('moving');
      const anim = tr.animate(
        [
          { transform: `translateY(${deltaY}px)` },
          { transform: 'translateY(0)' },
        ],
        {
          duration: MOVE_DURATION_MS,
          easing: 'cubic-bezier(.6, 0, .2, 1)',
          fill: 'backwards',
        }
      );
      anim.finished
        .then(() => tr.classList.remove('moving'))
        .catch(() => tr.classList.remove('moving'));
    }

    if (maxAnimMs > 0) {
      lockWrapperOverflow(tbody, maxAnimMs + 80);
    }

    lastTopsRef.current = nextTops;
    hasMeasuredRef.current = true;
  }, [displayedRows]);

  return { tbodyRef, displayedRows };
}
