import { useLayoutEffect, useRef } from 'react';

const FLIP_BASE_MS = 375; // durasi = 375ms -> move duration = 750ms, exit = 187.5ms

interface RowSnapshot {
  top: number;
  left: number;
  width: number;
  height: number;
  html: string;
  className: string;
}

/**
 * Smooth FLIP + enter/exit table row morphing hook:
 * - Moving rows lift at old position (scale 1 -> 1.08 at 0.25), highlight with `.oa-row-moving`,
 *   glide vertically to new slot (0.8), and settle back to scale 1 (1.0) over 750ms (delay 0).
 * - Exiting (filtered-out) rows clone into a non-interactive overlay layer and slide right (+40px)
 *   while fading out over 187.5ms (so React's tbody reconciliation stays 100% safe).
 * - Entering rows slide in from the left (-40px) while fading in.
 * - Rapid clicks mid-flight capture live animated positions, cancel prior animations, and
 *   continue smoothly without jumping or stacking.
 * - Unchanged rows remain completely still. Respects `prefers-reduced-motion`.
 */
export function useTableRowFlip<T extends string | number>(orderedKeys: T[]) {
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const snapshotsRef = useRef<Map<string, RowSnapshot>>(new Map());
  const activeExitLayerRef = useRef<HTMLDivElement | null>(null);
  const hasMeasuredRef = useRef(false);
  const orderSignature = orderedKeys.join('|');

  useLayoutEffect(() => {
    const tbody = tbodyRef.current;
    if (!tbody) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const tableEl = tbody.closest('table');
    const scrollWrapper = tableEl?.parentElement ?? null;

    // 1. Capture live animated top positions BEFORE cancelling prior animations
    const livePrevTops = new Map<string, number>();
    const currentRows = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr[data-row-key]'));
    for (const row of currentRows) {
      const key = row.dataset.rowKey;
      if (!key) continue;
      // If a prior animation is still running on this node, its live rect.top is its real visual pos!
      const runningAnims = typeof row.getAnimations === 'function' ? row.getAnimations() : [];
      if (runningAnims.length > 0) {
        livePrevTops.set(key, row.getBoundingClientRect().top);
      }
      if (!prefersReduced) {
        for (const anim of runningAnims) {
          anim.cancel();
        }
      }
      row.classList.remove('oa-row-moving');
    }

    // Clear any stale exit overlay from a rapid previous trigger
    if (activeExitLayerRef.current) {
      activeExitLayerRef.current.remove();
      activeExitLayerRef.current = null;
    }

    // Helper: measure current (post-cancel, final layout) rects for every visible row
    const prevSnapshots = snapshotsRef.current;
    const nextSnapshots = new Map<string, RowSnapshot>();
    const currentKeySet = new Set<string>();

    const wrapperRect = scrollWrapper?.getBoundingClientRect() ?? null;

    for (const row of currentRows) {
      const key = row.dataset.rowKey;
      if (!key) continue;
      currentKeySet.add(key);
      const rect = row.getBoundingClientRect();
      nextSnapshots.set(key, {
        top: wrapperRect ? rect.top - wrapperRect.top + (scrollWrapper?.scrollTop ?? 0) : rect.top,
        left: wrapperRect ? rect.left - wrapperRect.left + (scrollWrapper?.scrollLeft ?? 0) : rect.left,
        width: rect.width,
        height: rect.height,
        html: row.innerHTML,
        className: row.className,
      });
    }

    if (!prefersReduced && hasMeasuredRef.current) {
      // 2. Render exiting (filtered-out) rows as a temporary non-interactive overlay sliding RIGHT (+40px)
      const exitingEntries: RowSnapshot[] = [];
      for (const [prevKey, snap] of prevSnapshots.entries()) {
        if (!currentKeySet.has(prevKey)) {
          exitingEntries.push(snap);
        }
      }

      if (exitingEntries.length > 0 && scrollWrapper && tableEl) {
        // Ensure scrollWrapper establishes positioning context for exit overlay
        const computedPos = getComputedStyle(scrollWrapper).position;
        if (computedPos === 'static') {
          scrollWrapper.style.position = 'relative';
        }

        const overlay = document.createElement('div');
        overlay.setAttribute('aria-hidden', 'true');
        overlay.style.position = 'absolute';
        overlay.style.inset = '0';
        overlay.style.pointerEvents = 'none';
        overlay.style.overflow = 'hidden';
        overlay.style.zIndex = '1';

        const exitDuration = FLIP_BASE_MS / 2; // 187.5ms
        const animations: Animation[] = [];

        for (const snap of exitingEntries) {
          const ghostTable = document.createElement('table');
          ghostTable.className = tableEl.className;
          ghostTable.style.position = 'absolute';
          ghostTable.style.top = `${snap.top}px`;
          ghostTable.style.left = `${snap.left}px`;
          ghostTable.style.width = `${snap.width}px`;
          ghostTable.style.height = `${snap.height}px`;
          ghostTable.style.margin = '0';
          ghostTable.style.tableLayout = 'fixed';
          ghostTable.style.pointerEvents = 'none';

          const ghostTbody = document.createElement('tbody');
          const ghostTr = document.createElement('tr');
          ghostTr.className = snap.className;
          ghostTr.innerHTML = snap.html;
          ghostTbody.appendChild(ghostTr);
          ghostTable.appendChild(ghostTbody);
          overlay.appendChild(ghostTable);

          if (typeof ghostTable.animate === 'function') {
            animations.push(
              ghostTable.animate(
                [
                  { opacity: 1, transform: 'translate3d(0, 0, 0)' },
                  { opacity: 0, transform: 'translate3d(40px, 0, 0)' },
                ],
                {
                  duration: exitDuration,
                  easing: 'cubic-bezier(0.4, 0, 1, 1)',
                  fill: 'forwards',
                }
              )
            );
          }
        }

        scrollWrapper.appendChild(overlay);
        activeExitLayerRef.current = overlay;

        if (animations.length > 0) {
          Promise.allSettled(animations.map((a) => a.finished)).finally(() => {
            if (activeExitLayerRef.current === overlay) {
              overlay.remove();
              activeExitLayerRef.current = null;
            }
          });
        } else {
          window.setTimeout(() => {
            if (activeExitLayerRef.current === overlay) {
              overlay.remove();
              activeExitLayerRef.current = null;
            }
          }, exitDuration + 20);
        }
      }

      // 3. Animate moving & entering rows simultaneously (delay: 0)
      for (const row of currentRows) {
        const key = row.dataset.rowKey;
        if (!key || typeof row.animate !== 'function') continue;

        const nextSnap = nextSnapshots.get(key);
        const prevSnap = prevSnapshots.get(key);
        if (!nextSnap) continue;

        if (prevSnap) {
          // Prefer live mid-flight computed screen top if interrupted; otherwise use stored wrapper-relative top
          let dy = prevSnap.top - nextSnap.top;
          const liveTop = livePrevTops.get(key);
          if (liveTop !== undefined) {
            const currentRectTop = row.getBoundingClientRect().top;
            dy = liveTop - currentRectTop;
          }

          if (Math.abs(dy) >= 1) {
            row.classList.add('oa-row-moving');
            row.style.transformOrigin = 'center center';
            const anim = row.animate(
              [
                {
                  transform: `translate3d(0, ${dy}px, 0) scale(1)`,
                  offset: 0,
                },
                {
                  transform: `translate3d(0, ${dy}px, 0) scale(1.08)`,
                  offset: 0.25,
                },
                {
                  transform: 'translate3d(0, 0, 0) scale(1.08)',
                  offset: 0.8,
                },
                {
                  transform: 'translate3d(0, 0, 0) scale(1)',
                  offset: 1,
                },
              ],
              {
                duration: FLIP_BASE_MS * 2, // 750ms
                delay: 0,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              }
            );
            const cleanup = () => {
              row.classList.remove('oa-row-moving');
              row.style.transformOrigin = '';
            };
            anim.onfinish = cleanup;
            anim.oncancel = cleanup;
          }
        } else {
          // Newly appearing row enters from LEFT (-40px) fading in
          row.animate(
            [
              {
                opacity: 0,
                transform: 'translate3d(-40px, 0, 0)',
              },
              {
                opacity: 1,
                transform: 'translate3d(0, 0, 0)',
              },
            ],
            {
              duration: FLIP_BASE_MS, // 375ms
              delay: 0,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              fill: 'backwards',
            }
          );
        }
      }
    }

    snapshotsRef.current = nextSnapshots;
    hasMeasuredRef.current = true;
  }, [orderSignature]);

  return tbodyRef;
}
