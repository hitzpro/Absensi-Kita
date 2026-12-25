export type CardLayoutPreset = 'classic' | 'centered' | 'split' | 'gradient';
export type CardSurfacePreset = 'bordered' | 'elevated' | 'flat' | 'dashed';
export type TableStylePreset = 'bordered' | 'striped' | 'minimal' | 'compact';
export type ButtonRadiusPreset = 'sharp' | 'rounded' | 'soft';
export type PinPadStylePreset = 'outline' | 'filled' | 'minimal';
export type NavModePreset = 'sidebar' | 'capsule';
export type CapsulePositionPreset = 'top' | 'bottom';
export type DataViewMode = 'table' | 'cards' | 'list';

export type AdminPageId =
  | 'dashboard'
  | 'assign'
  | 'members'
  | 'logs'
  | 'reports'
  | 'requests'
  | 'theme'
  | 'user_portal'
  | 'schedule_sop'
  | 'settings'
  | 'kiosk';

export interface SidebarItemConfig {
  id: AdminPageId;
  label: string;
  visible: boolean;
}

export interface ThemeConfig {
  presetId: 'wireframe-mono' | 'slate-corporate' | 'warm-paper' | 'high-contrast' | 'custom';
  darkMode: boolean;
  navMode: NavModePreset;
  capsulePosition: CapsulePositionPreset;
  cardLayout: CardLayoutPreset;
  cardSurface: CardSurfacePreset;
  tableStyle: TableStylePreset;
  buttonRadius: ButtonRadiusPreset;
  pinPadStyle: PinPadStylePreset;
  borderThickness: '1px' | '2px';
  dataViews: {
    members: DataViewMode;
    logs: DataViewMode;
    reports: DataViewMode;
  };
  displayFont:
    | 'Plus Jakarta Sans'
    | 'Outfit'
    | 'Bricolage Grotesque'
    | 'Manrope'
    | 'JetBrains Mono';
  bodyFont: 'DM Sans' | 'Plus Jakarta Sans' | 'Manrope' | 'Public Sans';
  colors: {
    accent: string;
    bg: string;
    surface: string;
    headingPrimary: string;
    headingSection: string;
    headingSub: string;
  };
  orgTitle: string;
  orgSubtitle: string;
  showClock: boolean;
  showClockSeconds: boolean;
  clockFormat: '24h' | '12h';
  showOrgLogo: boolean;
  showDashboardKpi: boolean;
  showStatusBadges: boolean;
  sidebarItems: SidebarItemConfig[];
}

export interface SavedThemeVersion {
  id: string;
  name: string;
  updatedAt: string;
  note: string;
  config: ThemeConfig;
}

export interface ThemeBundle {
  activeVersionId: string;
  versions: SavedThemeVersion[];
}

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  presetId: 'wireframe-mono',
  darkMode: false,
  navMode: 'sidebar',
  capsulePosition: 'bottom',
  cardLayout: 'classic',
  cardSurface: 'bordered',
  tableStyle: 'minimal',
  buttonRadius: 'rounded',
  pinPadStyle: 'outline',
  borderThickness: '1px',
  dataViews: {
    members: 'table',
    logs: 'table',
    reports: 'table',
  },
  displayFont: 'Plus Jakarta Sans',
  bodyFont: 'DM Sans',
  colors: {
    accent: '#0F172A',
    bg: '#FFFFFF',
    surface: '#F8FAFC',
    headingPrimary: '#0F172A',
    headingSection: '#1E293B',
    headingSub: '#475569',
  },
  orgTitle: 'Open Attendance',
  orgSubtitle: 'Panel Absensi',
  showClock: true,
  showClockSeconds: true,
  clockFormat: '24h',
  showOrgLogo: true,
  showDashboardKpi: true,
  showStatusBadges: true,
  sidebarItems: [
    { id: 'dashboard', label: 'Dashboard', visible: true },
    { id: 'members', label: 'Anggota', visible: true },
    { id: 'logs', label: 'Riwayat', visible: true },
    { id: 'reports', label: 'Rekap', visible: true },
    { id: 'requests', label: 'Pengajuan & Izin', visible: true },
    { id: 'theme', label: 'Editor Tampilan', visible: true },
    { id: 'user_portal', label: 'Portal User', visible: true },
    { id: 'kiosk', label: 'Layar Kiosk', visible: true },
    { id: 'schedule_sop', label: 'Jadwal & SOP', visible: true },
    { id: 'settings', label: 'Pengaturan', visible: true },
  ],
};

export const DEFAULT_THEME_BUNDLE: ThemeBundle = {
  activeVersionId: 'ver-default',
  versions: [
    {
      id: 'ver-default',
      name: 'Bawaan Monokrom (Wireframe)',
      updatedAt: new Date().toISOString(),
      note: 'Tema awal hitam-putih kontras tinggi sesuai PRD',
      config: DEFAULT_THEME_CONFIG,
    },
  ],
};

export const THEME_PRESETS: Record<
  Exclude<ThemeConfig['presetId'], 'custom'>,
  { name: string; description: string; patch: Partial<ThemeConfig> }
> = {
  'wireframe-mono': {
    name: 'Wireframe Monokrom',
    description: 'Garis tegas hitam-putih sesuai cetak biru PRD.',
    patch: {
      presetId: 'wireframe-mono',
      darkMode: false,
      cardLayout: 'classic',
      cardSurface: 'bordered',
      tableStyle: 'bordered',
      buttonRadius: 'sharp',
      pinPadStyle: 'outline',
      borderThickness: '1px',
      colors: {
        accent: '#0F172A',
        bg: '#FFFFFF',
        surface: '#F8FAFC',
        headingPrimary: '#0F172A',
        headingSection: '#1E293B',
        headingSub: '#475569',
      },
    },
  },
  'slate-corporate': {
    name: 'Slate Korporat',
    description: 'Nuansa biru tua tenang dengan header gradient halus.',
    patch: {
      presetId: 'slate-corporate',
      darkMode: false,
      cardLayout: 'gradient',
      cardSurface: 'elevated',
      tableStyle: 'striped',
      buttonRadius: 'rounded',
      pinPadStyle: 'filled',
      borderThickness: '1px',
      colors: {
        accent: '#1D4ED8',
        bg: '#FFFFFF',
        surface: '#F1F5F9',
        headingPrimary: '#0F172A',
        headingSection: '#1E3A8A',
        headingSub: '#475569',
      },
    },
  },
  'warm-paper': {
    name: 'Kertas Editorial',
    description: 'Latar hangat dengan layout split rapi dan sudut lembut.',
    patch: {
      presetId: 'warm-paper',
      darkMode: false,
      cardLayout: 'split',
      cardSurface: 'flat',
      tableStyle: 'minimal',
      buttonRadius: 'soft',
      pinPadStyle: 'minimal',
      borderThickness: '1px',
      colors: {
        accent: '#18181B',
        bg: '#FAFAF9',
        surface: '#F5F5F4',
        headingPrimary: '#18181B',
        headingSection: '#27272A',
        headingSub: '#52525B',
      },
    },
  },
  'high-contrast': {
    name: 'Mode Gelap Kontras',
    description: 'Latar gelap kontras tinggi untuk kiosk malam atau ruang redup.',
    patch: {
      presetId: 'high-contrast',
      darkMode: true,
      cardLayout: 'classic',
      cardSurface: 'bordered',
      tableStyle: 'compact',
      buttonRadius: 'rounded',
      pinPadStyle: 'outline',
      borderThickness: '2px',
      colors: {
        accent: '#F8FAFC',
        bg: '#0B1120',
        surface: '#0F172A',
        headingPrimary: '#F8FAFC',
        headingSection: '#E2E8F0',
        headingSub: '#94A3B8',
      },
    },
  },
};

export function mergeThemeConfig(partial?: Partial<ThemeConfig> | null): ThemeConfig {
  if (!partial) return DEFAULT_THEME_CONFIG;
  let mergedSidebarItems = DEFAULT_THEME_CONFIG.sidebarItems;
  if (Array.isArray(partial.sidebarItems) && partial.sidebarItems.length > 0) {
    const existingIds = new Set(partial.sidebarItems.map((item) => item.id));
    const missing = DEFAULT_THEME_CONFIG.sidebarItems.filter((item) => !existingIds.has(item.id));
    if (missing.length > 0) {
      const next = [...partial.sidebarItems];
      const settingsIdx = next.findIndex((i) => i.id === 'settings');
      if (settingsIdx >= 0) {
        next.splice(settingsIdx, 0, ...missing);
      } else {
        next.push(...missing);
      }
      mergedSidebarItems = next;
    } else {
      mergedSidebarItems = partial.sidebarItems;
    }
  }

  return {
    ...DEFAULT_THEME_CONFIG,
    ...partial,
    colors: {
      ...DEFAULT_THEME_CONFIG.colors,
      ...(partial.colors || {}),
    },
    dataViews: {
      ...DEFAULT_THEME_CONFIG.dataViews,
      ...(partial.dataViews || {}),
    },
    sidebarItems: mergedSidebarItems,
  };
}

function getReadableContrastText(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#FFFFFF';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#0F172A' : '#FFFFFF';
}

const INLINE_THEME_VARS = [
  '--font-display',
  '--font-sans',
  '--border-width',
  '--radius-sm',
  '--radius-md',
  '--radius-lg',
  '--color-bg',
  '--color-surface',
  '--color-surface-elevated',
  '--color-surface-muted',
  '--color-accent',
  '--color-accent-hover',
  '--color-accent-text',
  '--color-h1',
  '--color-h2',
  '--color-h3',
  '--color-h4',
  '--color-h5',
  '--color-h6',
] as const;

export function applyAslabThemeFlag(enabled: boolean): void {
  const root = document.documentElement;
  if (enabled) {
    root.setAttribute('data-aslab-theme', 'true');
    for (const v of INLINE_THEME_VARS) {
      root.style.removeProperty(v);
    }
  } else {
    root.removeAttribute('data-aslab-theme');
  }
}

export function applyThemeToDocument(config: ThemeConfig): void {
  const root = document.documentElement;
  if (root.getAttribute('data-aslab-theme') === 'true') {
    for (const v of INLINE_THEME_VARS) {
      root.style.removeProperty(v);
    }
    return;
  }

  const hasColorModeOverride =
    typeof window !== 'undefined' && Boolean(window.localStorage.getItem('oa_color_mode_override'));
  if (!hasColorModeOverride) {
    const hour = new Date().getHours();
    root.classList.toggle('dark', config.darkMode || hour < 6 || hour >= 18);
  }

  root.style.setProperty('--font-display', `"${config.displayFont}", ui-sans-serif, system-ui, sans-serif`);
  root.style.setProperty('--font-sans', `"${config.bodyFont}", ui-sans-serif, system-ui, sans-serif`);
  root.style.setProperty('--border-width', config.borderThickness);

  const radiusMap: Record<ButtonRadiusPreset, { sm: string; md: string; lg: string }> = {
    sharp: { sm: '0.125rem', md: '0.125rem', lg: '0.25rem' },
    rounded: { sm: '0.375rem', md: '0.5rem', lg: '0.75rem' },
    soft: { sm: '0.5rem', md: '0.75rem', lg: '1rem' },
  };
  const r = radiusMap[config.buttonRadius];
  root.style.setProperty('--radius-sm', r.sm);
  root.style.setProperty('--radius-md', r.md);
  root.style.setProperty('--radius-lg', r.lg);

  if (config.darkMode) {
    root.style.setProperty('--color-bg', '#0B1120');
    root.style.setProperty('--color-surface', '#0F172A');
    root.style.setProperty('--color-surface-elevated', '#111A2E');
    root.style.setProperty('--color-surface-muted', '#1E293B');
    const accent = config.colors.accent === '#0F172A' ? '#F8FAFC' : config.colors.accent;
    root.style.setProperty('--color-accent', accent);
    root.style.setProperty('--color-accent-text', getReadableContrastText(accent));

    const adaptDark = (hex: string, fallback: string) =>
      getReadableContrastText(hex) === '#FFFFFF' ? fallback : hex;

    const p = adaptDark(config.colors.headingPrimary, '#F8FAFC');
    const s = adaptDark(config.colors.headingSection, '#E2E8F0');
    const sub = adaptDark(config.colors.headingSub, '#94A3B8');

    root.style.setProperty('--color-h1', p);
    root.style.setProperty('--color-h2', p);
    root.style.setProperty('--color-h3', s);
    root.style.setProperty('--color-h4', s);
    root.style.setProperty('--color-h5', sub);
    root.style.setProperty('--color-h6', sub);
  } else {
    root.style.setProperty('--color-bg', config.colors.bg);
    root.style.setProperty('--color-surface', config.colors.surface);
    root.style.setProperty('--color-surface-elevated', config.colors.bg);
    root.style.setProperty('--color-surface-muted', '#F1F5F9');
    root.style.setProperty('--color-accent', config.colors.accent);
    root.style.setProperty('--color-accent-text', getReadableContrastText(config.colors.accent));

    root.style.setProperty('--color-h1', config.colors.headingPrimary);
    root.style.setProperty('--color-h2', config.colors.headingPrimary);
    root.style.setProperty('--color-h3', config.colors.headingSection);
    root.style.setProperty('--color-h4', config.colors.headingSection);
    root.style.setProperty('--color-h5', config.colors.headingSub);
    root.style.setProperty('--color-h6', config.colors.headingSub);
  }
}
