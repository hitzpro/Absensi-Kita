export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export const WEEKDAY_OPTIONS: Array<{ key: WeekdayKey; short: string; label: string }> = [
  { key: 'mon', short: 'Sen', label: 'Senin' },
  { key: 'tue', short: 'Sel', label: 'Selasa' },
  { key: 'wed', short: 'Rab', label: 'Rabu' },
  { key: 'thu', short: 'Kam', label: 'Kamis' },
  { key: 'fri', short: 'Jum', label: 'Jumat' },
  { key: 'sat', short: 'Sab', label: 'Sabtu' },
  { key: 'sun', short: 'Min', label: 'Minggu' },
];

export type SopRuleCategory = 'late' | 'absent' | 'missing_checkout' | 'custom';

export const SOP_CATEGORY_LABELS: Record<SopRuleCategory, string> = {
  late: 'Keterlambatan',
  absent: 'Tanpa Keterangan (Alpha)',
  missing_checkout: 'Lupa Absen Pulang',
  custom: 'Aturan Kustom',
};

export interface SopRuleItem {
  id: string;
  title: string;
  category: SopRuleCategory;
  threshold: string;
  sanction: string;
  points: number;
  active: boolean;
}

export interface OperationalScheduleConfig {
  activeDays: Record<WeekdayKey, boolean>;
  openTime: string;
  workStartTime: string;
  lateToleranceMinutes: number;
  closeTime: string;
  isHolidayOverride: boolean;
  holidayNote: string;
  enforceClosedState: boolean;
}

export interface ScheduleSopConfig {
  schedule: OperationalScheduleConfig;
  sopRules: SopRuleItem[];
}

export const DEFAULT_SCHEDULE_SOP_CONFIG: ScheduleSopConfig = {
  schedule: {
    activeDays: {
      mon: true,
      tue: true,
      wed: true,
      thu: true,
      fri: true,
      sat: false,
      sun: false,
    },
    openTime: '07:00',
    workStartTime: '08:00',
    lateToleranceMinutes: 15,
    closeTime: '18:00',
    isHolidayOverride: false,
    holidayNote: 'Hari Libur Nasional / Operasional Tutup',
    enforceClosedState: true,
  },
  sopRules: [
    {
      id: 'sop-late-minor',
      title: 'Terlambat Ringan',
      category: 'late',
      threshold: '> 15 menit',
      sanction: 'Catatan telat',
      points: 5,
      active: true,
    },
    {
      id: 'sop-late-major',
      title: 'Terlambat Berat',
      category: 'late',
      threshold: '> 45 menit',
      sanction: 'Teguran lisan',
      points: 15,
      active: true,
    },
    {
      id: 'sop-missing-out',
      title: 'Lupa Absen Pulang',
      category: 'missing_checkout',
      threshold: 'Tanpa tap pulang',
      sanction: 'Wajib koreksi',
      points: 10,
      active: true,
    },
    {
      id: 'sop-alpha',
      title: 'Alpha',
      category: 'absent',
      threshold: 'Tidak hadir tanpa izin',
      sanction: 'Surat peringatan',
      points: 25,
      active: true,
    },
  ],
};

export function mergeScheduleSopConfig(
  partial?: Partial<ScheduleSopConfig> | null
): ScheduleSopConfig {
  if (!partial) return DEFAULT_SCHEDULE_SOP_CONFIG;

  return {
    schedule: {
      ...DEFAULT_SCHEDULE_SOP_CONFIG.schedule,
      ...(partial.schedule || {}),
      activeDays: {
        ...DEFAULT_SCHEDULE_SOP_CONFIG.schedule.activeDays,
        ...(partial.schedule?.activeDays || {}),
      },
    },
    sopRules:
      Array.isArray(partial.sopRules) && partial.sopRules.length > 0
        ? partial.sopRules
        : DEFAULT_SCHEDULE_SOP_CONFIG.sopRules,
  };
}

export function getCurrentWeekdayKey(date = new Date()): WeekdayKey {
  const keys: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return keys[date.getDay()];
}

export function formatIndonesianDayDate(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(`${input}T00:00:00`) : input;
  if (Number.isNaN(date.getTime())) return String(input);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function summarizeActiveDays(activeDays: Record<WeekdayKey, boolean>): string {
  const active = WEEKDAY_OPTIONS.filter((d) => activeDays[d.key]).map((d) => d.short);
  if (active.length === 0) return 'Tidak ada hari aktif';
  if (active.length === 7) return 'Setiap Hari';
  return active.join(', ');
}
