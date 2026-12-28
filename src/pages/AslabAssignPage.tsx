import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  RefreshCw,
  RotateCcw,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import {
  ScheduleImportCard,
  type ScheduleState,
  type StoredScheduleSlot,
} from '../components/ScheduleImportCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SegmentedSwitch } from '../components/ui/SegmentedSwitch';
import {
  AssignSkeleton,
  NoInternetState,
  useMinShimmer,
  useOfflineTimeout,
} from '../components/ui/Skeleton';
import { StoryIllustration } from '../components/ui/StoryIllustration';
import { Table, type TableColumn } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { useRefreshCooldown } from '../hooks/useRefreshCooldown';
import {
  ASLAB_ALL_SHIFTS,
  distributeLabRows,
  evaluateShiftLateness,
  extractBackupHelperName,
  formatAslabCopyText,
  getActiveShiftsForDate,
  getAslabShiftKey,
  parseTimeToMinutes,
  type AslabAttendanceEntry,
  type AslabDailyArchive,
  type AslabRole,
  type AslabSettings,
  type AslabShiftMember,
} from '../config/aslabConfig';
import type { ScheduleSopConfig } from '../config/scheduleSopConfig';
import { apiRequest, ApiError } from '../services/api';
import {
  fetchAndCache,
  getCachedData,
  invalidateCache,
  invalidateCachePrefix,
  setCachedData,
} from '../services/clientCache';

interface AslabDayStateResponse {
  todayDate: string;
  date: string;
  dayLabel: string;
  isToday: boolean;
  serverTimeLabel: string;
  serverNowMinutes: number;
  currentServerShiftNumber: number | null;
  isOutsideShiftHours?: boolean;
  settings: AslabSettings;
  allMembers: Array<{
    id: number;
    name: string;
    code: string;
    username?: string;
    isAdmin?: boolean;
    isActive: boolean;
  }>;
  attendances: AslabAttendanceEntry[];
  archive: AslabDailyArchive;
}

type DraftRole = AslabRole | '';
type AttendeeFilterMode = 'all' | 'present' | 'late' | 'absent';

interface InlineOverride {
  role?: DraftRole;
  isBackup?: boolean;
  note?: string;
  rowLabel?: string;
}

interface AttendeeTableRow {
  memberId: number;
  name: string;
  code: string;
  hasCheckedIn: boolean;
  checkInTime: string;
  checkInShiftNumber: number | null;
  scheduledShiftNumbers: number[];
  isLate: boolean;
  lateByMinutes: number;
  alreadyPjlToday: boolean;
  role: DraftRole;
  isBackup: boolean;
  note: string;
  rowLabel: string;
  assigned?: AslabShiftMember;
}

const LOCAL_ARCHIVE_PREFIX = 'oa_aslab_archive_';

function saveLocalArchiveBackup(archive: AslabDailyArchive): void {
  try {
    window.localStorage.setItem(`${LOCAL_ARCHIVE_PREFIX}${archive.date}`, JSON.stringify(archive));
  } catch {
    // ignore storage quota errors
  }
}

function resolveShiftNumberFromCheckIn(checkInTime: string | undefined): number | null {
  const mins = parseTimeToMinutes(checkInTime);
  if (mins === null) return null;
  if (mins < ASLAB_ALL_SHIFTS[0].startMinutes) return 1;
  for (const s of ASLAB_ALL_SHIFTS) {
    if (mins >= s.startMinutes && mins < s.endMinutes) return s.shiftNumber;
  }
  return ASLAB_ALL_SHIFTS[ASLAB_ALL_SHIFTS.length - 1].shiftNumber;
}

function formatRoleBadge(role: AslabRole, rowLabel: string): string {
  if (role === 'PJ') return 'PJ';
  if (role === 'PJL') return 'PJL';
  return rowLabel.trim() ? `Baris ${rowLabel.trim()}` : 'Penilai';
}

export interface AslabAssignPageProps {
  scheduleConfig?: ScheduleSopConfig;
  externalDate?: string;
  onConsumeExternalDate?: () => void;
}

export function AslabAssignPage({
  scheduleConfig,
  externalDate,
  onConsumeExternalDate,
}: AslabAssignPageProps) {
  const { pushToast } = useToast();
  const isOnline = useOnlineStatus();
  const offlineTimedOut = useOfflineTimeout(isOnline, 5000);
  const { tryRefresh, isCoolingDown, remainingSeconds } = useRefreshCooldown(4000);

  const [activeTab, setActiveTab] = useState<'main' | 'assistants'>('main');

  useEffect(() => {
    const handleTourTab = (e: Event) => {
      const detail = (e as CustomEvent<'main' | 'assistants'>).detail;
      if (detail === 'main' || detail === 'assistants') {
        setActiveTab(detail);
      }
    };
    window.addEventListener('oa:tour-assign-tab', handleTourTab);
    return () => window.removeEventListener('oa:tour-assign-tab', handleTourTab);
  }, []);
  const [selectedDate, setSelectedDate] = useState<string | undefined>(externalDate);
  const initialCacheKey = `aslab_day:${externalDate || 'today'}`;
  const [dayState, setDayState] = useState<AslabDayStateResponse | null>(() =>
    getCachedData<AslabDayStateResponse>(initialCacheKey)
  );
  const [loading, setLoading] = useState(() => !getCachedData(initialCacheKey));
  const showSkeleton = useMinShimmer(loading, 1200);
  const [scheduleState, setScheduleState] = useState<ScheduleState | null>(null);

  const [selectedShiftNum, setSelectedShiftNum] = useState<number | null>(null);
  const lastAutoShiftDateRef = useRef<string | null>(null);
  const [attendeeFilter, setAttendeeFilter] = useState<AttendeeFilterMode>('all');
  const [inlineOverrides, setInlineOverrides] = useState<Record<number, InlineOverride>>({});
  const autoPenilaiIdsRef = useRef<Set<number>>(new Set());

  const [pendingCompleteShift, setPendingCompleteShift] = useState<{
    shiftNumber: number;
    nextCompleted: boolean;
  } | null>(null);
  const [savingCompleteShift, setSavingCompleteShift] = useState(false);

  // Confirm Assign Modal state
  const [confirmAssignOpen, setConfirmAssignOpen] = useState(false);
  const [rowsCount, setRowsCount] = useState<number>(5);
  const [includeAbsentInConfirm, setIncludeAbsentInConfirm] = useState(false);
  const [savingShift, setSavingShift] = useState(false);
  const [copied, setCopied] = useState(false);

  // Backup picker modal state (directly picks backup assistant for Belum Hadir rows)
  const [settingsRow, setSettingsRow] = useState<AttendeeTableRow | null>(null);
  const [selectedBackupByName, setSelectedBackupByName] = useState('');
  const [backupSearchQuery, setBackupSearchQuery] = useState('');

  useEffect(() => {
    if (externalDate) {
      setSelectedDate(externalDate);
      setActiveTab('main');
      onConsumeExternalDate?.();
    }
  }, [externalDate, onConsumeExternalDate]);

  const loadSchedules = useCallback(async () => {
    try {
      const res = await apiRequest<ScheduleState>('/aslab/schedules');
      setScheduleState(res.data);
    } catch {
      // ignore if not yet populated
    }
  }, []);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const applyLoadedDayState = useCallback(
    (data: AslabDayStateResponse) => {
      setDayState(data);
      const nextSchedule = getActiveShiftsForDate(data.date, data.settings.completedShifts);
      const isNewDate = lastAutoShiftDateRef.current !== data.date;

      if (isNewDate) {
        lastAutoShiftDateRef.current = data.date;
        if (data.currentServerShiftNumber === null || nextSchedule.shifts.length === 0) {
          setSelectedShiftNum(null);
        } else {
          const serverShiftValid = nextSchedule.shifts.some(
            (s) => s.shiftNumber === data.currentServerShiftNumber
          );
          setSelectedShiftNum(serverShiftValid ? data.currentServerShiftNumber : null);
        }
      } else if (
        selectedShiftNum !== null &&
        !nextSchedule.shifts.some((s) => s.shiftNumber === selectedShiftNum)
      ) {
        setSelectedShiftNum(
          data.currentServerShiftNumber !== null &&
            nextSchedule.shifts.some((s) => s.shiftNumber === data.currentServerShiftNumber)
            ? data.currentServerShiftNumber
            : null
        );
      }
    },
    [selectedShiftNum]
  );

  const loadDayData = useCallback(
    async (targetDate?: string, force = false) => {
      const cacheKey = `aslab_day:${targetDate || 'today'}`;
      const cached = !force ? getCachedData<AslabDayStateResponse>(cacheKey) : null;
      if (cached) {
        applyLoadedDayState(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }
      try {
        const query = targetDate ? `?date=${encodeURIComponent(targetDate)}` : '';
        const res = await fetchAndCache<AslabDayStateResponse>(cacheKey, `/aslab/day${query}`, {
          force,
        });
        applyLoadedDayState(res.data);
      } catch (err) {
        if (!cached) {
          pushToast({
            type: 'error',
            title: 'Gagal memuat data Assign Aslab',
            message: err instanceof ApiError ? err.message : undefined,
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [applyLoadedDayState, pushToast]
  );

  useEffect(() => {
    void loadDayData(selectedDate);
    if (selectedDate) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadDayData(undefined, true);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [loadDayData, selectedDate]);

  // Reset inline overrides when switching shifts or date
  useEffect(() => {
    setInlineOverrides({});
    autoPenilaiIdsRef.current.clear();
  }, [selectedShiftNum, dayState?.date]);

  const scheduleInfo = useMemo(
    () =>
      getActiveShiftsForDate(
        dayState?.date || new Date().toISOString().slice(0, 10),
        dayState?.settings.completedShifts
      ),
    [dayState?.date, dayState?.settings.completedShifts]
  );

  const isCustomHoliday = Boolean(
    dayState?.isToday && scheduleConfig?.schedule.isHolidayOverride
  );
  const isHolidayDay = scheduleInfo.isHoliday || isCustomHoliday;

  const isOutsideShiftView = selectedShiftNum === null;

  const currentShiftDef = useMemo(
    () =>
      selectedShiftNum === null
        ? null
        : scheduleInfo.shifts.find((s) => s.shiftNumber === selectedShiftNum) || null,
    [scheduleInfo.shifts, selectedShiftNum]
  );

  const isBreakShift = Boolean(currentShiftDef?.isBreak);

  const savedCurrentShift = useMemo(
    () =>
      dayState && selectedShiftNum !== null
        ? dayState.archive.shifts[String(selectedShiftNum)] ?? null
        : null,
    [dayState, selectedShiftNum]
  );

  const isCurrentShiftSaved = Boolean(savedCurrentShift && savedCurrentShift.members.length > 0);

  const hasLaterSavedShift = useMemo(() => {
    if (!dayState || selectedShiftNum === null) return false;
    return Object.entries(dayState.archive.shifts || {}).some(
      ([k, shift]) => Number(k) > selectedShiftNum && shift.members.length > 0
    );
  }, [dayState, selectedShiftNum]);

  const isShiftLocked = useMemo(() => {
    if (!dayState) return true;
    if (selectedShiftNum === null) return true;
    if (isBreakShift) return true;
    if (!dayState.isToday) return true;
    if (hasLaterSavedShift) return true;
    if (
      dayState.currentServerShiftNumber !== null &&
      selectedShiftNum < dayState.currentServerShiftNumber &&
      isCurrentShiftSaved
    ) {
      return true;
    }
    return false;
  }, [dayState, hasLaterSavedShift, isBreakShift, isCurrentShiftSaved, selectedShiftNum]);

  // Set of memberIds who were ALREADY assigned as PJL in OTHER shifts today
  const usedPjlElsewhereSet = useMemo(() => {
    const set = new Set<number>();
    if (!dayState) return set;
    for (const [k, shift] of Object.entries(dayState.archive.shifts || {})) {
      if (selectedShiftNum !== null && Number(k) === selectedShiftNum) continue;
      for (const m of shift.members) {
        if (m.role === 'PJL') {
          set.add(m.memberId);
        }
      }
    }
    return set;
  }, [dayState, selectedShiftNum]);

  // Schedule slots for the active date's weekday (e.g. 'mon'..'sat')
  const todayScheduledSlots = useMemo(() => {
    const dayKey = scheduleInfo.weekdayKey;
    return (scheduleState?.slots || []).filter((s) => s.dayKey === dayKey);
  }, [scheduleInfo.weekdayKey, scheduleState?.slots]);

  // Build merged table rows: ALL assistants scheduled for this day + anyone who checked in + anyone saved
  const attendeeTableRows = useMemo<AttendeeTableRow[]>(() => {
    if (!dayState || !currentShiftDef) return [];

    const limit = dayState.settings.lateLimitMinutes;
    const assignedMap = new Map<number, AslabShiftMember>();
    for (const m of savedCurrentShift?.members || []) {
      assignedMap.set(m.memberId, m);
    }

    const attMap = new Map<
      number,
      AslabAttendanceEntry & {
        isLate: boolean;
        lateByMinutes: number;
        checkedInAfterShift: boolean;
      }
    >();
    for (const a of dayState.attendances) {
      const ev = evaluateShiftLateness(a.checkInTime, currentShiftDef, limit);
      attMap.set(a.memberId, { ...a, ...ev });
    }

    // Group schedule slots by memberId
    const schedMap = new Map<number, StoredScheduleSlot[]>();
    for (const slot of todayScheduledSlots) {
      const list = schedMap.get(slot.memberId) || [];
      list.push(slot);
      schedMap.set(slot.memberId, list);
    }

    const memberMetaMap = new Map<number, { name: string; code: string }>();
    for (const m of dayState.allMembers) {
      memberMetaMap.set(m.id, { name: m.name, code: m.code });
    }

    const orderedIds: number[] = [];
    const seen = new Set<number>();
    const pushId = (id: number) => {
      if (!seen.has(id)) {
        seen.add(id);
        orderedIds.push(id);
      }
    };

    // 1. Scheduled specifically for the active shift
    for (const slot of todayScheduledSlots) {
      if (slot.shiftNumber === currentShiftDef.shiftNumber) {
        pushId(slot.memberId);
      }
    }
    // 2. Checked-in attendees (not after shift ended)
    for (const a of dayState.attendances) {
      const ev = attMap.get(a.memberId);
      if (ev && !ev.checkedInAfterShift) {
        pushId(a.memberId);
      }
    }
    // 3. Other assistants scheduled on this day
    for (const slot of todayScheduledSlots) {
      pushId(slot.memberId);
    }
    // 4. Saved shift members
    for (const m of savedCurrentShift?.members || []) {
      pushId(m.memberId);
    }

    return orderedIds.map((memberId) => {
      const schedSlots = (schedMap.get(memberId) || []).sort(
        (a, b) => a.shiftNumber - b.shiftNumber
      );
      const primarySlot =
        schedSlots.find((s) => s.shiftNumber === currentShiftDef.shiftNumber) || schedSlots[0];
      const att = attMap.get(memberId);
      const assigned = assignedMap.get(memberId);
      const meta = memberMetaMap.get(memberId);
      const override = inlineOverrides[memberId];

      const hasCheckedIn = Boolean(att && att.checkInTime && !att.checkedInAfterShift);
      const checkInTime = hasCheckedIn ? att!.checkInTime : assigned?.checkInTime || '';
      const checkInShiftNumber = checkInTime ? resolveShiftNumberFromCheckIn(checkInTime) : null;

      const role: DraftRole =
        override?.role !== undefined ? override.role : assigned?.role || '';

      const isBackup =
        override?.isBackup !== undefined ? override.isBackup : Boolean(assigned?.isBackup);
      const note = override?.note !== undefined ? override.note : assigned?.note || '';
      const rowLabel =
        override?.rowLabel !== undefined ? override.rowLabel : assigned?.rowLabel || '';

      return {
        memberId,
        name:
          meta?.name || att?.name || primarySlot?.memberName || assigned?.name || `Asisten #${memberId}`,
        code: meta?.code || att?.code || assigned?.code || String(memberId),
        hasCheckedIn: Boolean(hasCheckedIn || assigned?.checkInTime),
        checkInTime,
        checkInShiftNumber,
        scheduledShiftNumbers: schedSlots.map((s) => s.shiftNumber),
        isLate: hasCheckedIn ? Boolean(att?.isLate) : false,
        lateByMinutes: hasCheckedIn ? att?.lateByMinutes || 0 : 0,
        alreadyPjlToday: usedPjlElsewhereSet.has(memberId),
        role,
        isBackup,
        note,
        rowLabel,
        assigned,
      };
    });
  }, [
    currentShiftDef,
    dayState,
    inlineOverrides,
    savedCurrentShift,
    todayScheduledSlots,
    usedPjlElsewhereSet,
  ]);

  const filterCounts = useMemo(() => {
    const present = attendeeTableRows.filter((r) => r.hasCheckedIn && !r.isLate).length;
    const late = attendeeTableRows.filter((r) => r.isLate).length;
    const absent = attendeeTableRows.filter((r) => !r.hasCheckedIn).length;
    return { all: attendeeTableRows.length, present, late, absent };
  }, [attendeeTableRows]);

  const filteredTableRows = useMemo(() => {
    if (attendeeFilter === 'present') {
      return attendeeTableRows.filter((r) => r.hasCheckedIn && !r.isLate);
    }
    if (attendeeFilter === 'late') {
      return attendeeTableRows.filter((r) => r.isLate);
    }
    if (attendeeFilter === 'absent') {
      return attendeeTableRows.filter((r) => !r.hasCheckedIn);
    }
    return attendeeTableRows;
  }, [attendeeFilter, attendeeTableRows]);

  const maxAssign = dayState?.settings.maxAssignPerShift ?? 6;

  // Build auto-assigned finalized members list for Confirm Modal preview & save
  const buildFinalizedMembers = useCallback(
    (targetRows: number, includeAbsent: boolean): AslabShiftMember[] => {
      if (!dayState) return [];

      // Candidate pool:
      // - All on-time checked-in assistants
      // - Absent assistants explicitly flagged isBackup (late assistants CANNOT be backed up)
      // - Optionally other absent scheduled assistants (when includeAbsent=true)
      const candidates = attendeeTableRows.filter((row) => {
        if (!row.hasCheckedIn && row.isBackup) return true;
        if (row.hasCheckedIn && !row.isLate) return true;
        if (!row.hasCheckedIn && includeAbsent) return true;
        return false;
      });

      const pool = candidates.slice(0, maxAssign);
      if (pool.length === 0) return [];

      // Rotate PJ fairly across shifts today for anyone whose role isn't set yet
      const pjCounts = new Map<number, number>();
      for (const [k, shift] of Object.entries(dayState.archive.shifts || {})) {
        if (Number(k) === selectedShiftNum) continue;
        for (const m of shift.members) {
          if (m.role === 'PJ') {
            pjCounts.set(m.memberId, (pjCounts.get(m.memberId) || 0) + 1);
          }
        }
      }

      // Copy roles first (respect inline edits & schedule defaults)
      let hasPj = pool.some((m) => m.role === 'PJ');
      let hasPjl = pool.some((m) => m.role === 'PJL');

      const draft = pool.map((m) => ({
        memberId: m.memberId,
        name: m.name,
        code: m.code,
        role: m.role,
        rowLabel: m.rowLabel,
        isBackup: m.isBackup,
        note: m.note,
        checkInTime: m.checkInTime || undefined,
      }));

      // Auto-assign any member whose role is still empty
      const emptyIndexes = draft
        .map((m, idx) => (!m.role ? idx : -1))
        .filter((idx) => idx >= 0);

      if (!hasPj && emptyIndexes.length > 0) {
        emptyIndexes.sort(
          (a, b) => (pjCounts.get(draft[a].memberId) || 0) - (pjCounts.get(draft[b].memberId) || 0)
        );
        const pickIdx = emptyIndexes.shift()!;
        draft[pickIdx].role = 'PJ';
        hasPj = true;
      }

      if (!hasPjl && emptyIndexes.length > 0) {
        const pjlPos = emptyIndexes.findIndex(
          (idx) => !usedPjlElsewhereSet.has(draft[idx].memberId)
        );
        if (pjlPos !== -1) {
          const [pickIdx] = emptyIndexes.splice(pjlPos, 1);
          draft[pickIdx].role = 'PJL';
          hasPjl = true;
        }
      }

      for (const idx of emptyIndexes) {
        draft[idx].role = 'PENILAI';
      }

      // Automatically distribute lab rows across PENILAI members
      const penilaiIndexes: number[] = [];
      draft.forEach((m, idx) => {
        if (m.role === 'PENILAI') penilaiIndexes.push(idx);
      });
      const autoLabels = distributeLabRows(targetRows, penilaiIndexes.length);

      return draft.map((m, idx) => {
        const role = (m.role || 'PENILAI') as AslabRole;
        if (role !== 'PENILAI') {
          return { ...m, role, rowLabel: '' };
        }
        const pIdx = penilaiIndexes.indexOf(idx);
        // Preserve custom rowLabel only if explicitly edited via 3-dots modal
        const customEdited = inlineOverrides[m.memberId]?.rowLabel;
        const finalLabel =
          customEdited !== undefined && customEdited.trim()
            ? customEdited.trim()
            : autoLabels[pIdx] ?? '';
        return { ...m, role, rowLabel: finalLabel };
      });
    },
    [attendeeTableRows, dayState, inlineOverrides, maxAssign, selectedShiftNum, usedPjlElsewhereSet]
  );

  const absentCountInTable = useMemo(
    () => attendeeTableRows.filter((r) => !r.hasCheckedIn && !r.isBackup).length,
    [attendeeTableRows]
  );

  const previewFinalizedMembers = useMemo(
    () => (confirmAssignOpen ? buildFinalizedMembers(rowsCount, includeAbsentInConfirm) : []),
    [buildFinalizedMembers, confirmAssignOpen, includeAbsentInConfirm, rowsCount]
  );

  const handleInlineRoleChange = useCallback(
    (memberId: number, role: DraftRole) => {
      if (role === 'PJL' && usedPjlElsewhereSet.has(memberId)) {
        pushToast({
          type: 'warning',
          title: 'Sudah menjadi PJL hari ini',
          message: 'Asisten ini sudah menjadi PJL pada shift lain hari ini (maks. 1x per hari).',
        });
      }

      setInlineOverrides((prev) => {
        const eligibleRows = attendeeTableRows.filter((r) => r.hasCheckedIn && !r.isLate);
        const roleMap = new Map<number, DraftRole>();
        for (const r of eligibleRows) {
          roleMap.set(r.memberId, r.role);
        }

        const previousRole = roleMap.get(memberId) || '';
        const autoIds = new Set(autoPenilaiIdsRef.current);

        if (role === 'PJ' || role === 'PJL') {
          const otherUnique: DraftRole = role === 'PJ' ? 'PJL' : 'PJ';
          const hasOtherUnique = eligibleRows.some(
            (r) => r.memberId !== memberId && roleMap.get(r.memberId) === otherUnique
          );
          // Displace any existing holder of the same unique role
          for (const r of eligibleRows) {
            if (r.memberId !== memberId && roleMap.get(r.memberId) === role) {
              roleMap.set(r.memberId, hasOtherUnique ? 'PENILAI' : '');
              if (hasOtherUnique) {
                autoIds.add(r.memberId);
              } else {
                autoIds.delete(r.memberId);
              }
            }
          }
          roleMap.set(memberId, role);
          autoIds.delete(memberId);
        } else if (role === '') {
          roleMap.set(memberId, '');
          autoIds.delete(memberId);
          // If clearing PJ or PJL, reset auto-filled Penilai back to '-' so admin can re-assign freely
          if (previousRole === 'PJ' || previousRole === 'PJL') {
            for (const id of Array.from(autoIds)) {
              if (id !== memberId && roleMap.get(id) === 'PENILAI') {
                roleMap.set(id, '');
              }
              autoIds.delete(id);
            }
          }
        } else {
          roleMap.set(memberId, role);
          autoIds.delete(memberId);
        }

        // If BOTH PJ and PJL are now assigned, auto-fill all remaining empty eligible rows as PENILAI
        const hasPjNow = eligibleRows.some((r) => roleMap.get(r.memberId) === 'PJ');
        const hasPjlNow = eligibleRows.some((r) => roleMap.get(r.memberId) === 'PJL');
        if (hasPjNow && hasPjlNow) {
          for (const r of eligibleRows) {
            if ((roleMap.get(r.memberId) || '') === '') {
              roleMap.set(r.memberId, 'PENILAI');
              autoIds.add(r.memberId);
            }
          }
        }

        autoPenilaiIdsRef.current = autoIds;

        const next: Record<number, InlineOverride> = { ...prev };
        for (const r of eligibleRows) {
          const nextRole = roleMap.get(r.memberId) ?? '';
          if (nextRole !== r.role || r.memberId === memberId) {
            next[r.memberId] = {
              ...next[r.memberId],
              role: nextRole,
            };
          }
        }
        return next;
      });
    },
    [attendeeTableRows, pushToast, usedPjlElsewhereSet]
  );

  // Assistants scheduled in the currently active shift today (excluded from backup picker)
  const activeShiftScheduledMemberIds = useMemo(() => {
    const set = new Set<number>();
    if (!currentShiftDef) return set;
    for (const slot of todayScheduledSlots) {
      if (slot.shiftNumber === currentShiftDef.shiftNumber) {
        set.add(slot.memberId);
      }
    }
    return set;
  }, [currentShiftDef, todayScheduledSlots]);

  // Other shift labels today per member (so admin knows who is on another shift vs off today)
  const otherShiftNumsByMember = useMemo(() => {
    const map = new Map<number, number[]>();
    if (!currentShiftDef) return map;
    for (const slot of todayScheduledSlots) {
      if (slot.shiftNumber !== currentShiftDef.shiftNumber) {
        const list = map.get(slot.memberId) || [];
        if (!list.includes(slot.shiftNumber)) list.push(slot.shiftNumber);
        map.set(slot.memberId, list.sort((a, b) => a - b));
      }
    }
    return map;
  }, [currentShiftDef, todayScheduledSlots]);

  // Eligible backup candidates: all non-admin assistants EXCEPT:
  // - the absent assistant being backed up
  // - anyone scheduled on the SAME active shift today
  // (assistants off today OR scheduled on a different shift today ARE shown!)
  const backupAssistantCandidates = useMemo(() => {
    const q = backupSearchQuery.trim().toLowerCase();
    return (dayState?.allMembers || [])
      .filter((m) => !m.isAdmin)
      .filter((m) => m.id !== settingsRow?.memberId)
      .filter((m) => !activeShiftScheduledMemberIds.has(m.id))
      .filter((m) => {
        if (!q) return true;
        return m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }, [activeShiftScheduledMemberIds, backupSearchQuery, dayState?.allMembers, settingsRow?.memberId]);

  const openBackupPickerModal = useCallback(
    (row: AttendeeTableRow) => {
      if (row.isLate) {
        pushToast({
          type: 'warning',
          title: 'Tidak dapat di-backup',
          message: `Asisten ${row.name} berstatus Terlambat dan tidak dapat digantikan oleh backup.`,
        });
        return;
      }
      if (row.hasCheckedIn) {
        pushToast({
          type: 'info',
          title: 'Tidak perlu backup',
          message: `Asisten ${row.name} sudah hadir pada shift ini.`,
        });
        return;
      }
      setSettingsRow(row);
      const existingName = extractBackupHelperName(row.note);
      setSelectedBackupByName(existingName);
      setBackupSearchQuery('');
    },
    [pushToast]
  );

  const handleSaveBackupPicker = (e: FormEvent) => {
    e.preventDefault();
    if (!settingsRow) return;
    if (settingsRow.hasCheckedIn || settingsRow.isLate) {
      pushToast({
        type: 'warning',
        title: 'Backup ditolak',
        message: 'Hanya asisten dengan status Belum Hadir yang dapat di-backup.',
      });
      return;
    }
    if (!selectedBackupByName.trim()) {
      pushToast({
        type: 'warning',
        title: 'Pilih asisten pengganti',
        message: 'Silakan pilih nama asisten yang nge-backup terlebih dahulu.',
      });
      return;
    }
    setInlineOverrides((prev) => ({
      ...prev,
      [settingsRow.memberId]: {
        ...prev[settingsRow.memberId],
        isBackup: true,
        note: `BU ${selectedBackupByName.trim()}`,
      },
    }));
    setSettingsRow(null);
    pushToast({
      type: 'success',
      title: `Backup untuk ${settingsRow.name} disimpan`,
      message: `Digantikan oleh ${selectedBackupByName.trim()}.`,
    });
  };

  const handleClearBackup = () => {
    if (!settingsRow) return;
    setInlineOverrides((prev) => ({
      ...prev,
      [settingsRow.memberId]: {
        ...prev[settingsRow.memberId],
        isBackup: false,
        note: '',
      },
    }));
    setSettingsRow(null);
    pushToast({
      type: 'info',
      title: `Backup untuk ${settingsRow.name} dibatalkan`,
    });
  };

  const openConfirmAssignModal = () => {
    if (!dayState) return;
    if (isShiftLocked) {
      pushToast({
        type: 'warning',
        title: 'Shift terkunci',
        message: 'Shift ini sudah selesai atau merupakan arsip sehingga tidak dapat diubah.',
      });
      return;
    }
    if (isBreakShift) {
      pushToast({
        type: 'warning',
        title: 'Tidak dapat di-assign',
        message: 'Shift ini berstatus Jam Kos / Istirahat.',
      });
      return;
    }
    const defaultRows = savedCurrentShift?.rowsCount || dayState.settings.defaultRowsCount || 5;
    setRowsCount(defaultRows);
    const hasAnyPresent = attendeeTableRows.some(
      (r) => (r.hasCheckedIn && !r.isLate) || (!r.hasCheckedIn && r.isBackup)
    );
    setIncludeAbsentInConfirm(!hasAnyPresent && absentCountInTable > 0);
    setConfirmAssignOpen(true);
  };

  const handleConfirmAndSaveShift = async () => {
    if (!dayState || !currentShiftDef || isShiftLocked || isBreakShift) return;
    const finalizedMembers = buildFinalizedMembers(rowsCount, includeAbsentInConfirm);
    if (finalizedMembers.length === 0) {
      pushToast({
        type: 'warning',
        title: 'Belum ada asisten yang dapat di-assign',
        message: 'Pastikan ada asisten yang hadir atau aktifkan opsi sertakan yang belum hadir.',
      });
      return;
    }

    setSavingShift(true);
    try {
      const res = await apiRequest<{ archive: AslabDailyArchive }>(
        `/aslab/shifts/${currentShiftDef.shiftNumber}`,
        {
          method: 'PUT',
          body: {
            date: dayState.date,
            rowsCount,
            members: finalizedMembers,
            standbyMemberIds: dayState.archive.standbyMemberIds || [],
          },
        }
      );
      const updatedArchive = res.data.archive;
      saveLocalArchiveBackup(updatedArchive);
      setDayState((prev) => {
        if (!prev) return prev;
        const next = { ...prev, archive: updatedArchive };
        setCachedData(`aslab_day:${selectedDate || 'today'}`, next);
        return next;
      });
      setInlineOverrides({});
      autoPenilaiIdsRef.current.clear();
      invalidateCache('aslab_archives_list');
      setConfirmAssignOpen(false);
      pushToast({
        type: 'success',
        title: isCurrentShiftSaved
          ? `${currentShiftDef.label} diperbarui`
          : `${currentShiftDef.label} berhasil di-assign`,
        message: 'Pembagian baris otomatis diterapkan dan teks siap disalin.',
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan shift',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingShift(false);
    }
  };

  const cumulativeCopyText = useMemo(() => {
    if (!dayState) return '';
    return formatAslabCopyText(dayState.archive);
  }, [dayState]);

  const handleCopyOutput = async () => {
    if (!cumulativeCopyText) return;
    try {
      await navigator.clipboard.writeText(cumulativeCopyText);
      setCopied(true);
      pushToast({ type: 'success', title: 'Hasil assign disalin' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast({ type: 'error', title: 'Gagal menyalin ke clipboard' });
    }
  };

  const handleConfirmCompleteShift = async () => {
    if (!pendingCompleteShift || !dayState) return;
    setSavingCompleteShift(true);
    try {
      const nextCompletedShifts: Record<string, boolean> = {
        ...(dayState.settings.completedShifts || {}),
      };
      const shiftKey = getAslabShiftKey(
        scheduleInfo.weekdayKey,
        pendingCompleteShift.shiftNumber
      );
      if (pendingCompleteShift.nextCompleted) {
        nextCompletedShifts[shiftKey] = true;
      } else {
        delete nextCompletedShifts[shiftKey];
      }

      const res = await apiRequest<{ settings: AslabSettings }>('/aslab/settings', {
        method: 'PUT',
        body: { completedShifts: nextCompletedShifts },
      });
      setDayState((prev) => {
        if (!prev) return prev;
        const next = { ...prev, settings: res.data.settings };
        setCachedData(`aslab_day:${selectedDate || 'today'}`, next);
        return next;
      });
      invalidateCachePrefix('aslab_day:');
      pushToast({
        type: pendingCompleteShift.nextCompleted ? 'info' : 'success',
        title: pendingCompleteShift.nextCompleted
          ? `Shift ${pendingCompleteShift.shiftNumber} ditandai Jam Kos`
          : `Shift ${pendingCompleteShift.shiftNumber} diaktifkan kembali`,
        message: pendingCompleteShift.nextCompleted
          ? `Shift ${pendingCompleteShift.shiftNumber} hari ${scheduleInfo.weekdayName} kini berstatus Jam Kos untuk ke depannya.`
          : `Shift ${pendingCompleteShift.shiftNumber} hari ${scheduleInfo.weekdayName} dapat di-assign kembali.`,
      });
      setPendingCompleteShift(null);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memperbarui status shift',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingCompleteShift(false);
    }
  };

  // 4-Column Active Inline Assign Table:
  // 1) Asisten, 2) Jam Masuk & Shift ("07:53 · 1"), 3) Status, 4) Role dropdown + Backup icon button
  const attendeeColumns = useMemo<Array<TableColumn<AttendeeTableRow>>>(
    () => [
      {
        key: 'name',
        header: 'Asisten',
        render: (row) => {
          const isRowDimmed = row.isLate || !row.hasCheckedIn;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`font-medium text-[var(--color-text)] ${isRowDimmed ? 'opacity-50' : ''}`}
              >
                {row.name}
              </span>
              {row.isBackup && (
                <Badge variant="warning" label={row.note || 'Backup'} />
              )}
              {row.assigned && row.assigned.role === 'PENILAI' && row.assigned.rowLabel && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--color-success-soft)] text-[var(--color-success)]">
                  Baris {row.assigned.rowLabel}
                </span>
              )}
              {!isRowDimmed && row.alreadyPjlToday && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]">
                  Sudah PJL
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'checkInTime',
        header: 'Jam Masuk & Shift',
        align: 'left',
        render: (row) => {
          const isRowDimmed = row.isLate || !row.hasCheckedIn;
          return (
            <span
              className={`text-xs font-mono tabular-nums text-[var(--color-text-muted)] ${
                isRowDimmed ? 'opacity-50' : ''
              }`}
            >
              {row.hasCheckedIn && row.checkInTime
                ? `${row.checkInTime} · ${row.checkInShiftNumber ?? selectedShiftNum ?? '-'}`
                : '—'}
            </span>
          );
        },
      },
      {
        key: 'status',
        header: 'Status',
        align: 'left',
        render: (row) => {
          const isRowDimmed = row.isLate || !row.hasCheckedIn;
          return (
            <div className={isRowDimmed ? 'opacity-60' : ''}>
              {row.isLate ? (
                <Badge variant="danger" label={`Terlambat +${row.lateByMinutes}m`} />
              ) : row.hasCheckedIn ? (
                <Badge variant="success" label="Hadir" />
              ) : (
                <Badge variant="neutral" label="Belum Hadir" />
              )}
            </div>
          );
        },
      },
      {
        key: 'role',
        header: 'Role',
        align: 'right',
        render: (row) => {
          const isAbsent = !row.hasCheckedIn;
          // Both Terlambat and Belum Hadir rows have their role dropdown disabled
          const disableDropdown = isShiftLocked || row.isLate || isAbsent;
          // Backup icon button is ENABLED only for Belum Hadir rows (disabled for Terlambat & Hadir)
          const canClickBackup = !isShiftLocked && isAbsent && !row.isLate;
          const pjlBlocked = usedPjlElsewhereSet.has(row.memberId) && row.role !== 'PJL';
          const backupTitle = row.isLate
            ? 'Asisten terlambat tidak dapat di-backup'
            : row.hasCheckedIn
              ? 'Asisten sudah hadir'
              : row.isBackup
                ? `Ganti pembackup ${row.name}`
                : `Pilih pembackup ${row.name}`;
          return (
            <div className="inline-flex items-center justify-end gap-2">
              <select
                aria-label={`Peran untuk ${row.name}`}
                disabled={disableDropdown}
                value={row.role}
                onChange={(e) => handleInlineRoleChange(row.memberId, e.target.value as DraftRole)}
                className={`h-8 px-2 text-xs rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] ${
                  disableDropdown
                    ? 'opacity-45 cursor-not-allowed text-[var(--color-text-muted)]'
                    : row.role
                      ? 'text-[var(--color-text)] font-medium cursor-pointer'
                      : 'text-[var(--color-text-subtle)] cursor-pointer'
                }`}
              >
                <option value="">—</option>
                <option value="PJ">PJ</option>
                <option value="PJL" disabled={pjlBlocked}>
                  {pjlBlocked ? 'PJL (Sudah)' : 'PJL'}
                </option>
                <option value="PENILAI">Penilai</option>
              </select>

              <button
                type="button"
                disabled={!canClickBackup}
                onClick={() => openBackupPickerModal(row)}
                title={backupTitle}
                aria-label={backupTitle}
                className={`inline-flex items-center justify-center w-8 h-8 rounded-[8px] border transition-colors ${
                  !canClickBackup
                    ? 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] opacity-35 cursor-not-allowed'
                    : row.isBackup
                      ? 'border-[var(--color-accent)]/50 bg-[var(--color-accent)]/10 text-[var(--color-accent)] hover:bg-[var(--color-accent)]/15 cursor-pointer'
                      : 'border-[var(--color-border-strong)]/60 bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer'
                }`}
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          );
        },
      },
    ],
    [
      handleInlineRoleChange,
      isShiftLocked,
      openBackupPickerModal,
      selectedShiftNum,
      usedPjlElsewhereSet,
    ]
  );

  return (
    <div className="space-y-6">
      {/* Page Title + 2 Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Penugasan Aslab</h1>
          {dayState && !dayState.isToday && (
            <Badge variant="warning" label={`Arsip: ${dayState.date}`} />
          )}
        </div>

        <div data-tour="assign-tabs">
        <SegmentedSwitch
          ariaLabel="Tab Penugasan Aslab"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            {
              id: 'main',
              label: (
                <>
                  <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Penugasan</span>
                </>
              ),
            },
            {
              id: 'assistants',
              label: (
                <>
                  <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Daftar Asisten</span>
                </>
              ),
            },
          ]}
        />
        </div>
      </div>

      {/* TAB 1: ASSIGN (ACTIVE INLINE TABLE) */}
      {activeTab === 'main' && (
        <div key="tab-main" className="oa-tab-panel space-y-6">
          {(!isOnline || offlineTimedOut) && !dayState ? (
            <NoInternetState
              onReload={() => {
                if (navigator.onLine) {
                  void loadDayData(selectedDate, true);
                  void loadSchedules();
                } else {
                  window.location.reload();
                }
              }}
            />
          ) : showSkeleton && !dayState ? (
            <AssignSkeleton />
          ) : (
            <>
              {/* Unified Card: Hari/Tanggal + Segarkan Header + Shift List */}
              <div className="rounded-[24px] bg-[var(--color-bg)] border border-[var(--color-border)] overflow-hidden">
                <div
                  className={`p-4 flex flex-wrap items-center justify-between gap-4 ${
                    !isHolidayDay ? 'border-b border-[var(--color-border)]' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CalendarDays
                      className="w-4 h-4 text-[var(--color-accent)] shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="text-base font-semibold text-[var(--color-text)] truncate">
                      {dayState?.dayLabel || 'Memuat tanggal...'}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {dayState && !dayState.isToday && (
                      <Button variant="outline" size="sm" onClick={() => setSelectedDate(undefined)}>
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Hari Ini
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      loading={loading}
                      title={isCoolingDown ? `Tunggu ${remainingSeconds}d` : 'Segarkan'}
                      onClick={() =>
                        tryRefresh(async () => {
                          invalidateCachePrefix('aslab_day:');
                          await Promise.all([loadDayData(selectedDate, true), loadSchedules()]);
                        })
                      }
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Segarkan
                    </Button>
                  </div>
                </div>

                {!isHolidayDay && (
                  <div data-tour="assign-shifts" className="p-4 flex flex-wrap items-center gap-2">
                    {scheduleInfo.shifts.map((s) => {
                      const isActive = selectedShiftNum !== null && s.shiftNumber === selectedShiftNum;
                      const savedCount =
                        dayState?.archive.shifts[String(s.shiftNumber)]?.members?.length || 0;
                      return (
                        <div
                          key={s.shiftNumber}
                          aria-current={isActive ? 'true' : undefined}
                          className={`px-4 py-2 rounded-[8px] border text-left select-none transition-colors ${
                            isActive
                              ? s.isBreak
                                ? 'bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-[var(--color-warning-border)]'
                                : 'bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/40'
                              : 'bg-[var(--color-surface)]/70 text-[var(--color-text-muted)] border-[var(--color-border)] opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold">{s.label}</span>
                            {s.isBreak ? (
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${
                                  isActive
                                    ? 'bg-[var(--color-warning)]/15 text-[var(--color-warning)]'
                                    : 'bg-[var(--color-surface-muted)] text-[var(--color-text-subtle)]'
                                }`}
                              >
                                {s.isCompletedShift ? 'Jam Kos' : 'Istirahat'}
                              </span>
                            ) : (
                              savedCount > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[var(--color-success-soft)] text-[var(--color-success)]">
                                  <CheckCircle2 className="w-2.5 h-2.5" aria-hidden="true" />
                                  {savedCount}
                                </span>
                              )
                            )}
                          </div>
                          <span
                            className={`block text-[10px] font-mono tabular-nums mt-0.5 ${
                              isActive && !s.isBreak
                                ? 'text-[var(--color-accent)]/80'
                                : 'text-[var(--color-text-subtle)]'
                            }`}
                          >
                            {s.startTime}–{s.endTime}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

          {/* Holiday / Off-hours / Active Table */}
          {isHolidayDay ? (
            <Card>
              <div className="py-8 px-4 flex flex-col items-center text-center gap-3.5">
                <StoryIllustration variant="holiday" className="w-40" />
                <div className="space-y-1">
                  <p className="text-base font-bold text-[var(--color-text)]">
                    {scheduleInfo.isHoliday ? 'Hari Minggu · Libur' : 'Hari Libur'}
                  </p>
                  <p className="text-xs sm:text-sm text-[var(--color-text-muted)] max-w-md leading-relaxed">
                    {scheduleInfo.isHoliday
                      ? 'Ups, sepertinya kamu terlalu rajin sampai harus membuka absen di hari Minggu.'
                      : 'Ups, sepertinya kamu terlalu rajin sampai harus membuka absen di hari libur.'}
                  </p>
                  {isCustomHoliday && scheduleConfig?.schedule.holidayNote && (
                    <p className="text-xs text-[var(--color-text-subtle)] pt-0.5">
                      {scheduleConfig.schedule.holidayNote}
                    </p>
                  )}
                </div>
                <Badge variant="warning" label="Tidak Ada Sesi Aktif" />
              </div>
            </Card>
          ) : isOutsideShiftView || !currentShiftDef ? (
            <Card
              title="Di Luar Jam Shift"
              action={
                <Button size="sm" disabled>
                  <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Tugaskan
                </Button>
              }
            >
              <div className="py-7 px-4 flex flex-col items-center text-center gap-3">
                <StoryIllustration variant="off-hours" className="w-36" />
                <p className="text-sm font-semibold text-[var(--color-text)]">
                  Tidak Ada Shift Aktif Saat Ini
                </p>
                <p className="text-xs text-[var(--color-text-muted)] max-w-md mx-auto leading-relaxed">
                  Jam sistem saat ini ({dayState?.serverTimeLabel || '--:--'} WIB) berada di luar
                  jam operasional praktikum (07:30 – 17:30). Penugasan dinonaktifkan sementara.
                </p>
              </div>
            </Card>
          ) : (
            <>
              <div data-tour="assign-container">
              <Card
                action={
                  <div className="flex flex-wrap items-center gap-4">
                    {!currentShiftDef.isBuiltInBreak && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                          Shift Tamat
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(currentShiftDef.isCompletedShift)}
                          aria-label={`Tandai ${currentShiftDef.label} sudah tamat / jam kosong`}
                          onClick={() =>
                            setPendingCompleteShift({
                              shiftNumber: currentShiftDef.shiftNumber,
                              nextCompleted: !currentShiftDef.isCompletedShift,
                            })
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                            currentShiftDef.isCompletedShift
                              ? 'bg-[var(--color-warning)] border-[var(--color-warning)]'
                              : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-xs transition-transform ${
                              currentShiftDef.isCompletedShift
                                ? 'translate-x-[17px] bg-white'
                                : 'translate-x-[2px] bg-white dark:bg-slate-300'
                            }`}
                          />
                        </button>
                      </div>
                    )}
                    {isBreakShift ? (
                      <Button size="sm" disabled>
                        <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Tugaskan
                      </Button>
                    ) : isShiftLocked ? (
                      <Badge
                        variant="neutral"
                        label={
                          !dayState?.isToday ? 'Arsip (Terkunci)' : 'Shift Selesai (Terkunci)'
                        }
                      />
                    ) : (
                      <Button size="sm" onClick={openConfirmAssignModal}>
                        <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {isCurrentShiftSaved ? 'Perbarui Penugasan' : 'Tugaskan'}
                      </Button>
                    )}
                  </div>
                }
                title={
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      {isBreakShift
                        ? `${currentShiftDef.label} · ${currentShiftDef.breakLabel || 'Jam Kos'}`
                        : `Asisten Hadir ${currentShiftDef.label}`}
                    </span>

                    {/* Sliding smart-animate filter switch beside table title */}
                    {!isBreakShift && (
                      <SegmentedSwitch
                        ariaLabel="Filter daftar asisten"
                        size="xs"
                        value={attendeeFilter}
                        onChange={setAttendeeFilter}
                        options={[
                          { id: 'all', label: `Semua (${filterCounts.all})` },
                          { id: 'present', label: `Hadir (${filterCounts.present})` },
                          { id: 'late', label: `Terlambat (${filterCounts.late})` },
                          { id: 'absent', label: `Belum Hadir (${filterCounts.absent})` },
                        ]}
                      />
                    )}
                  </div>
                }
              >
                {isBreakShift ? (
                  <div className="py-8 px-4 flex flex-col items-center text-center gap-3">
                    <StoryIllustration
                      variant={currentShiftDef.isCompletedShift ? 'off-hours' : 'holiday'}
                      className="w-36"
                    />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[var(--color-text)]">
                        {currentShiftDef.breakLabel || 'Jam Kos / Istirahat'}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)] max-w-md">
                        {currentShiftDef.isCompletedShift
                          ? `${currentShiftDef.label} (${scheduleInfo.weekdayName}) telah ditandai tidak ada pertemuan lagi ke depannya.`
                          : `Tidak ada sesi praktikum pada pukul ${currentShiftDef.startTime} – ${currentShiftDef.endTime}.`}
                      </p>
                    </div>
                  </div>
                ) : (
                  <Table
                    animateKey={`${selectedShiftNum ?? 'none'}:${attendeeFilter}`}
                    columns={attendeeColumns}
                    rows={filteredTableRows}
                    rowKey={(r) => r.memberId}
                    emptyText={
                      attendeeFilter === 'present'
                        ? 'Belum ada asisten yang hadir tepat waktu.'
                        : attendeeFilter === 'late'
                          ? 'Tidak ada asisten yang terlambat pada shift ini.'
                          : attendeeFilter === 'absent'
                            ? 'Semua asisten yang terjadwal sudah hadir.'
                            : 'Belum ada jadwal atau asisten yang hadir hari ini.'
                    }
                  />
                )}
              </Card>
              </div>

              {/* Copyable Output */}
              {cumulativeCopyText && (
                <Card
                  title="Hasil Penugasan"
                  action={
                    <Button size="sm" onClick={() => void handleCopyOutput()}>
                      {copied ? (
                        <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {copied ? 'Disalin' : 'Salin'}
                    </Button>
                  }
                >
                  <pre className="p-4 rounded-[8px] bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-mono leading-relaxed whitespace-pre-wrap text-[var(--color-text)] select-all overflow-x-auto">
                    {cumulativeCopyText}
                  </pre>
                </Card>
              )}
            </>
          )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: DAFTAR ASISTEN */}
      {activeTab === 'assistants' && (
        <div key="tab-assistants" className="oa-tab-panel space-y-6">
          {/* Jadwal Jaga Asisten (2 Tab: Tambah Manual / Import Excel + Container Shift 1–5 Hari Ini) */}
          <ScheduleImportCard
            allMembers={dayState?.allMembers || []}
            onSchedulesLoaded={setScheduleState}
            onImported={() => {
              invalidateCachePrefix('aslab_day:');
              void loadDayData(selectedDate, true);
              void loadSchedules();
            }}
          />
        </div>
      )}

      {/* CONFIRM ASSIGN MODAL (Input Jumlah Baris Praktikan + Auto Assign + Preview) */}
      <Modal
        open={confirmAssignOpen}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!savingShift) setConfirmAssignOpen(false);
        }}
        title={`Konfirmasi Penugasan ${currentShiftDef?.label || ''}`}
        description="Pilih jumlah baris praktikan. Pembagian peran & baris otomatis diterapkan dan teks hasil penugasan langsung dibuat."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingShift}
              onClick={() => setConfirmAssignOpen(false)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              loading={savingShift}
              onClick={() => void handleConfirmAndSaveShift()}
            >
              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Ya, Tugaskan & Buat Teks
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-left">
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[var(--color-text)]">
              Jumlah Baris Praktikan
            </p>
            <div className="grid grid-cols-6 gap-2">
              {[1, 2, 3, 4, 5, 6].map((n) => {
                const selected = rowsCount === n;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRowsCount(n)}
                    className={`h-10 rounded-[var(--radius-sm)] border text-sm font-mono font-bold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/40'
                        : 'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border-strong)]/40 hover:border-[var(--color-accent)]/60'
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>

          {absentCountInTable > 0 && (
            <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeAbsentInConfirm}
                onChange={(e) => setIncludeAbsentInConfirm(e.target.checked)}
              />
              Sertakan {absentCountInTable} asisten yang belum absen masuk
            </label>
          )}

          <div className="rounded-[8px] border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden">
            <div className="p-4 border-b border-[var(--color-border)]">
              <p className="text-xs font-semibold text-[var(--color-text)]">
                Apakah pembagian berikut sudah benar? ({previewFinalizedMembers.length} orang)
              </p>
            </div>
            {previewFinalizedMembers.length === 0 ? (
              <div className="p-4 flex flex-col items-center text-center gap-2">
                <StoryIllustration variant="empty" className="w-24" />
                <p className="text-xs text-[var(--color-text-muted)]">
                  Belum ada asisten yang hadir tepat waktu untuk di-assign.
                </p>
              </div>
            ) : (() => {
              const hasAnyBackup = previewFinalizedMembers.some((m) => m.isBackup);
              return (
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
                      <tr>
                        <th className="py-2 px-4 font-semibold">Nama</th>
                        {hasAnyBackup && (
                          <th className="py-2 px-4 font-semibold">Keterangan</th>
                        )}
                        <th className="py-2 px-4 font-semibold text-right">Role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {previewFinalizedMembers.map((m) => {
                        const helperName = m.isBackup ? extractBackupHelperName(m.note) : '';
                        return (
                          <tr key={m.memberId}>
                            <td className="py-2 px-4 font-medium text-[var(--color-text)]">
                              {m.isBackup && helperName ? helperName : m.name}
                            </td>
                            {hasAnyBackup && (
                              <td className="py-2 px-4 text-[var(--color-text-muted)]">
                                {m.isBackup ? `BU ${m.name}` : '-'}
                              </td>
                            )}
                            <td className="py-2 px-4 text-right">
                              <Badge
                                variant={m.role === 'PJ' ? 'success' : m.role === 'PJL' ? 'warning' : 'neutral'}
                                label={formatRoleBadge(m.role, m.rowLabel)}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        </div>
      </Modal>

      {/* DIRECT BACKUP PICKER MODAL (Triggered by Backup icon on Belum Hadir rows) */}
      <Modal
        open={Boolean(settingsRow)}
        variant="info"
        mode="dialog"
        onClose={() => setSettingsRow(null)}
        title={
          settingsRow?.isBackup
            ? `Ganti Pembackup ${settingsRow.name}`
            : `Pilih Backup ${settingsRow?.name || ''}`
        }
        description={
          settingsRow?.isBackup
            ? `Ubah asisten pengganti untuk ${settingsRow.name} pada ${currentShiftDef?.label || 'shift ini'}.`
            : `Sertakan asisten pengganti untuk ${settingsRow?.name || 'asisten'} karena tidak hadir pada ${currentShiftDef?.label || 'shift ini'}. Daftar mengecualikan asisten yang terjadwal di ${currentShiftDef?.label || 'shift ini'}.`
        }
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            <div>
              {settingsRow?.isBackup && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearBackup}
                  className="text-[var(--color-danger)] border-[var(--color-danger-border)] hover:bg-[var(--color-danger-soft)]"
                >
                  Batalkan Backup
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setSettingsRow(null)}>
                Batal
              </Button>
              <Button
                size="sm"
                type="submit"
                form="backup-picker-form"
                disabled={!selectedBackupByName.trim()}
              >
                {settingsRow?.isBackup ? 'Simpan Perubahan' : 'Simpan Backup'}
              </Button>
            </div>
          </div>
        }
      >
        <form
          id="backup-picker-form"
          onSubmit={handleSaveBackupPicker}
          className="space-y-4 text-left"
        >
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[var(--color-text)]">
              {settingsRow?.isBackup ? 'Pilih Pembackup Pengganti' : 'Keterangan / Nama yang Nge-backup'}
            </label>
            <div className="rounded-[8px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] overflow-hidden">
              <div className="relative p-2 border-b border-[var(--color-border)] bg-[var(--color-bg)]">
                <Search
                  className="w-3.5 h-3.5 text-[var(--color-text-subtle)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={backupSearchQuery}
                  onChange={(e) => setBackupSearchQuery(e.target.value)}
                  placeholder="Cari nama atau kode asisten..."
                  autoFocus
                  className="w-full h-8 pl-8 pr-2.5 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:border-[var(--color-accent)]"
                />
              </div>

              <div className="max-h-56 overflow-y-auto divide-y divide-[var(--color-border)]/60">
                {backupAssistantCandidates.length === 0 ? (
                  <div className="px-3 py-5 flex flex-col items-center text-center gap-2">
                    <StoryIllustration variant="empty" className="w-24" />
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Tidak ada asisten lain yang tersedia di luar {currentShiftDef?.label || 'shift ini'}.
                    </p>
                  </div>
                ) : (
                  backupAssistantCandidates.map((m) => {
                    const selected =
                      selectedBackupByName.toLowerCase() === m.name.toLowerCase();
                    const otherShifts = otherShiftNumsByMember.get(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedBackupByName(m.name)}
                        className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[var(--color-accent)]/10 text-[var(--color-accent)] font-semibold'
                            : 'text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span className="truncate">{m.name}</span>
                          {otherShifts && otherShifts.length > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-surface-muted)] text-[var(--color-text-muted)] font-normal shrink-0">
                              Shift {otherShifts.join(', ')}
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-mono text-[var(--color-text-subtle)]">
                            {m.code}
                          </span>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                          )}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </form>
      </Modal>

      {/* CONFIRM SHIFT TAMAT (PERMANENT JAM KOS) MODAL */}
      <Modal
        open={Boolean(pendingCompleteShift)}
        variant="warning"
        mode="dialog"
        onClose={() => {
          if (!savingCompleteShift) setPendingCompleteShift(null);
        }}
        title={
          pendingCompleteShift?.nextCompleted
            ? `Konfirmasi Shift ${pendingCompleteShift.shiftNumber} Tamat`
            : `Aktifkan Kembali Shift ${pendingCompleteShift?.shiftNumber ?? ''}`
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingCompleteShift}
              onClick={() => setPendingCompleteShift(null)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              loading={savingCompleteShift}
              onClick={() => void handleConfirmCompleteShift()}
            >
              {pendingCompleteShift?.nextCompleted
                ? 'Ya, Jadikan Jam Kos'
                : 'Ya, Aktifkan Kembali'}
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-left text-xs text-[var(--color-text-muted)] leading-relaxed">
          {pendingCompleteShift?.nextCompleted ? (
            <>
              <p className="text-sm font-medium text-[var(--color-text)]">
                Apakah Anda yakin Shift {pendingCompleteShift.shiftNumber} ({scheduleInfo.weekdayName}) ini sudah tidak ada pertemuan lagi ke depannya?
              </p>
              <p>
                Jika dikonfirmasi, sesi ini akan otomatis menjadi <strong>Jam Kos</strong> (seperti
                sesi istirahat) dan tombol Assign akan dinonaktifkan pada minggu-minggu berikutnya.
              </p>
            </>
          ) : (
            <p className="text-sm text-[var(--color-text)]">
              Apakah Anda yakin ingin mengaktifkan kembali Shift{' '}
              {pendingCompleteShift?.shiftNumber} ({scheduleInfo.weekdayName}) agar dapat di-assign
              kembali?
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}
