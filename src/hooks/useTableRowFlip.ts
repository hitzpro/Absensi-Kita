import { useLayoutEffect, useRef, useState } from 'react';

const FLIP_DURASI_MS = 375; // total pindah = 2 * durasi (750ms), keluar = durasi / 2 (187.5ms)
const FLIP_JEDA_MS = 0;

/**
 * Exact two-phase FLIP + exit/enter table animation matching the user's reference:
 * 1. FIRST: measure live top offset relative to tbody (including rows currently animating),
 *    cancel active animations, remove `.moving`.
 * 2. EXIT: filtered-out rows fade out sliding right (`translateX(40px)`, 187.5ms) FIRST
 *    before the DOM reorders.
 * 3. LAST: commit the new row order / filtered list (reusing existing <tr> DOM nodes via React keys).
 * 4. INVERT + PLAY:
 *    - Newly appearing rows slide in from left (`translateX(-40px)`) fading in (375ms).
 *    - Moving rows lift (`scale(1) -> scale(1.08)` at offset 0.25 with `cubic-bezier(.6,0,.2,1)`),
 *      glide vertically while scaled (`offset 0.8`), and settle back to `scale(1)` (`offset 1`)
 *      over 750ms simultaneously (`delay: 0`), highlighted with `.moving`.
 *    - Unchanged rows stay completely still.
 *    - Rapid clicks mid-flight cancel previous runs cleanly via turn counter (`giliran`).
 */
export function useAnimatedTableRows<T>(rows: T[], getKey: (row: T) => string | number) {
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const [displayedRows, setDisplayedRows] = useState<T[]>(rows);
  const displayedRowsRef = useRef<T[]>(rows);
  displayedRowsRef.current = displayedRows;

  const getKeyRef = useRef(getKey);
  getKeyRef.current = getKey;

  const turnRef = useRef(0);
  const hasMeasuredRef = useRef(false);
  const pendingFlipRef = useRef<{
    id: number;
    lama: Map<string, number>;
    hadPrevious: boolean;
  } | null>(null);

  // Track exact row signature (order + identity) to detect changes cleanly
  const incomingSignature = rows.map((r) => String(getKey(r))).join('|');
  const prevIncomingSigRef = useRef<string>(incomingSignature);

  // Keep fresh references without triggering re-runs when content updates inside same keys
  const latestRowsRef = useRef<T[]>(rows);
  latestRowsRef.current = rows;

  useLayoutEffect(() => {
    const tbody = tbodyRef.current;
    // Sync data inside unchanged rows immediately (e.g. name renamed, status updated)
    if (incomingSignature === prevIncomingSigRef.current) {
      if (tbody) {
        hasMeasuredRef.current = true;
      }
      setDisplayedRows(latestRowsRef.current);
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

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setDisplayedRows(nextRows);
      hasMeasuredRef.current = true;
      return;
    }

    // 1. FIRST: measure live top positions relative to tbody (captures mid-flight animated positions!)
    const atas = tbody.getBoundingClientRect().top;
    const lama = new Map<string, number>();
    const domRows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));

    for (const tr of domRows) {
      const key = tr.dataset.rowKey;
      if (!key) continue;
      lama.set(key, tr.getBoundingClientRect().top - atas);
    }

    // Cancel running animations & clear moving z-index before starting exit or reorder
    for (const tr of domRows) {
      if (typeof tr.getAnimations === 'function') {
        for (const a of tr.getAnimations()) {
          a.cancel();
        }
      }
      tr.classList.remove('moving');
    }

    // 2. EXIT: animate filtered-out rows out to the right FIRST (durasi / 2 = 187.5ms)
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
        hadPrevious: hasMeasuredRef.current,
      };
      setDisplayedRows(nextRows);
    };

    if (keluarTrs.length > 0 && typeof keluarTrs[0].animate === 'function') {
      void Promise.allSettled(
        keluarTrs.map(
          (tr) =>
            tr.animate(
              [{ opacity: 1 }, { opacity: 0, transform: 'translateX(40px)' }],
              {
                duration: FLIP_DURASI_MS / 2,
                fill: 'forwards',
              }
            ).finished
        )
      ).then(() => {
        commitReorder();
      });
    } else {
      commitReorder();
    }
  }, [incomingSignature]);

  // Keep non-key field updates in sync when rows array changes with identical keys
  useLayoutEffect(() => {
    const pending = pendingFlipRef.current;
    const tbody = tbodyRef.current;
    if (!tbody) return;

    if (!pending) {
      hasMeasuredRef.current = true;
      return;
    }
    pendingFlipRef.current = null;
    if (pending.id !== turnRef.current || !pending.hadPrevious) {
      hasMeasuredRef.current = true;
      return;
    }

    const domRows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));
    // Clear any leftover forwards fill from a cancelled exit animation if a row re-entered
    for (const tr of domRows) {
      if (typeof tr.getAnimations === 'function') {
        for (const a of tr.getAnimations()) {
          a.cancel();
        }
      }
      tr.classList.remove('moving');
    }

    const dasar = tbody.getBoundingClientRect().top;
    let urutan = 0;

    for (const tr of domRows) {
      const key = tr.dataset.rowKey;
      if (!key || typeof tr.animate !== 'function') continue;

      const baru = tr.getBoundingClientRect().top - dasar;
      const opsi: KeyframeAnimationOptions = {
        duration: FLIP_DURASI_MS,
        easing: 'cubic-bezier(.3,.8,.3,1)',
        fill: 'backwards',
      };

      if (!pending.lama.has(key)) {
        // Newly appearing row slides in from LEFT (-40px) fading in
        tr.animate(
          [
            { opacity: 0, transform: 'translateX(-40px)' },
            { opacity: 1, transform: 'none' },
          ],
          { ...opsi, delay: urutan++ * FLIP_JEDA_MS }
        );
        continue;
      }

      const geser = (pending.lama.get(key) ?? baru) - baru;
      if (Math.abs(geser) < 1) continue;

      // Pure vertical glide only — no scale, no active color change
      const tunda = urutan++ * FLIP_JEDA_MS;
      const anim = tr.animate(
        [{ transform: `translateY(${geser}px)` }, { transform: 'none' }],
        {
          duration: FLIP_DURASI_MS * 2,
          delay: tunda,
          easing: 'cubic-bezier(.6,0,.2,1)',
          fill: 'backwards',
        }
      );
      const sorot = window.setTimeout(() => tr.classList.add('moving'), tunda);
      anim.finished
        .then(() => tr.classList.remove('moving'))
        .catch(() => {
          window.clearTimeout(sorot);
          tr.classList.remove('moving');
        });
    }

    hasMeasuredRef.current = true;
  }, [displayedRows]);

  return { tbodyRef, displayedRows };
}
