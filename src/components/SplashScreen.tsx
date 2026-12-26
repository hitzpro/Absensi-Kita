import { useEffect, useRef } from 'react';

interface SplashScreenProps {
  title?: string;
  isDark?: boolean;
  onComplete: () => void;
}

type Point = { x: number; y: number };
type Poly = Array<[number, number]>;

const C = 966;
const DOT: [number, number] = [1413.5, 518];
const END_MS = 5550;
const WASH_START_MS = 4700;
const WASH_FULL_MS = 5150;

// Koordinat diambil dari ikon asli (kanvas 1932x1932)
const SHAPES: Array<{ d: [number, number]; p: Poly[] }> = [
  // 4 sudut bingkai
  { d: [650, 1100], p: [[[474, 474], [724, 474], [724, 563], [563, 563], [563, 724], [474, 724]]] },
  { d: [720, 1170], p: [[[1208, 474], [1458, 474], [1458, 724], [1369, 724], [1369, 563], [1208, 563]]] },
  { d: [790, 1240], p: [[[1458, 1208], [1458, 1458], [1208, 1458], [1208, 1369], [1369, 1369], [1369, 1208]]] },
  { d: [860, 1310], p: [[[474, 1458], [474, 1208], [563, 1208], [563, 1369], [724, 1369], [724, 1458]]] },
];

// Goresan kuas: [id, mulai, selesai]
const STROKES: ReadonlyArray<readonly ['s0' | 's1' | 's2', number, number]> = [
  ['s0', 1500, 2200],
  ['s1', 2400, 2850],
  ['s2', 3000, 3200],
];

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const inOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const back = (p: number) => 1 + 2.4 * Math.pow(p - 1, 3) + 1.4 * Math.pow(p - 1, 2);

const avg = (poly: Poly, k: 0 | 1) => poly.reduce((s, v) => s + v[k], 0) / poly.length;

function morph(poly: Poly, p: number, hole = false): string {
  const n = poly.length;
  const a0 = Math.atan2(poly[0][1] - avg(poly, 1), poly[0][0] - avg(poly, 0));
  return (
    'M' +
    poly
      .map(([x, y], i) => {
        const a = a0 + (i * 2 * Math.PI) / n;
        const r = hole ? 0 : 40;
        return `${lerp(C + r * Math.cos(a), x, p)} ${lerp(C + r * Math.sin(a), y, p)}`;
      })
      .join('L') +
    'Z'
  );
}

function mixRgb(a: [number, number, number], b: [number, number, number], p: number): string {
  return `rgb(${Math.round(lerp(a[0], b[0], p))},${Math.round(lerp(a[1], b[1], p))},${Math.round(lerp(a[2], b[2], p))})`;
}

export function SplashScreen({
  title = 'Open Attendance',
  isDark,
  onComplete,
}: SplashScreenProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const splashLayerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const shapeRefs = useRef<Array<SVGPathElement | null>>([]);
  const strokeRefs = useRef<{ s0: SVGPathElement | null; s1: SVGPathElement | null; s2: SVGPathElement | null }>({
    s0: null,
    s1: null,
    s2: null,
  });
  const dotRef = useRef<SVGEllipseElement | null>(null);
  const pingRef = useRef<SVGCircleElement | null>(null);
  const nameRef = useRef<HTMLDivElement | null>(null);
  const washRef = useRef<HTMLDivElement | null>(null);
  const onCompleteRef = useRef(onComplete);
  const isDarkRef = useRef<boolean | undefined>(isDark);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  useEffect(() => {
    const svgEl = svgRef.current;
    const dotEl = dotRef.current;
    const pingEl = pingRef.current;
    const nameEl = nameRef.current;
    const washEl = washRef.current;
    const splashLayer = splashLayerRef.current;
    if (!svgEl || !dotEl || !pingEl || !nameEl || !washEl || !splashLayer) return;

    const lengths: Record<'s0' | 's1' | 's2', number> = {
      s0: strokeRefs.current.s0?.getTotalLength() ?? 0,
      s1: strokeRefs.current.s1?.getTotalLength() ?? 0,
      s2: strokeRefs.current.s2?.getTotalLength() ?? 0,
    };

    const getStrokePoint = (id: 's0' | 's1' | 's2', p: number): Point => {
      const el = strokeRefs.current[id];
      const len = lengths[id];
      if (!el || len <= 0) return { x: C, y: C };
      const pt = el.getPointAtLength(len * p);
      return { x: pt.x, y: pt.y };
    };

    const getBallPos = (t: number): Point => {
      const svgWidth = svgEl.clientWidth || 320;
      const below = C + ((window.innerHeight / 2) * 1200) / svgWidth + 150;
      const mid: Point = { x: C, y: C };
      const dot: Point = { x: DOT[0], y: DOT[1] };

      const moves: Array<[number, number, Point, Point, number]> = [
        [0, 650, { x: C, y: below }, mid, 0],
        [1250, 1500, mid, getStrokePoint('s0', 0), 60],
        [2200, 2400, getStrokePoint('s0', 1), getStrokePoint('s1', 0), 90],
        [2850, 3000, getStrokePoint('s1', 1), getStrokePoint('s2', 0), 90],
        [3200, 3700, getStrokePoint('s2', 1), dot, 170],
      ];

      for (const [id, a, b] of STROKES) {
        if (t >= a && t <= b) {
          return getStrokePoint(id, inOut(seg(t, a, b)));
        }
      }

      let pos: Point = { x: C, y: below };
      for (const [a, b, from, to, arc] of moves) {
        if (t < a) break;
        const p = inOut(seg(t, a, b));
        pos = {
          x: lerp(from.x, to.x, p),
          y: lerp(from.y, to.y, p) - Math.sin(Math.PI * p) * arc,
        };
      }
      return pos;
    };

    const render = (t: number) => {
      const activeDark =
        typeof isDarkRef.current === 'boolean'
          ? isDarkRef.current
          : document.documentElement.classList.contains('dark');
      const ink: [number, number, number] = activeDark ? [255, 255, 255] : [15, 24, 41];
      const green: [number, number, number] = [17, 179, 127];

      SHAPES.forEach((s, i) => {
        const el = shapeRefs.current[i];
        if (!el) return;
        const open = seg(t, s.d[0], s.d[1]);
        const p = back(open);
        el.setAttribute('d', morph(s.p[0], p));
        el.setAttribute('fill', mixRgb(green, ink, clamp(open * 1.4)));
        el.style.visibility = open > 0 ? 'visible' : 'hidden';
      });

      STROKES.forEach(([id, a, b]) => {
        const el = strokeRefs.current[id];
        if (!el) return;
        const p = inOut(seg(t, a, b));
        el.style.strokeDasharray = `${lengths[id]}`;
        el.style.strokeDashoffset = `${lengths[id] * (1 - p)}`;
        el.style.visibility = p > 0 ? 'visible' : 'hidden';
      });

      const pos = getBallPos(t);
      const r = lerp(lerp(68.5, 52, seg(t, 1250, 1500)), 68.5, seg(t, 3200, 3700));
      const stretch = Math.sin(Math.PI * seg(t, 0, 650));
      const squash = Math.sin(Math.PI * seg(t, 650, 850));
      dotEl.setAttribute('cx', `${pos.x}`);
      dotEl.setAttribute('cy', `${pos.y}`);
      dotEl.setAttribute('rx', `${r * (1 - stretch * 0.2 + squash * 0.3)}`);
      dotEl.setAttribute('ry', `${r * (1 + stretch * 0.45 - squash * 0.3)}`);

      const k = seg(t, 3700, 4300);
      pingEl.setAttribute('cx', `${DOT[0]}`);
      pingEl.setAttribute('cy', `${DOT[1]}`);
      pingEl.setAttribute('r', `${68.5 + k * 130}`);
      pingEl.style.opacity = k > 0 && k < 1 ? `${1 - k}` : '0';

      const showName = inOut(seg(t, 3500, 3950));
      nameEl.style.opacity = `${showName}`;
      nameEl.style.transform = `translateY(${(1 - showName) * 12}px)`;

      // Hide splash layer once the green wash covers the full screen, then fade wash away
      splashLayer.style.opacity = t >= WASH_FULL_MS ? '0' : '1';
      if (rootRef.current) {
        rootRef.current.style.pointerEvents = t >= WASH_FULL_MS ? 'none' : 'auto';
      }

      const box = dotEl.getBoundingClientRect();
      const ox = box.x + box.width / 2;
      const oy = box.y + box.height / 2;
      const full = Math.hypot(window.innerWidth, window.innerHeight) + 4;
      washEl.style.clipPath = `circle(${inOut(seg(t, WASH_START_MS, WASH_FULL_MS)) * full}px at ${ox}px ${oy}px)`;
      washEl.style.opacity = `${1 - seg(t, WASH_FULL_MS, END_MS)}`;
    };

    let start: number | undefined;
    let rafId = 0;

    const frame = (now: number) => {
      if (start === undefined) start = now;
      const t = now - start;
      render(Math.min(t, END_MS));
      if (t < END_MS) {
        rafId = window.requestAnimationFrame(frame);
      } else {
        onCompleteRef.current();
      }
    };

    // Initial paint before first frame tick
    render(0);
    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  const surfaceBgClass =
    typeof isDark === 'boolean'
      ? isDark
        ? 'bg-[#0f1829] text-white'
        : 'bg-white text-[#0f1829]'
      : 'bg-white text-[#0f1829] dark:bg-[#0f1829] dark:text-white';

  return (
    <div
      ref={rootRef}
      onClick={() => onCompleteRef.current()}
      role="status"
      aria-label={title}
      className="fixed inset-0 z-[100] select-none cursor-pointer overflow-hidden"
    >
      <div
        ref={splashLayerRef}
        className={`fixed inset-0 grid place-items-center transition-colors duration-200 ${surfaceBgClass}`}
      >
        <svg
          ref={svgRef}
          viewBox="366 366 1200 1200"
          role="img"
          aria-label={title}
          style={{ width: 'min(86vw, 56vh, 420px)', aspectRatio: '1', overflow: 'visible' }}
        >
          <g>
            {SHAPES.map((_, idx) => (
              <path
                key={idx}
                ref={(el) => {
                  shapeRefs.current[idx] = el;
                }}
                fillRule="evenodd"
                style={{ visibility: 'hidden' }}
              />
            ))}
          </g>
          <defs>
            <clipPath id="oa-splash-clip-a">
              <path
                clipRule="evenodd"
                d="M1132.5 767H1220L1346 1165H1252L1225 1078H1127L1100 1165H1006.5ZM1176 924L1196 988H1155.5Z"
              />
            </clipPath>
          </defs>
          <path
            ref={(el) => {
              strokeRefs.current.s0 = el;
            }}
            d="M771.5 779.5a186.5 186.5 0 1 1 0 373a186.5 186.5 0 1 1 0-373"
            fill="none"
            stroke="currentColor"
            strokeWidth={90}
            strokeLinejoin="bevel"
            style={{ visibility: 'hidden' }}
          />
          <g clipPath="url(#oa-splash-clip-a)">
            <path
              ref={(el) => {
                strokeRefs.current.s1 = el;
              }}
              d="M1043 1197L1176 772L1309 1197"
              fill="none"
              stroke="currentColor"
              strokeWidth={112}
              strokeLinejoin="bevel"
              style={{ visibility: 'hidden' }}
            />
            <path
              ref={(el) => {
                strokeRefs.current.s2 = el;
              }}
              d="M1085 1033H1267"
              fill="none"
              stroke="currentColor"
              strokeWidth={100}
              strokeLinejoin="bevel"
              style={{ visibility: 'hidden' }}
            />
          </g>
          <circle
            ref={pingRef}
            fill="none"
            stroke="#11b37f"
            strokeWidth={10}
            style={{ opacity: 0 }}
          />
          <ellipse ref={dotRef} fill="#11b37f" />
        </svg>

        <div
          ref={nameRef}
          style={{
            top: 'calc(50% + min(86vw, 56vh, 420px) * 0.41 + 28px)',
            opacity: 0,
          }}
          className="absolute inset-x-0 text-center text-[22px] font-semibold tracking-tight text-current"
        >
          {title}
        </div>
      </div>

      {/* Green circle wash transition revealing the login page seamlessly underneath */}
      <div
        ref={washRef}
        aria-hidden="true"
        style={{ clipPath: 'circle(0px at 50% 50%)' }}
        className="fixed inset-0 bg-[#11b37f] pointer-events-none"
      />
    </div>
  );
}
