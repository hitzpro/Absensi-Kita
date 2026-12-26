import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const MODAL_SMALL: Keyframe = { opacity: 0, transform: 'scale(0.88)' };
const MODAL_NORMAL: Keyframe = { opacity: 1, transform: 'scale(1)' };

const OPEN_PANEL_TIMING: KeyframeAnimationOptions = {
  duration: 165,
  easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)',
  fill: 'forwards',
};

const OPEN_BACKDROP_TIMING: KeyframeAnimationOptions = {
  duration: 130,
  easing: 'ease-out',
  fill: 'forwards',
};

const CLOSE_PANEL_TIMING: KeyframeAnimationOptions = {
  duration: 110,
  easing: 'cubic-bezier(0.4, 0, 1, 1)',
  fill: 'forwards',
};

const CLOSE_BACKDROP_TIMING: KeyframeAnimationOptions = {
  duration: 105,
  easing: 'ease-in',
  fill: 'forwards',
};

/**
 * Race-free WAAPI pop-up transition hook for modals.
 * Captures the live computed transform/opacity before interrupting any in-flight
 * animation so rapid open->close or close->open toggles never flash or snap.
 */
export function useModalAnimation(open: boolean) {
  const [rendered, setRendered] = useState(open);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const animTokenRef = useRef(0);
  const runningAnimsRef = useRef<Animation[]>([]);
  const prevOpenRef = useRef<boolean>(false);

  const cancelRunningAnims = useCallback(() => {
    for (const anim of runningAnimsRef.current) {
      try {
        anim.cancel();
      } catch {
        // ignore finished animations
      }
    }
    runningAnimsRef.current = [];
  }, []);

  // Ensure node mounts immediately when open becomes true
  useLayoutEffect(() => {
    if (open && !rendered) {
      setRendered(true);
    }
  }, [open, rendered]);

  // Drive open/close Web Animations from live computed state to prevent close glitches
  useLayoutEffect(() => {
    if (!rendered) {
      prevOpenRef.current = false;
      return;
    }

    const panel = panelRef.current;
    const backdrop = backdropRef.current;
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;

    if (!panel || !backdrop || typeof panel.animate !== 'function') {
      if (!open) setRendered(false);
      return;
    }

    // Ignore redundant passes where open state didn't actually change
    if (wasOpen === open) return;

    const myToken = ++animTokenRef.current;

    const parseOpacity = (val: string, fallback: number) => {
      const n = Number.parseFloat(val);
      return Number.isFinite(n) ? n : fallback;
    };

    if (open) {
      const hasInFlight = runningAnimsRef.current.length > 0;
      const curPanel = hasInFlight ? getComputedStyle(panel) : null;
      const curBackdrop = hasInFlight ? getComputedStyle(backdrop) : null;

      const startPanel: Keyframe = curPanel
        ? {
            opacity: parseOpacity(curPanel.opacity, 0),
            transform: curPanel.transform && curPanel.transform !== 'none' ? curPanel.transform : 'scale(0.88)',
          }
        : MODAL_SMALL;
      const startBackdrop: Keyframe = curBackdrop
        ? { opacity: parseOpacity(curBackdrop.opacity, 0) }
        : { opacity: 0 };

      cancelRunningAnims();
      const panelAnim = panel.animate([startPanel, MODAL_NORMAL], OPEN_PANEL_TIMING);
      const backdropAnim = backdrop.animate([startBackdrop, { opacity: 1 }], OPEN_BACKDROP_TIMING);
      runningAnimsRef.current = [panelAnim, backdropAnim];
      return;
    }

    // Closing: read current live frame so an immediate open->close never snaps up to scale(1)
    const curPanel = getComputedStyle(panel);
    const curBackdrop = getComputedStyle(backdrop);
    const fromPanel: Keyframe = {
      opacity: parseOpacity(curPanel.opacity, 1),
      transform: curPanel.transform && curPanel.transform !== 'none' ? curPanel.transform : 'scale(1)',
    };
    const fromBackdrop: Keyframe = {
      opacity: parseOpacity(curBackdrop.opacity, 1),
    };

    cancelRunningAnims();
    const panelAnim = panel.animate([fromPanel, MODAL_SMALL], CLOSE_PANEL_TIMING);
    const backdropAnim = backdrop.animate([fromBackdrop, { opacity: 0 }], CLOSE_BACKDROP_TIMING);
    runningAnimsRef.current = [panelAnim, backdropAnim];

    // Keep fill:'forwards' active until React unmounts to avoid a 1-frame flash at opacity:1
    panelAnim.finished
      .catch(() => {})
      .finally(() => {
        if (animTokenRef.current === myToken) {
          setRendered(false);
        }
      });
  }, [open, rendered, cancelRunningAnims]);

  useEffect(() => {
    return () => cancelRunningAnims();
  }, [cancelRunningAnims]);

  return { rendered, backdropRef, panelRef };
}
