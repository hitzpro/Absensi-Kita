import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Coffee,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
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
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { StoryIllustration } from '../components/ui/StoryIllustration';
import { Table, type TableColumn } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import {
  ASLAB_ALL_SHIFTS,
  distributeLabRows,
  evaluateShiftLateness,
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

const ASSISTANTS_PAGE_SIZE = 5;

type DraftRole = AslabRole | '';
type AttendeeFilterMode = 'all' | 'present' | 'late';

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

  const [activeTab, setActiveTab] = useState<'main' | 'assistants'>('main');
  const [selectedDate, setSelectedDate] = useState<string | undefined>(externalDate);
  const initialCacheKey = `aslab_day:${externalDate || 'today'}`;
  const [dayState, setDayState] = useState<AslabDayStateResponse | null>(() =>
    getCachedData<AslabDayStateResponse>(initialCacheKey)
  );
  const [loading, setLoading] = useState(() => !getCachedData(initialCacheKey));
  const [scheduleState, setScheduleState] = useState<ScheduleState | null>(null);

  const [manualShiftMode, setManualShiftMode] = useState(false);
  const [selectedShiftNum, setSelectedShiftNum] = useState<number | null>(null);
  const [attendeeFilter, setAttendeeFilter] = useState<AttendeeFilterMode>('all');
  const [inlineOverrides, setInlineOverrides] = useState<Record<number, InlineOverride>>({});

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

  // Row 3-dots Settings / Backup Modal state
  const [settingsRow, setSettingsRow] = useState<AttendeeTableRow | null>(null);
  const [modalIsBackup, setModalIsBackup] = useState(false);
  const [modalBackupNote, setModalBackupNote] = useState('');
  const [modalRowLabel, setModalRowLabel] = useState('');

  // Passive modal triggers for Daftar Asisten tab
  const [addAssistantModalOpen, setAddAssistantModalOpen] = useState(false);
  const [assistantListModalOpen, setAssistantListModalOpen] = useState(false);

  // Simple Add Assistant form (ONLY Nama + Password)
  const [newAslabName, setNewAslabName] = useState('');
  const [newAslabPassword, setNewAslabPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [addingAslab, setAddingAslab] = useState(false);

  // Paginated Assistants Table + Edit Password Modal
  const [assistantsPage, setAssistantsPage] = useState(1);
  const [editingPasswordMember, setEditingPasswordMember] = useState<{
    id: number;
    name: string;
    code: string;
  } | null>(null);
  const [editPasswordInput, setEditPasswordInput] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [savingEditPassword, setSavingEditPassword] = useState(false);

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
      if (!manualShiftMode) {
        if (data.currentServerShiftNumber === null || nextSchedule.shifts.length === 0) {
          setSelectedShiftNum(null);
        } else {
          const serverShiftValid = nextSchedule.shifts.some(
            (s) => s.shiftNumber === data.currentServerShiftNumber
          );
          setSelectedShiftNum(serverShiftValid ? data.currentServerShiftNumber : null);
        }
      } else if (
        nextSchedule.shifts.length > 0 &&
        (selectedShiftNum === null ||
          !nextSchedule.shifts.some((s) => s.shiftNumber === selectedShiftNum))
      ) {
        setSelectedShiftNum(nextSchedule.shifts[0].shiftNumber);
      }
    },
    [manualShiftMode, selectedShiftNum]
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
  }, [loadDayData, selectedDate]);

  // Reset inline overrides when switching shifts or date
  useEffect(() => {
    setInlineOverrides({});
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

  useEffect(() => {
    if (!dayState || manualShiftMode) return;
    if (scheduleInfo.shifts.length === 0 || dayState.currentServerShiftNumber === null) {
      if (selectedShiftNum !== null) setSelectedShiftNum(null);
      return;
    }
    const targetShift = scheduleInfo.shifts.some(
      (s) => s.shiftNumber === dayState.currentServerShiftNumber
    )
      ? dayState.currentServerShiftNumber
      : null;
    if (selectedShiftNum !== targetShift) {
      setSelectedShiftNum(targetShift);
    }
  }, [dayState, manualShiftMode, scheduleInfo.shifts, selectedShiftNum]);

  const isOutsideShiftView = !manualShiftMode && selectedShiftNum === null;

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
      !manualShiftMode &&
      selectedShiftNum < dayState.currentServerShiftNumber
    ) {
      return true;
    }
    if (
      dayState.currentServerShiftNumber !== null &&
      manualShiftMode &&
      selectedShiftNum < dayState.currentServerShiftNumber &&
      isCurrentShiftSaved
    ) {
      return true;
    }
    return false;
  }, [dayState, hasLaterSavedShift, isBreakShift, isCurrentShiftSaved, manualShiftMode, selectedShiftNum]);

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

      const defaultRoleFromSchedule: DraftRole = primarySlot?.defaultRole || '';
      const role: DraftRole =
        override?.role !== undefined
          ? override.role
          : assigned?.role || defaultRoleFromSchedule;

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
    return { all: attendeeTableRows.length, present, late };
  }, [attendeeTableRows]);

  const filteredTableRows = useMemo(() => {
    if (attendeeFilter === 'present') {
      return attendeeTableRows.filter((r) => r.hasCheckedIn && !r.isLate);
    }
    if (attendeeFilter === 'late') {
      return attendeeTableRows.filter((r) => r.isLate);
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
      // - Any assistant explicitly flagged isBackup (even if late!)
      // - Optionally absent scheduled assistants (when includeAbsent=true or if no one has checked in yet)
      const candidates = attendeeTableRows.filter((row) => {
        if (row.isBackup) return true;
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
      setInlineOverrides((prev) => ({
        ...prev,
        [memberId]: {
          ...prev[memberId],
          role,
        },
      }));
    },
    [pushToast, usedPjlElsewhereSet]
  );

  const openRowSettingsModal = useCallback((row: AttendeeTableRow) => {
    setSettingsRow(row);
    setModalIsBackup(row.isBackup);
    setModalBackupNote(row.note);
    setModalRowLabel(row.rowLabel);
  }, []);

  const handleSaveRowSettings = (e: FormEvent) => {
    e.preventDefault();
    if (!settingsRow) return;
    setInlineOverrides((prev) => ({
      ...prev,
      [settingsRow.memberId]: {
        ...prev[settingsRow.memberId],
        isBackup: modalIsBackup,
        note: modalIsBackup ? modalBackupNote.trim() || 'Backup' : '',
        rowLabel: modalRowLabel.trim().toUpperCase(),
      },
    }));
    setSettingsRow(null);
    pushToast({ type: 'success', title: `Pengaturan ${settingsRow.name} diperbarui` });
  };

  const openConfirmAssignModal = () => {
    if (!dayState || isShiftLocked || isBreakShift) return;
    const defaultRows = savedCurrentShift?.rowsCount || dayState.settings.defaultRowsCount || 5;
    setRowsCount(defaultRows);
    const hasAnyPresent = attendeeTableRows.some((r) => (r.hasCheckedIn && !r.isLate) || r.isBackup);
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

  const handleDownloadJson = (archive: AslabDailyArchive) => {
    const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aslab-assign-${archive.date}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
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

  const handleAddSimpleAssistant = async (e: FormEvent) => {
    e.preventDefault();
    const name = newAslabName.trim();
    const password = newAslabPassword;
    if (name.length < 2 || password.length < 4) {
      pushToast({
        type: 'warning',
        title: 'Lengkapi data asisten',
        message: 'Nama (min. 2 huruf) dan Password (min. 4 karakter) wajib diisi.',
      });
      return;
    }
    setAddingAslab(true);
    try {
      const res = await apiRequest<{
        assistant: { id: number; name: string; code: string; username: string };
      }>('/aslab/assistants', {
        method: 'POST',
        body: { name, password },
      });
      const created = res.data.assistant;
      pushToast({
        type: 'success',
        title: 'Asisten berhasil didaftarkan',
        message: `${created.name} bisa langsung login menggunakan nama & password.`,
      });
      setNewAslabName('');
      setNewAslabPassword('');
      setShowNewPassword(false);
      setAddAssistantModalOpen(false);
      invalidateCachePrefix('aslab_day:');
      invalidateCache('dashboard_snapshot');
      await loadDayData(selectedDate, true);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mendaftarkan asisten',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setAddingAslab(false);
    }
  };

  const handleSaveEditedPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPasswordMember) return;
    const password = editPasswordInput;
    if (password.length < 4) {
      pushToast({
        type: 'warning',
        title: 'Password terlalu pendek',
        message: 'Password baru minimal 4 karakter.',
      });
      return;
    }
    setSavingEditPassword(true);
    try {
      await apiRequest(`/aslab/assistants/${editingPasswordMember.id}/password`, {
        method: 'PUT',
        body: { password },
      });
      pushToast({
        type: 'success',
        title: 'Password diperbarui',
        message: `Password untuk ${editingPasswordMember.name} berhasil diubah.`,
      });
      setEditingPasswordMember(null);
      setEditPasswordInput('');
      setShowEditPassword(false);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengubah password',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingEditPassword(false);
    }
  };

  const allAssistants = useMemo(() => dayState?.allMembers || [], [dayState?.allMembers]);
  const totalAssistantPages = Math.max(1, Math.ceil(allAssistants.length / ASSISTANTS_PAGE_SIZE));
  const safeAssistantsPage = Math.min(assistantsPage, totalAssistantPages);
  const paginatedAssistants = useMemo(() => {
    const start = (safeAssistantsPage - 1) * ASSISTANTS_PAGE_SIZE;
    return allAssistants.slice(start, start + ASSISTANTS_PAGE_SIZE);
  }, [allAssistants, safeAssistantsPage]);

  const assistantColumns = useMemo<
    Array<
      TableColumn<{
        id: number;
        name: string;
        code: string;
        username?: string;
        isAdmin?: boolean;
        isActive: boolean;
      }>
    >
  >(
    () => [
      {
        key: 'name',
        header: 'Nama',
        render: (row) => (
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-[11px] text-[var(--color-text-subtle)] shrink-0">
              #{row.code}
            </span>
            <span className="font-medium text-[var(--color-text)] truncate">{row.name}</span>
          </div>
        ),
      },
      {
        key: 'password',
        header: 'Password',
        align: 'right',
        render: (row) => (
          <div className="inline-flex items-center justify-end gap-2">
            <span className="font-mono text-xs tracking-widest text-[var(--color-text-muted)] select-none hidden sm:inline">
              ••••••••
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingPasswordMember({ id: row.id, name: row.name, code: row.code });
                setEditPasswordInput('');
                setShowEditPassword(false);
              }}
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Ubah
            </Button>
          </div>
        ),
      },
    ],
    []
  );

  // 4-Column Active Inline Assign Table:
  // 1) Asisten, 2) Jam Masuk & Shift ("07:53 · 1"), 3) Status, 4) Role dropdown + 3-dots backup button
  const attendeeColumns = useMemo<Array<TableColumn<AttendeeTableRow>>>(
    () => [
      {
        key: 'name',
        header: 'Asisten',
        render: (row) => (
          <div className={`flex flex-wrap items-center gap-1.5 ${row.isLate ? 'opacity-50' : ''}`}>
            <span className="font-medium text-[var(--color-text)]">{row.name}</span>
            {row.isBackup && (
              <Badge variant="warning" label={row.note || 'Backup'} />
            )}
            {row.assigned && row.assigned.role === 'PENILAI' && row.assigned.rowLabel && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--color-success-soft)] text-[var(--color-success)]">
                Baris {row.assigned.rowLabel}
              </span>
            )}
            {!row.isLate && row.alreadyPjlToday && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]">
                Sudah PJL
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'checkInTime',
        header: 'Jam Masuk & Shift',
        align: 'left',
        render: (row) => (
          <span
            className={`text-xs font-mono tabular-nums text-[var(--color-text-muted)] ${
              row.isLate ? 'opacity-50' : ''
            }`}
          >
            {row.hasCheckedIn && row.checkInTime
              ? `${row.checkInTime} · ${row.checkInShiftNumber ?? selectedShiftNum ?? '-'}`
              : '—'}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        align: 'left',
        render: (row) => (
          <div className={row.isLate ? 'opacity-65' : ''}>
            {row.isLate ? (
              <Badge variant="danger" label={`Terlambat +${row.lateByMinutes}m`} />
            ) : row.hasCheckedIn ? (
              <Badge variant="success" label="Hadir" />
            ) : (
              <Badge variant="neutral" label="Belum Hadir" />
            )}
          </div>
        ),
      },
      {
        key: 'role',
        header: 'Role',
        align: 'right',
        render: (row) => {
          const disableDropdown = isShiftLocked || row.isLate;
          const pjlBlocked = usedPjlElsewhereSet.has(row.memberId) && row.role !== 'PJL';
          return (
            <div className="inline-flex items-center justify-end gap-1.5">
              <select
                aria-label={`Role untuk ${row.name}`}
                disabled={disableDropdown}
                value={row.role}
                onChange={(e) => handleInlineRoleChange(row.memberId, e.target.value as DraftRole)}
                className={`h-8 px-2 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] ${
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

              {/* 3-dots backup/settings button stays ENABLED even for late rows! */}
              <button
                type="button"
                disabled={isShiftLocked}
                onClick={() => openRowSettingsModal(row)}
                title={`Pengaturan backup ${row.name}`}
                aria-label={`Pengaturan backup ${row.name}`}
                className={`inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] transition-colors ${
                  isShiftLocked
                    ? 'opacity-40 cursor-not-allowed'
                    : 'hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] cursor-pointer'
                }`}
              >
                <MoreVertical className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          );
        },
      },
    ],
    [
      handleInlineRoleChange,
      isShiftLocked,
      openRowSettingsModal,
      selectedShiftNum,
      usedPjlElsewhereSet,
    ]
  );

  return (
    <div className="space-y-5">
      {/* Page Title + 2 Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight">Assign Aslab</h1>
          {dayState && !dayState.isToday && (
            <Badge variant="warning" label={`Arsip: ${dayState.date}`} />
          )}
        </div>

        <div
          role="tablist"
          aria-label="Tab Assign Aslab"
          className="inline-flex items-center gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--color-bg)] border border-[var(--color-border)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'main'}
            onClick={() => setActiveTab('main')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
              activeTab === 'main'
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Assign</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'assistants'}
            onClick={() => setActiveTab('assistants')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
              activeTab === 'assistants'
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Daftar Asisten</span>
          </button>
        </div>
      </div>

      {/* TAB 1: ASSIGN (ACTIVE INLINE TABLE) */}
      {activeTab === 'main' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[var(--color-text)]">
                {dayState?.dayLabel || 'Memuat tanggal...'}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                onClick={() => {
                  void loadDayData(selectedDate, true);
                  void loadSchedules();
                }}
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Segarkan
              </Button>
            </div>
          </div>

          {/* Shift Bar */}
          {!isHolidayDay && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] bg-[var(--color-bg)] border border-[var(--color-border)]">
              <div className="flex flex-wrap items-center gap-2">
                {scheduleInfo.shifts.map((s) => {
                  const isActive = selectedShiftNum !== null && s.shiftNumber === selectedShiftNum;
                  const savedCount =
                    dayState?.archive.shifts[String(s.shiftNumber)]?.members?.length || 0;
                  const canClick = manualShiftMode;
                  return (
                    <button
                      key={s.shiftNumber}
                      type="button"
                      disabled={!canClick}
                      onClick={() => {
                        if (canClick) setSelectedShiftNum(s.shiftNumber);
                      }}
                      className={`px-3 py-1.5 rounded-[var(--radius-md)] border text-left transition-colors ${
                        isActive
                          ? s.isBreak
                            ? 'bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-[var(--color-warning-border)]'
                            : 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                          : canClick
                            ? 'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border)] hover:border-[var(--color-border-strong)] cursor-pointer'
                            : 'bg-[var(--color-surface)] text-[var(--color-text-muted)] border-[var(--color-border)] opacity-60 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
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
                            <span
                              className={`inline-flex items-center gap-0.5 text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                                isActive
                                  ? 'bg-white/20 text-[var(--color-accent-text)]'
                                  : 'bg-[var(--color-success-soft)] text-[var(--color-success)]'
                              }`}
                            >
                              <CheckCircle2 className="w-2.5 h-2.5" aria-hidden="true" />
                              {savedCount}
                            </span>
                          )
                        )}
                      </div>
                      <span
                        className={`block text-[10px] font-mono tabular-nums mt-0.5 ${
                          isActive && !s.isBreak ? 'opacity-85' : 'text-[var(--color-text-subtle)]'
                        }`}
                      >
                        {s.startTime}–{s.endTime}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5 pl-1">
                <SlidersHorizontal
                  className="w-3.5 h-3.5 text-[var(--color-text-muted)] shrink-0"
                  aria-hidden="true"
                />
                <span className="text-xs font-medium text-[var(--color-text)] whitespace-nowrap">
                  Atur Manual
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={manualShiftMode}
                  aria-label="Aktifkan atau nonaktifkan Atur Manual Shift"
                  onClick={() => {
                    const next = !manualShiftMode;
                    setManualShiftMode(next);
                    if (next) {
                      if (selectedShiftNum === null && scheduleInfo.shifts.length > 0) {
                        setSelectedShiftNum(scheduleInfo.shifts[0].shiftNumber);
                      }
                    } else if (dayState) {
                      if (
                        dayState.currentServerShiftNumber === null ||
                        !scheduleInfo.shifts.some(
                          (s) => s.shiftNumber === dayState.currentServerShiftNumber
                        )
                      ) {
                        setSelectedShiftNum(null);
                      } else {
                        setSelectedShiftNum(dayState.currentServerShiftNumber);
                      }
                    }
                  }}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    manualShiftMode
                      ? 'bg-[var(--color-accent)] border-[var(--color-accent)]'
                      : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-xs transition-transform ${
                      manualShiftMode
                        ? 'translate-x-[17px] bg-[var(--color-accent-text)]'
                        : 'translate-x-[2px] bg-white dark:bg-slate-300'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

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
                  Assign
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
              <Card
                action={
                  <div className="flex flex-wrap items-center gap-3">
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
                        Assign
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
                        {isCurrentShiftSaved ? 'Update Assign' : 'Assign'}
                      </Button>
                    )}
                  </div>
                }
                title={
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span>
                      {isBreakShift
                        ? `${currentShiftDef.label} · ${currentShiftDef.breakLabel || 'Jam Kos'}`
                        : `Asisten Hadir ${currentShiftDef.label}`}
                    </span>

                    {/* Filter buttons beside table title */}
                    {!isBreakShift && (
                      <div
                        role="group"
                        aria-label="Filter daftar asisten"
                        className="inline-flex items-center gap-1 p-0.5 rounded-[var(--radius-sm)] bg-[var(--color-bg)] border border-[var(--color-border)] font-normal"
                      >
                        {(
                          [
                            { id: 'all', label: `Semua (${filterCounts.all})` },
                            { id: 'present', label: `Hadir (${filterCounts.present})` },
                            { id: 'late', label: `Terlambat (${filterCounts.late})` },
                          ] as const
                        ).map((tab) => {
                          const active = attendeeFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setAttendeeFilter(tab.id)}
                              className={`px-2 py-1 text-[11px] rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                              }`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                }
              >
                {isBreakShift ? (
                  <div className="py-8 px-4 text-center space-y-2">
                    <div className="w-10 h-10 mx-auto rounded-full bg-[var(--color-warning-soft)] border border-[var(--color-warning-border)] flex items-center justify-center text-[var(--color-warning)]">
                      <Coffee className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-[var(--color-text)]">
                      {currentShiftDef.breakLabel || 'Jam Kos / Istirahat'}
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {currentShiftDef.isCompletedShift
                        ? `${currentShiftDef.label} (${scheduleInfo.weekdayName}) telah ditandai tidak ada pertemuan lagi ke depannya.`
                        : `Tidak ada sesi praktikum pada pukul ${currentShiftDef.startTime} – ${currentShiftDef.endTime}.`}
                    </p>
                  </div>
                ) : (
                  <Table
                    columns={attendeeColumns}
                    rows={filteredTableRows}
                    rowKey={(r) => r.memberId}
                    emptyText={
                      attendeeFilter === 'present'
                        ? 'Belum ada asisten yang hadir tepat waktu.'
                        : attendeeFilter === 'late'
                          ? 'Tidak ada asisten yang terlambat pada shift ini.'
                          : 'Belum ada jadwal atau asisten yang hadir hari ini.'
                    }
                  />
                )}
              </Card>

              {/* Copyable Output */}
              {cumulativeCopyText && (
                <Card
                  title="Hasil Assign"
                  action={
                    <div className="flex items-center gap-2">
                      {dayState && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDownloadJson(dayState.archive)}
                          title="Unduh Backup JSON"
                          aria-label="Unduh Backup JSON"
                        >
                          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </Button>
                      )}
                      <Button size="sm" onClick={() => void handleCopyOutput()}>
                        {copied ? (
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {copied ? 'Disalin' : 'Salin'}
                      </Button>
                    </div>
                  }
                >
                  <pre className="p-4 rounded-[var(--radius-md)] bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-mono leading-relaxed whitespace-pre-wrap text-[var(--color-text)] select-all overflow-x-auto">
                    {cumulativeCopyText}
                  </pre>
                </Card>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: DAFTAR ASISTEN */}
      {activeTab === 'assistants' && (
        <div className="space-y-5">
          {/* Jadwal Jaga Asisten (2 Tab: Tambah Manual / Import Excel + Container Shift 1–5 Hari Ini) */}
          <ScheduleImportCard
            allMembers={dayState?.allMembers || []}
            onSchedulesLoaded={(nextState) => setScheduleState(nextState)}
            onImported={() => {
              invalidateCachePrefix('aslab_day:');
              void loadDayData(selectedDate, true);
              void loadSchedules();
            }}
          />

          {/* Passive buttons opening Modals for Daftarkan Asisten Baru & Daftar Asisten */}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAddAssistantModalOpen(true)}
            >
              <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
              Daftarkan Asisten Baru
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAssistantListModalOpen(true)}
            >
              <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
              Daftar Asisten ({allAssistants.length})
            </Button>
          </div>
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
        title={`Konfirmasi Assign ${currentShiftDef?.label || ''}`}
        description="Pilih jumlah baris praktikan. Pembagian role & baris otomatis diterapkan dan teks hasil assign langsung dibuat."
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
              Ya, Assign & Buat Teks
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
                        ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                        : 'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border-strong)]/40 hover:border-[var(--color-accent)]'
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

          <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 space-y-2">
            <p className="text-xs font-semibold text-[var(--color-text)]">
              Apakah pembagian berikut sudah benar? ({previewFinalizedMembers.length} orang)
            </p>
            {previewFinalizedMembers.length === 0 ? (
              <p className="text-xs text-[var(--color-text-muted)]">
                Belum ada asisten yang hadir tepat waktu untuk di-assign.
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {previewFinalizedMembers.map((m) => (
                  <li
                    key={m.memberId}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-medium text-[var(--color-text)] truncate">
                      {m.name}
                      {m.isBackup ? ` (${m.note || 'Backup'})` : ''}
                    </span>
                    <Badge
                      variant={m.role === 'PJ' ? 'success' : m.role === 'PJL' ? 'warning' : 'neutral'}
                      label={formatRoleBadge(m.role, m.rowLabel)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Modal>

      {/* 3-DOTS BACKUP & ROW SETTINGS MODAL (Enabled even on late rows!) */}
      <Modal
        open={Boolean(settingsRow)}
        variant="info"
        mode="dialog"
        onClose={() => setSettingsRow(null)}
        title={`Pengaturan · ${settingsRow?.name || ''}`}
        description={
          settingsRow?.isLate
            ? `Asisten ini tercatat terlambat (+${settingsRow.lateByMinutes}m). Aktifkan backup apabila ada pengganti/dispensasi.`
            : 'Atur status backup atau label baris khusus untuk asisten ini.'
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setSettingsRow(null)}>
              Batal
            </Button>
            <Button size="sm" type="submit" form="row-settings-form">
              Simpan
            </Button>
          </>
        }
      >
        <form
          id="row-settings-form"
          onSubmit={handleSaveRowSettings}
          className="space-y-4 text-left"
        >
          <div className="flex items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)]">
            <div>
              <p className="text-xs font-semibold text-[var(--color-text)]">
                Mode Backup / Pengganti
              </p>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Sertakan asisten ini ke dalam teks assign meskipun terlambat / belum absen.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={modalIsBackup}
              aria-label="Aktifkan mode backup"
              onClick={() => setModalIsBackup((v) => !v)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                modalIsBackup
                  ? 'bg-[var(--color-accent)] border-[var(--color-accent)]'
                  : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-xs transition-transform ${
                  modalIsBackup
                    ? 'translate-x-[17px] bg-[var(--color-accent-text)]'
                    : 'translate-x-[2px] bg-white dark:bg-slate-300'
                }`}
              />
            </button>
          </div>

          {modalIsBackup && (
            <Input
              label="Keterangan / Nama yang Di-backup"
              value={modalBackupNote}
              onChange={(e) => setModalBackupNote(e.target.value)}
              placeholder="Contoh: Backup Budi Santoso"
            />
          )}

          {settingsRow?.role === 'PENILAI' && (
            <Input
              label="Label Baris Khusus (Opsional)"
              value={modalRowLabel}
              onChange={(e) => setModalRowLabel(e.target.value.toUpperCase())}
              placeholder="Kosongkan untuk otomatis (mis. A, B, E1)"
            />
          )}
        </form>
      </Modal>

      {/* MODAL: DAFTARKAN ASISTEN BARU (Passive button trigger) */}
      <Modal
        open={addAssistantModalOpen}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!addingAslab) setAddAssistantModalOpen(false);
        }}
        title="Daftarkan Asisten Baru"
        description="Cukup isi nama dan password agar asisten langsung bisa login dan scan QR."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={addingAslab}
              onClick={() => setAddAssistantModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="add-simple-aslab-form"
              size="sm"
              loading={addingAslab}
            >
              <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Daftar Asisten
            </Button>
          </>
        }
      >
        <form
          id="add-simple-aslab-form"
          onSubmit={(e) => void handleAddSimpleAssistant(e)}
          className="space-y-3.5 text-left"
        >
          <Input
            label="Nama"
            value={newAslabName}
            onChange={(e) => setNewAslabName(e.target.value)}
            placeholder="Masukkan nama asisten"
            autoFocus
            required
          />
          <Input
            label="Password"
            type={showNewPassword ? 'text' : 'password'}
            value={newAslabPassword}
            onChange={(e) => setNewAslabPassword(e.target.value)}
            placeholder="Minimal 4 karakter"
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                aria-label={showNewPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
              >
                {showNewPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            }
          />
        </form>
      </Modal>

      {/* MODAL: DAFTAR ASISTEN & PASSWORD (Passive button trigger) */}
      <Modal
        open={assistantListModalOpen}
        variant="info"
        mode="drawer"
        onClose={() => setAssistantListModalOpen(false)}
        title={`Daftar Asisten (${allAssistants.length})`}
        description="Edit password apabila asisten lupa kata sandi akunnya."
        footer={
          <Button variant="outline" size="sm" onClick={() => setAssistantListModalOpen(false)}>
            Tutup
          </Button>
        }
      >
        {allAssistants.length === 0 ? (
          <div className="py-6 flex flex-col items-center text-center gap-3">
            <StoryIllustration variant="empty" className="w-36" />
            <p className="text-xs text-[var(--color-text-muted)]">
              Belum ada asisten yang terdaftar.
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-left">
            <Table
              columns={assistantColumns}
              rows={paginatedAssistants}
              rowKey={(r) => r.id}
              emptyText="Belum ada asisten yang terdaftar."
            />

            {allAssistants.length > ASSISTANTS_PAGE_SIZE && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1">
                <span className="text-xs text-[var(--color-text-muted)]">
                  Menampilkan {(safeAssistantsPage - 1) * ASSISTANTS_PAGE_SIZE + 1}–
                  {Math.min(safeAssistantsPage * ASSISTANTS_PAGE_SIZE, allAssistants.length)} dari{' '}
                  {allAssistants.length} asisten
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safeAssistantsPage <= 1}
                    onClick={() => setAssistantsPage((p) => Math.max(1, p - 1))}
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </Button>
                  <span className="px-2.5 text-xs font-mono text-[var(--color-text-muted)]">
                    {safeAssistantsPage} / {totalAssistantPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={safeAssistantsPage >= totalAssistantPages}
                    onClick={() =>
                      setAssistantsPage((p) => Math.min(totalAssistantPages, p + 1))
                    }
                    aria-label="Halaman berikutnya"
                  >
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* EDIT ASSISTANT PASSWORD MODAL */}
      <Modal
        open={Boolean(editingPasswordMember)}
        variant="info"
        mode="dialog"
        onClose={() => {
          setEditingPasswordMember(null);
          setEditPasswordInput('');
          setShowEditPassword(false);
        }}
        title="Ubah Password Asisten"
        description={
          editingPasswordMember
            ? `Atur password baru untuk ${editingPasswordMember.name} (#${editingPasswordMember.code}).`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingPasswordMember(null);
                setEditPasswordInput('');
                setShowEditPassword(false);
              }}
            >
              Batal
            </Button>
            <Button
              size="sm"
              type="submit"
              form="edit-aslab-password-form"
              loading={savingEditPassword}
            >
              <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Simpan Password
            </Button>
          </>
        }
      >
        <form
          id="edit-aslab-password-form"
          onSubmit={(e) => void handleSaveEditedPassword(e)}
          className="space-y-3 text-left"
        >
          <Input
            label="Password Baru"
            type={showEditPassword ? 'text' : 'password'}
            value={editPasswordInput}
            onChange={(e) => setEditPasswordInput(e.target.value)}
            placeholder="Minimal 4 karakter"
            autoFocus
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowEditPassword((v) => !v)}
                aria-label={showEditPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
              >
                {showEditPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            }
          />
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
