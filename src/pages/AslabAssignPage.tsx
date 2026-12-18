import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Archive,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Coffee,
  Copy,
  Download,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Wand2,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Table, type TableColumn } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import {
  distributeLabRows,
  evaluateShiftLateness,
  formatAslabCopyText,
  getActiveShiftsForDate,
  type AslabArchiveSummary,
  type AslabAttendanceEntry,
  type AslabDailyArchive,
  type AslabRole,
  type AslabSettings,
  type AslabShiftMember,
} from '../config/aslabConfig';
import { apiRequest, ApiError } from '../services/api';

interface AslabDayStateResponse {
  todayDate: string;
  date: string;
  dayLabel: string;
  isToday: boolean;
  serverTimeLabel: string;
  serverNowMinutes: number;
  currentServerShiftNumber: number;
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

interface DraftShiftMember {
  memberId: number;
  name: string;
  code: string;
  role: DraftRole;
  rowLabel: string;
  isBackup: boolean;
  note: string;
  checkInTime?: string;
}

interface AttendeeTableRow {
  memberId: number;
  name: string;
  code: string;
  checkInTime: string;
  isLate: boolean;
  lateByMinutes: number;
  alreadyPjlToday: boolean;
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

function formatRoleBadge(member: AslabShiftMember): string {
  if (member.role === 'PJ') return 'PJ';
  if (member.role === 'PJL') return 'PJL';
  return member.rowLabel.trim() ? `Baris ${member.rowLabel.trim()}` : 'Penilai';
}

export function AslabAssignPage() {
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState<'main' | 'settings'>('main');
  const [selectedDate, setSelectedDate] = useState<string | undefined>(undefined);
  const [dayState, setDayState] = useState<AslabDayStateResponse | null>(null);
  const [archives, setArchives] = useState<AslabArchiveSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [manualShiftMode, setManualShiftMode] = useState(false);
  const [selectedShiftNum, setSelectedShiftNum] = useState<number>(1);

  // Assign Modal state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [rowsCount, setRowsCount] = useState<number>(5);
  const [draftMembers, setDraftMembers] = useState<DraftShiftMember[]>([]);
  const [draftStandbyIds, setDraftStandbyIds] = useState<number[]>([]);
  const [showReserveList, setShowReserveList] = useState(false);
  const [savingShift, setSavingShift] = useState(false);
  const [copied, setCopied] = useState(false);

  // Backup Target sub-modal state (triggered when switching Backup ON for a member)
  const [backupModalMember, setBackupModalMember] = useState<DraftShiftMember | null>(null);
  const [backupTargetName, setBackupTargetName] = useState('');

  // Settings tab state
  const [lateLimitInput, setLateLimitInput] = useState('10');
  const [defaultRowsInput, setDefaultRowsInput] = useState('5');
  const [maxAssignInput, setMaxAssignInput] = useState('6');
  const [savingSettings, setSavingSettings] = useState(false);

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
  const [togglingRoleId, setTogglingRoleId] = useState<number | null>(null);

  const importFileRef = useRef<HTMLInputElement | null>(null);

  const loadDayAndArchives = useCallback(
    async (targetDate?: string) => {
      setLoading(true);
      try {
        const query = targetDate ? `?date=${encodeURIComponent(targetDate)}` : '';
        const [dayRes, archRes] = await Promise.all([
          apiRequest<AslabDayStateResponse>(`/aslab/day${query}`),
          apiRequest<{ archives: AslabArchiveSummary[] }>('/aslab/archives'),
        ]);
        const data = dayRes.data;
        setDayState(data);
        setArchives(archRes.data.archives || []);
        setLateLimitInput(String(data.settings.lateLimitMinutes));
        setDefaultRowsInput(String(data.settings.defaultRowsCount));
        setMaxAssignInput(String(data.settings.maxAssignPerShift));

        const scheduleInfo = getActiveShiftsForDate(data.date);
        if (!manualShiftMode && scheduleInfo.shifts.length > 0) {
          const serverShiftValid = scheduleInfo.shifts.some(
            (s) => s.shiftNumber === data.currentServerShiftNumber
          );
          setSelectedShiftNum(
            serverShiftValid ? data.currentServerShiftNumber : scheduleInfo.shifts[0].shiftNumber
          );
        } else if (
          scheduleInfo.shifts.length > 0 &&
          !scheduleInfo.shifts.some((s) => s.shiftNumber === selectedShiftNum)
        ) {
          setSelectedShiftNum(scheduleInfo.shifts[0].shiftNumber);
        }
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal memuat data Assign Aslab',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setLoading(false);
      }
    },
    [manualShiftMode, pushToast, selectedShiftNum]
  );

  useEffect(() => {
    void loadDayAndArchives(selectedDate);
  }, [loadDayAndArchives, selectedDate]);

  const scheduleInfo = useMemo(
    () => getActiveShiftsForDate(dayState?.date || new Date().toISOString().slice(0, 10)),
    [dayState?.date]
  );

  // Keep selectedShiftNum strictly following server shift whenever manualShiftMode is OFF
  useEffect(() => {
    if (!dayState || manualShiftMode || scheduleInfo.shifts.length === 0) return;
    const targetShift = scheduleInfo.shifts.some(
      (s) => s.shiftNumber === dayState.currentServerShiftNumber
    )
      ? dayState.currentServerShiftNumber
      : scheduleInfo.shifts[0].shiftNumber;
    if (selectedShiftNum !== targetShift) {
      setSelectedShiftNum(targetShift);
    }
  }, [dayState, manualShiftMode, scheduleInfo.shifts, selectedShiftNum]);

  const currentShiftDef = useMemo(
    () =>
      scheduleInfo.shifts.find((s) => s.shiftNumber === selectedShiftNum) ||
      scheduleInfo.shifts[0] ||
      null,
    [scheduleInfo.shifts, selectedShiftNum]
  );

  const isBreakShift = Boolean(currentShiftDef?.isBreak);

  const savedCurrentShift = useMemo(
    () => (dayState ? dayState.archive.shifts[String(selectedShiftNum)] ?? null : null),
    [dayState, selectedShiftNum]
  );

  const isCurrentShiftSaved = Boolean(savedCurrentShift && savedCurrentShift.members.length > 0);

  // Lock rule: while in the active shift, admin can edit/update freely.
  // Once moved to a next shift (later shift saved OR server clock moved past this shift), editing is locked.
  const hasLaterSavedShift = useMemo(() => {
    if (!dayState) return false;
    return Object.entries(dayState.archive.shifts || {}).some(
      ([k, shift]) => Number(k) > selectedShiftNum && shift.members.length > 0
    );
  }, [dayState, selectedShiftNum]);

  const isShiftLocked = useMemo(() => {
    if (!dayState) return true;
    if (isBreakShift) return true;
    if (!dayState.isToday) return true;
    if (hasLaterSavedShift) return true;
    if (!manualShiftMode && selectedShiftNum < dayState.currentServerShiftNumber) return true;
    if (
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
      if (Number(k) === selectedShiftNum) continue;
      for (const m of shift.members) {
        if (m.role === 'PJL') {
          set.add(m.memberId);
        }
      }
    }
    return set;
  }, [dayState, selectedShiftNum]);

  // Evaluate today's attendees against the active shift start time + late limit
  const evaluatedAttendees = useMemo(() => {
    if (!dayState || !currentShiftDef) return [];
    const limit = dayState.settings.lateLimitMinutes;
    return dayState.attendances.map((a) => {
      const { isLate, lateByMinutes } = evaluateShiftLateness(
        a.checkInTime,
        currentShiftDef,
        limit
      );
      return {
        ...a,
        isLate,
        lateByMinutes,
        alreadyPjlToday: usedPjlElsewhereSet.has(a.memberId),
      };
    });
  }, [currentShiftDef, dayState, usedPjlElsewhereSet]);

  const eligibleAttendees = useMemo(
    () => evaluatedAttendees.filter((a) => !a.isLate),
    [evaluatedAttendees]
  );

  const lateAttendees = useMemo(
    () =>
      evaluatedAttendees.filter(
        (a) => a.isLate && !draftMembers.some((d) => d.memberId === a.memberId)
      ),
    [draftMembers, evaluatedAttendees]
  );

  // Build rows for the single main "Asisten Hadir" table
  const attendeeTableRows = useMemo<AttendeeTableRow[]>(() => {
    const assignedMap = new Map<number, AslabShiftMember>();
    for (const m of savedCurrentShift?.members || []) {
      assignedMap.set(m.memberId, m);
    }

    const rows: AttendeeTableRow[] = evaluatedAttendees.map((att) => ({
      memberId: att.memberId,
      name: att.name,
      code: att.code,
      checkInTime: att.checkInTime,
      isLate: att.isLate,
      lateByMinutes: att.lateByMinutes,
      alreadyPjlToday: att.alreadyPjlToday,
      assigned: assignedMap.get(att.memberId),
    }));

    const existingIds = new Set(rows.map((r) => r.memberId));
    for (const m of savedCurrentShift?.members || []) {
      if (!existingIds.has(m.memberId)) {
        rows.push({
          memberId: m.memberId,
          name: m.name,
          code: m.code,
          checkInTime: m.checkInTime || '—',
          isLate: false,
          lateByMinutes: 0,
          alreadyPjlToday: usedPjlElsewhereSet.has(m.memberId),
          assigned: m,
        });
      }
    }

    return rows;
  }, [evaluatedAttendees, savedCurrentShift, usedPjlElsewhereSet]);

  const maxAssign = dayState?.settings.maxAssignPerShift ?? 6;

  // Reserve / Cadangan candidates for "+ Tambah Asisten" inside modal:
  // 1) Eligible on-time attendees not currently in draftMembers (including removed/standby or overflow > maxAssign)
  // 2) Active registered members who haven't checked in yet and aren't in draftMembers or late
  const reserveCandidates = useMemo(() => {
    if (!dayState) return [];
    const inDraft = new Set(draftMembers.map((m) => m.memberId));
    const lateIds = new Set(evaluatedAttendees.filter((a) => a.isLate).map((a) => a.memberId));

    const result: Array<{
      memberId: number;
      name: string;
      code: string;
      checkInTime?: string;
    }> = [];
    const seen = new Set<number>();

    // First: on-time attendees not currently in draft (e.g. removed to cadangan or overflow beyond maxAssign)
    for (const att of eligibleAttendees) {
      if (inDraft.has(att.memberId) || seen.has(att.memberId)) continue;
      seen.add(att.memberId);
      result.push({
        memberId: att.memberId,
        name: att.name,
        code: att.code,
        checkInTime: att.checkInTime,
      });
    }

    // Second: other active registered assistants not checked in & not late
    for (const m of dayState.allMembers) {
      if (!m.isActive || inDraft.has(m.id) || lateIds.has(m.id) || seen.has(m.id)) continue;
      seen.add(m.id);
      result.push({
        memberId: m.id,
        name: m.name,
        code: m.code,
      });
    }

    return result;
  }, [dayState, draftMembers, eligibleAttendees, evaluatedAttendees]);

  // Smart comma-separated lab row distribution for PENILAI members
  const applyRowDistribution = useCallback(
    (members: DraftShiftMember[], targetRows: number): DraftShiftMember[] => {
      const penilaiIndexes: number[] = [];
      members.forEach((m, idx) => {
        if (m.role === 'PENILAI') penilaiIndexes.push(idx);
      });
      const labels = distributeLabRows(targetRows, penilaiIndexes.length);
      return members.map((m, idx) => {
        if (m.role !== 'PENILAI') return { ...m, rowLabel: '' };
        const pIdx = penilaiIndexes.indexOf(idx);
        return { ...m, rowLabel: labels[pIdx] ?? '' };
      });
    },
    []
  );

  // Build initial pre-populated Susunan Penugasan with role = '' ("PILIH ROLE")
  // Prioritizes on-time attendees who were NOT moved to cadangan in previous shifts, capped at maxAssign.
  const buildInitialPrepopulatedDraft = useCallback((): {
    members: DraftShiftMember[];
    standbyIds: number[];
  } => {
    const persistedStandby = dayState?.archive.standbyMemberIds || [];
    const standbySet = new Set(persistedStandby);

    const activePool = eligibleAttendees
      .filter((att) => !standbySet.has(att.memberId))
      .slice(0, maxAssign);

    return {
      members: activePool.map((att) => ({
        memberId: att.memberId,
        name: att.name,
        code: att.code,
        role: '',
        rowLabel: '',
        isBackup: false,
        note: '',
        checkInTime: att.checkInTime,
      })),
      standbyIds: [...persistedStandby],
    };
  }, [dayState?.archive.standbyMemberIds, eligibleAttendees, maxAssign]);

  // Open Assign Modal
  const openAssignModal = () => {
    if (!dayState || isShiftLocked || isBreakShift) return;
    if (savedCurrentShift && savedCurrentShift.members.length > 0) {
      setRowsCount(savedCurrentShift.rowsCount || dayState.settings.defaultRowsCount);
      setDraftMembers(savedCurrentShift.members.map((m) => ({ ...m })));
      setDraftStandbyIds([...(dayState.archive.standbyMemberIds || [])]);
    } else {
      setRowsCount(dayState.settings.defaultRowsCount);
      const initial = buildInitialPrepopulatedDraft();
      setDraftMembers(initial.members);
      setDraftStandbyIds(initial.standbyIds);
    }
    setShowReserveList(false);
    setBackupModalMember(null);
    setBackupTargetName('');
    setAssignModalOpen(true);
  };

  // Reset Form: resets roles to "PILIH ROLE", clears backup flags, restores pre-populated list
  const handleResetModalForm = () => {
    if (dayState) {
      setRowsCount(dayState.settings.defaultRowsCount);
    }
    setDraftMembers((prev) =>
      prev.map((m) => ({
        ...m,
        role: '',
        rowLabel: '',
        isBackup: false,
        note: '',
      }))
    );
    setShowReserveList(false);
    pushToast({ type: 'info', title: 'Form assign direset' });
  };

  // Auto Assign ONLY runs on active members currently in draftMembers (respects cadangan & excludes late)
  const handleAutoAssign = () => {
    if (!dayState || !currentShiftDef) return;
    if (draftMembers.length === 0) {
      pushToast({
        type: 'warning',
        title: 'Belum ada asisten di susunan',
        message: 'Tambahkan asisten dari daftar cadangan terlebih dahulu.',
      });
      return;
    }

    const pool = draftMembers.slice(0, maxAssign);

    // Rotate PJ fairly across shifts today
    const pjCounts = new Map<number, number>();
    for (const [k, shift] of Object.entries(dayState.archive.shifts || {})) {
      if (Number(k) === selectedShiftNum) continue;
      for (const m of shift.members) {
        if (m.role === 'PJ') {
          pjCounts.set(m.memberId, (pjCounts.get(m.memberId) || 0) + 1);
        }
      }
    }

    const remaining = [...pool];
    const assigned: DraftShiftMember[] = [];

    // 1. Pick 1 PJ
    if (remaining.length > 0) {
      remaining.sort((a, b) => (pjCounts.get(a.memberId) || 0) - (pjCounts.get(b.memberId) || 0));
      const pj = remaining.shift()!;
      assigned.push({ ...pj, role: 'PJ', rowLabel: '' });
    }

    // 2. Pick 1 PJL ONLY from those who haven't been PJL in another shift today
    if (remaining.length > 0) {
      const pjlIdx = remaining.findIndex((a) => !usedPjlElsewhereSet.has(a.memberId));
      if (pjlIdx !== -1) {
        const [pjl] = remaining.splice(pjlIdx, 1);
        assigned.push({ ...pjl, role: 'PJL', rowLabel: '' });
      }
    }

    // 3. Remaining become Asisten Penilai with comma-separated row distribution
    for (const ev of remaining) {
      assigned.push({ ...ev, role: 'PENILAI', rowLabel: '' });
    }

    const withRows = applyRowDistribution(assigned, rowsCount);
    setDraftMembers(withRows);
    pushToast({
      type: 'success',
      title: `Auto Assign ${currentShiftDef.label} selesai`,
      message: `${withRows.length} asisten ditugaskan otomatis.`,
    });
  };

  const updateMemberRole = (memberId: number, role: DraftRole) => {
    if (role === 'PJL' && usedPjlElsewhereSet.has(memberId)) {
      pushToast({
        type: 'warning',
        title: 'Tidak bisa menjadi PJL lagi',
        message: 'Asisten ini sudah menjadi PJL pada sesi lain hari ini (maks. 1x per hari).',
      });
      return;
    }
    if (role === 'PJ' && draftMembers.some((m) => m.role === 'PJ' && m.memberId !== memberId)) {
      pushToast({
        type: 'warning',
        title: 'PJ hanya untuk 1 orang',
        message: 'Ubah role PJ sebelumnya terlebih dahulu.',
      });
      return;
    }
    if (role === 'PJL' && draftMembers.some((m) => m.role === 'PJL' && m.memberId !== memberId)) {
      pushToast({
        type: 'warning',
        title: 'PJL hanya untuk 1 orang',
        message: 'Ubah role PJL sebelumnya terlebih dahulu.',
      });
      return;
    }

    const next = draftMembers.map((m) =>
      m.memberId === memberId ? { ...m, role, rowLabel: role === 'PENILAI' ? m.rowLabel : '' } : m
    );
    setDraftMembers(applyRowDistribution(next, rowsCount));
  };

  const updateMemberRowLabel = (memberId: number, rowLabel: string) => {
    setDraftMembers((prev) =>
      prev.map((m) => (m.memberId === memberId ? { ...m, rowLabel } : m))
    );
  };

  // Trash button moves member into Cadangan (standby) so they won't auto-enter future shifts
  const handleMoveToStandby = (memberId: number) => {
    const next = draftMembers.filter((m) => m.memberId !== memberId);
    setDraftMembers(applyRowDistribution(next, rowsCount));
    setDraftStandbyIds((prev) => (prev.includes(memberId) ? prev : [...prev, memberId]));
  };

  // Add from Cadangan expandable list into Susunan Penugasan
  const handleAddFromReserve = (candidate: (typeof reserveCandidates)[number]) => {
    if (draftMembers.length >= maxAssign) {
      pushToast({
        type: 'warning',
        title: `Maksimal ${maxAssign} asisten per sesi`,
        message: 'Hapus salah satu asisten di susunan terlebih dahulu.',
      });
      return;
    }
    const next: DraftShiftMember[] = [
      ...draftMembers,
      {
        memberId: candidate.memberId,
        name: candidate.name,
        code: candidate.code,
        role: '',
        rowLabel: '',
        isBackup: false,
        note: '',
        checkInTime: candidate.checkInTime,
      },
    ];
    setDraftMembers(applyRowDistribution(next, rowsCount));
    setDraftStandbyIds((prev) => prev.filter((id) => id !== candidate.memberId));
  };

  // Toggle Backup switch per member
  const handleToggleMemberBackup = (member: DraftShiftMember) => {
    if (member.isBackup) {
      // Turn OFF backup immediately
      setDraftMembers((prev) =>
        prev.map((m) =>
          m.memberId === member.memberId ? { ...m, isBackup: false, note: '' } : m
        )
      );
      return;
    }
    // Turn ON -> open sub-modal asking who they are backing up
    setBackupModalMember(member);
    setBackupTargetName(member.note.replace(/^Backup\s+/i, '').trim());
  };

  const handleConfirmBackupTarget = (e: FormEvent) => {
    e.preventDefault();
    if (!backupModalMember) return;
    const cleanTarget = backupTargetName.trim();
    if (!cleanTarget) {
      pushToast({
        type: 'warning',
        title: 'Isi nama asisten yang di-backup',
      });
      return;
    }
    setDraftMembers((prev) =>
      prev.map((m) =>
        m.memberId === backupModalMember.memberId
          ? { ...m, isBackup: true, note: `Backup ${cleanTarget}` }
          : m
      )
    );
    setBackupModalMember(null);
    setBackupTargetName('');
  };

  const handleSaveShift = async () => {
    if (!dayState || !currentShiftDef || isShiftLocked || isBreakShift) return;
    if (draftMembers.length === 0) {
      pushToast({
        type: 'warning',
        title: 'Belum ada asisten yang di-assign',
        message: 'Tambahkan asisten dari daftar cadangan terlebih dahulu.',
      });
      return;
    }

    const unassigned = draftMembers.filter((m) => !m.role);
    if (unassigned.length > 0) {
      pushToast({
        type: 'warning',
        title: 'Role belum lengkap',
        message: `Pilih role untuk ${unassigned.map((u) => u.name).join(', ')} atau klik Auto Assign.`,
      });
      return;
    }

    const finalizedMembers: AslabShiftMember[] = draftMembers.map((m) => ({
      memberId: m.memberId,
      name: m.name,
      code: m.code,
      role: m.role as AslabRole,
      rowLabel: m.role === 'PENILAI' ? m.rowLabel : '',
      isBackup: m.isBackup,
      note: m.note,
      checkInTime: m.checkInTime,
    }));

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
            standbyMemberIds: draftStandbyIds,
          },
        }
      );
      const updatedArchive = res.data.archive;
      saveLocalArchiveBackup(updatedArchive);
      setDayState((prev) => (prev ? { ...prev, archive: updatedArchive } : prev));
      const archRes = await apiRequest<{ archives: AslabArchiveSummary[] }>('/aslab/archives');
      setArchives(archRes.data.archives || []);
      setAssignModalOpen(false);
      pushToast({
        type: 'success',
        title: isCurrentShiftSaved
          ? `${currentShiftDef.label} diperbarui`
          : `${currentShiftDef.label} tersimpan`,
        message: 'Teks hasil assign siap disalin.',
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

  const handleDownloadArchiveByDate = async (date: string) => {
    try {
      const res = await apiRequest<{ archive: AslabDailyArchive }>(`/aslab/archives/${date}`);
      handleDownloadJson(res.data.archive);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengunduh JSON',
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const handleImportJsonFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<AslabDailyArchive>;
      const res = await apiRequest<{ archive: AslabDailyArchive }>('/aslab/archives/import', {
        method: 'POST',
        body: parsed,
      });
      saveLocalArchiveBackup(res.data.archive);
      setSelectedDate(res.data.archive.date);
      setActiveTab('main');
      pushToast({
        type: 'success',
        title: 'Arsip JSON dimuat',
        message: `Menampilkan data tanggal ${res.data.archive.date}.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengimpor JSON',
        message: err instanceof ApiError ? err.message : 'Pastikan file JSON valid.',
      });
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: AslabSettings }>('/aslab/settings', {
        method: 'PUT',
        body: {
          lateLimitMinutes: Number(lateLimitInput),
          defaultRowsCount: Number(defaultRowsInput),
          maxAssignPerShift: Number(maxAssignInput),
        },
      });
      setDayState((prev) => (prev ? { ...prev, settings: res.data.settings } : prev));
      pushToast({
        type: 'success',
        title: 'Pengaturan disimpan',
        message: `Batas terlambat: ${res.data.settings.lateLimitMinutes} menit.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan pengaturan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingSettings(false);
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
      await loadDayAndArchives(selectedDate);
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

  const handleToggleAssistantAdminRole = useCallback(
    async (member: { id: number; name: string; isAdmin?: boolean }) => {
      const nextIsAdmin = !member.isAdmin;
      setTogglingRoleId(member.id);
      try {
        await apiRequest(`/aslab/assistants/${member.id}/admin-role`, {
          method: 'PUT',
          body: { isAdmin: nextIsAdmin },
        });
        setDayState((prev) =>
          prev
            ? {
                ...prev,
                allMembers: prev.allMembers.map((m) =>
                  m.id === member.id ? { ...m, isAdmin: nextIsAdmin } : m
                ),
              }
            : prev
        );
        pushToast({
          type: 'success',
          title: nextIsAdmin ? 'Role Admin diberikan' : 'Role Admin dicabut',
          message: nextIsAdmin
            ? `${member.name} kini bisa login sebagai Admin menggunakan nama & passwordnya.`
            : `${member.name} kembali menjadi Asisten biasa.`,
        });
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal mengubah role',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setTogglingRoleId(null);
      }
    },
    [pushToast]
  );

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
        key: 'role',
        header: 'Role Admin',
        render: (row) => {
          const isAdmin = Boolean(row.isAdmin);
          const busy = togglingRoleId === row.id;
          return (
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={isAdmin}
                aria-label={`Berikan atau cabut role Admin untuk ${row.name}`}
                disabled={busy}
                onClick={() => void handleToggleAssistantAdminRole(row)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                  isAdmin
                    ? 'bg-[var(--color-accent)] border-[var(--color-accent)]'
                    : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full shadow-xs transition-transform ${
                    isAdmin
                      ? 'translate-x-[17px] bg-[var(--color-accent-text)]'
                      : 'translate-x-[2px] bg-white dark:bg-slate-300'
                  }`}
                />
              </button>
              <span className="text-xs text-[var(--color-text-muted)]">
                {isAdmin ? 'Admin' : 'Asisten'}
              </span>
            </div>
          );
        },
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
    [handleToggleAssistantAdminRole, togglingRoleId]
  );

  const attendeeColumns = useMemo<Array<TableColumn<AttendeeTableRow>>>(
    () => [
      {
        key: 'name',
        header: 'Nama',
        render: (row) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-[var(--color-text)]">{row.name}</span>
            {row.assigned?.isBackup && (
              <Badge variant="warning" label={row.assigned.note || 'Backup'} />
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
        header: 'Jam Masuk',
        align: 'right',
        render: (row) => (
          <span className="text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
            {row.checkInTime}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        align: 'right',
        render: (row) => {
          if (row.assigned) {
            return <Badge variant="success" label={formatRoleBadge(row.assigned)} />;
          }
          if (row.isLate) {
            return <Badge variant="danger" label={`Terlambat +${row.lateByMinutes}m`} />;
          }
          return <Badge variant="neutral" label="Siap" />;
        },
      },
    ],
    []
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
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Utama</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'settings'}
            onClick={() => setActiveTab('settings')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Pengaturan</span>
          </button>
        </div>
      </div>

      {/* TAB 1: UTAMA */}
      {activeTab === 'main' && (
        <div className="space-y-5">
          {/* Day & Date Header (NO subtitle below it) + Action buttons */}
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
              <Button variant="outline" size="sm" onClick={() => setActiveTab('settings')}>
                <History className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Arsip ({archives.length})
              </Button>
              <Button
                variant="outline"
                size="sm"
                loading={loading}
                onClick={() => void loadDayAndArchives(selectedDate)}
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Segarkan
              </Button>
            </div>
          </div>

          {/* Shift Bar (auto-locked to server clock unless Atur Manual is enabled) */}
          {!scheduleInfo.isHoliday && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] bg-[var(--color-bg)] border border-[var(--color-border)]">
              <div className="flex flex-wrap items-center gap-2">
                {scheduleInfo.shifts.map((s) => {
                  const isActive = s.shiftNumber === selectedShiftNum;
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
                            Istirahat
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

              {/* Atur Manual Switch */}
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
                    if (!next && dayState && scheduleInfo.shifts.length > 0) {
                      const valid = scheduleInfo.shifts.some(
                        (s) => s.shiftNumber === dayState.currentServerShiftNumber
                      );
                      setSelectedShiftNum(
                        valid
                          ? dayState.currentServerShiftNumber
                          : scheduleInfo.shifts[0].shiftNumber
                      );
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

          {/* Main Single Simple Card: Asisten Hadir Shift X + Assign Button */}
          {scheduleInfo.isHoliday ? (
            <Card>
              <p className="py-8 text-center text-sm text-[var(--color-text-muted)]">
                Hari Minggu tidak memiliki sesi aktif. Anda dapat membuka arsip hari sebelumnya di tab Pengaturan.
              </p>
            </Card>
          ) : (
            <>
              <Card
                title={
                  isBreakShift
                    ? `${currentShiftDef?.label || 'Shift 3'} · ${currentShiftDef?.breakLabel || 'Jam Kos / Istirahat'}`
                    : `Asisten Hadir ${currentShiftDef?.label || ''}`
                }
                action={
                  isBreakShift ? (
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
                    <Button size="sm" onClick={openAssignModal}>
                      <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      {isCurrentShiftSaved ? 'Edit Assign' : 'Assign'}
                    </Button>
                  )
                }
              >
                {isBreakShift ? (
                  <div className="py-8 px-4 text-center space-y-2">
                    <div className="w-10 h-10 mx-auto rounded-full bg-[var(--color-warning-soft)] border border-[var(--color-warning-border)] flex items-center justify-center text-[var(--color-warning)]">
                      <Coffee className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-[var(--color-text)]">
                      {currentShiftDef?.breakLabel || 'Jam Kos / Istirahat'}
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      Tidak ada sesi praktikum pada pukul {currentShiftDef?.startTime} –{' '}
                      {currentShiftDef?.endTime}.
                    </p>
                  </div>
                ) : (
                  <Table
                    columns={attendeeColumns}
                    rows={attendeeTableRows}
                    rowKey={(r) => r.memberId}
                    emptyText="Belum ada asisten yang hadir."
                  />
                )}
              </Card>

              {/* Copyable Output ONLY (shown after at least 1 shift is assigned) */}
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

      {/* TAB 2: PENGATURAN */}
      {activeTab === 'settings' && (
        <div className="space-y-5">
          {/* Row 1: Daftarkan Asisten Baru (Left) + Tabel Daftar Asisten & Password Paginasi 5/Hal (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5">
              <Card
                title="Daftarkan Asisten Baru"
                description="Cukup isi nama dan password agar asisten langsung bisa login dan scan QR."
              >
                <form onSubmit={(e) => void handleAddSimpleAssistant(e)} className="space-y-3.5">
                  <Input
                    label="Nama"
                    value={newAslabName}
                    onChange={(e) => setNewAslabName(e.target.value)}
                    placeholder="Masukkan nama asisten"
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
                  <div className="flex justify-end pt-1">
                    <Button type="submit" size="sm" loading={addingAslab}>
                      <UserPlus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Daftar Asisten
                    </Button>
                  </div>
                </form>
              </Card>
            </div>

            <div className="lg:col-span-7">
              <Card
                title="Daftar Asisten"
                description="Edit password apabila asisten lupa kata sandi akunnya."
                action={
                  <Badge
                    variant="neutral"
                    label={`${allAssistants.length} Asisten`}
                  />
                }
              >
                <div className="space-y-3">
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
                        {Math.min(safeAssistantsPage * ASSISTANTS_PAGE_SIZE, allAssistants.length)}{' '}
                        dari {allAssistants.length} asisten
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
              </Card>
            </div>
          </div>

          {/* Row 2: Aturan Keterlambatan (Left) + Backup & Arsip JSON (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-6">
              <Card
                title="Aturan Keterlambatan & Penugasan"
                description="Asisten yang scan melewati batas toleransi otomatis dinonaktifkan pada sesi berjalan."
              >
                <div className="space-y-4">
                  <Input
                    label="Batas Keterlambatan (Menit)"
                    type="number"
                    min={0}
                    max={120}
                    value={lateLimitInput}
                    onChange={(e) => setLateLimitInput(e.target.value)}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Maksimal Assign per Sesi"
                      type="number"
                      min={2}
                      max={10}
                      value={maxAssignInput}
                      onChange={(e) => setMaxAssignInput(e.target.value)}
                    />
                    <Input
                      label="Jumlah Baris Default"
                      type="number"
                      min={1}
                      max={6}
                      value={defaultRowsInput}
                      onChange={(e) => setDefaultRowsInput(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end pt-2">
                    <Button
                      size="sm"
                      loading={savingSettings}
                      onClick={() => void handleSaveSettings()}
                    >
                      <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Simpan Pengaturan
                    </Button>
                  </div>
                </div>
              </Card>
            </div>

            <div className="lg:col-span-6">
              <Card
                title="Backup & Arsip JSON Harian"
                description="Setiap hasil assign harian tersimpan otomatis dan dapat diunduh atau diimpor kembali."
                action={
                  <>
                    <input
                      ref={importFileRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={(e) => void handleImportJsonFile(e)}
                      className="hidden"
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => importFileRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Impor JSON
                    </Button>
                  </>
                }
              >
                {archives.length === 0 ? (
                  <div className="py-8 text-center text-sm text-[var(--color-text-muted)] space-y-2">
                    <Archive className="w-6 h-6 mx-auto opacity-40" aria-hidden="true" />
                    <p>Belum ada arsip penugasan yang tersimpan.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--color-border)]">
                    {archives.map((item) => (
                      <div
                        key={item.date}
                        className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--color-text)]">
                            {item.dayLabel}
                          </p>
                          <p className="text-xs text-[var(--color-text-muted)]">
                            <span className="font-mono">{item.date}</span> · {item.shiftCount} shift ·{' '}
                            {item.assignedCount} penugasan
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSelectedDate(
                                item.date === dayState?.todayDate ? undefined : item.date
                              );
                              setActiveTab('main');
                            }}
                          >
                            Muat Data
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleDownloadArchiveByDate(item.date)}
                            title="Unduh JSON"
                          >
                            <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}

      {/* ASSIGN MODAL POP-UP (State Info, Zero Outer Scroll, Only Susunan Penugasan Scrolls) */}
      <Modal
        open={assignModalOpen}
        variant="info"
        mode="drawer"
        bodyScrollable={false}
        onClose={() => setAssignModalOpen(false)}
        title={`Assign ${currentShiftDef?.label || ''}`}
        description={
          currentShiftDef ? `${currentShiftDef.startTime} – ${currentShiftDef.endTime}` : undefined
        }
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={handleResetModalForm}>
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Reset Form
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setAssignModalOpen(false)}>
                Batal
              </Button>
              <Button
                size="sm"
                loading={savingShift}
                onClick={() => void handleSaveShift()}
              >
                <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {isCurrentShiftSaved ? 'Update Assign' : 'Simpan Assign'}
              </Button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col flex-1 min-h-0 gap-3 text-left">
          {/* Fixed Toolbar: Jumlah Baris Praktikan (1–6) + Auto Assign ONLY */}
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--color-border)]">
            <label className="flex items-center gap-2 text-xs font-medium text-[var(--color-text-muted)]">
              <span>Jumlah Baris Praktikan</span>
              <select
                value={rowsCount}
                onChange={(e) => {
                  const nextCount = Number(e.target.value);
                  setRowsCount(nextCount);
                  setDraftMembers((prev) => applyRowDistribution(prev, nextCount));
                }}
                className="h-8 px-2.5 text-xs font-semibold bg-[var(--color-bg)] border border-[var(--color-border-strong)] rounded-[var(--radius-sm)] text-[var(--color-text)]"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>

            <Button size="sm" onClick={handleAutoAssign}>
              <Wand2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Auto Assign
            </Button>
          </div>

          {/* Susunan Penugasan Header + Conditional "+ Tambah Asisten" (only if cadangan exists) */}
          <div className="shrink-0 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--color-text-muted)]">
              Susunan Penugasan ({draftMembers.length}/{maxAssign})
            </span>

            {reserveCandidates.length > 0 && (
              <button
                type="button"
                onClick={() => setShowReserveList((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Tambah Asisten</span>
                {showReserveList ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {/* Expandable Asisten Cadangan List (ONLY Nama + Plus icon) */}
          {showReserveList && reserveCandidates.length > 0 && (
            <div className="shrink-0 max-h-28 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] divide-y divide-[var(--color-border)]">
              {reserveCandidates.map((cand) => (
                <div
                  key={cand.memberId}
                  className="flex items-center justify-between gap-2 px-3 py-1.5"
                >
                  <span className="text-xs font-medium text-[var(--color-text)] truncate">
                    {cand.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddFromReserve(cand)}
                    title={`Tambahkan ${cand.name}`}
                    aria-label={`Tambahkan ${cand.name}`}
                    className="inline-flex items-center justify-center w-6 h-6 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-[var(--color-accent-text)] hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* ONLY Scrollable Container: Susunan Penugasan (Active + Late Disabled Rows) */}
          <div className="flex-1 min-h-0 max-h-[42vh] overflow-y-auto space-y-2 pr-0.5">
            {draftMembers.length === 0 && lateAttendees.length === 0 ? (
              <div className="py-6 px-3 text-center text-xs text-[var(--color-text-subtle)] rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)]">
                Belum ada asisten di susunan.
                {reserveCandidates.length > 0
                  ? ' Klik Tambah Asisten untuk memilih dari cadangan.'
                  : ''}
              </div>
            ) : (
              <>
                {draftMembers.map((m) => {
                  const pjlBlocked = usedPjlElsewhereSet.has(m.memberId);
                  return (
                    <div
                      key={m.memberId}
                      className="p-2.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-[var(--color-text)] truncate">
                            {m.name}
                          </span>
                          {m.isBackup && (
                            <button
                              type="button"
                              onClick={() => {
                                setBackupModalMember(m);
                                setBackupTargetName(m.note.replace(/^Backup\s+/i, '').trim());
                              }}
                              title="Klik untuk ubah nama yang di-backup"
                              className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded bg-[var(--color-warning-soft)] text-[var(--color-warning)] border border-[var(--color-warning-border)] cursor-pointer"
                            >
                              {m.note || 'Backup'}
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {/* Role dropdown with "PILIH ROLE" placeholder */}
                          <select
                            aria-label={`Role untuk ${m.name}`}
                            value={m.role}
                            onChange={(e) =>
                              updateMemberRole(m.memberId, e.target.value as DraftRole)
                            }
                            className={`h-7 px-2 text-xs bg-[var(--color-surface)] border border-[var(--color-border-strong)] rounded-[var(--radius-sm)] ${
                              m.role
                                ? 'text-[var(--color-text)] font-medium'
                                : 'text-[var(--color-text-subtle)]'
                            }`}
                          >
                            <option value="">PILIH ROLE</option>
                            <option value="PJ">PJ</option>
                            <option value="PJL" disabled={pjlBlocked}>
                              {pjlBlocked ? 'PJL (Sudah)' : 'PJL'}
                            </option>
                            <option value="PENILAI">Penilai</option>
                          </select>

                          {m.role === 'PENILAI' && (
                            <input
                              type="text"
                              value={m.rowLabel}
                              onChange={(e) =>
                                updateMemberRowLabel(m.memberId, e.target.value.toUpperCase())
                              }
                              placeholder="A, B, E1"
                              aria-label={`Baris untuk ${m.name}`}
                              className="w-24 h-7 px-2 text-xs font-mono font-semibold bg-[var(--color-surface)] border border-[var(--color-border-strong)] rounded-[var(--radius-sm)] text-[var(--color-text)]"
                            />
                          )}

                          {/* Backup Switch */}
                          <div className="inline-flex items-center gap-1.5 pl-1">
                            <span className="text-[11px] text-[var(--color-text-muted)] select-none">
                              Backup
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={m.isBackup}
                              aria-label={`Mode backup untuk ${m.name}`}
                              onClick={() => handleToggleMemberBackup(m)}
                              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                                m.isBackup
                                  ? 'bg-[var(--color-accent)] border-[var(--color-accent)]'
                                  : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              <span
                                className={`inline-block h-2.5 w-2.5 transform rounded-full shadow-xs transition-transform ${
                                  m.isBackup
                                    ? 'translate-x-[13px] bg-[var(--color-accent-text)]'
                                    : 'translate-x-[2px] bg-white dark:bg-slate-300'
                                }`}
                              />
                            </button>
                          </div>

                          {/* Remove -> moves to Cadangan */}
                          <button
                            type="button"
                            onClick={() => handleMoveToStandby(m.memberId)}
                            title="Pindahkan ke cadangan"
                            aria-label={`Pindahkan ${m.name} ke cadangan`}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Late attendees shown disabled directly inside Susunan Penugasan */}
                {lateAttendees.map((late) => (
                  <div
                    key={late.memberId}
                    aria-disabled="true"
                    className="p-2.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-muted)] opacity-55 select-none"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-medium text-[var(--color-text-muted)] truncate">
                          {late.name}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--color-text-subtle)]">
                          {late.checkInTime}
                        </span>
                      </div>
                      <Badge variant="danger" label={`Terlambat +${late.lateByMinutes}m`} />
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </Modal>

      {/* BACKUP TARGET SUB-MODAL (Opens when switching Backup ON for a member) */}
      <Modal
        open={Boolean(backupModalMember)}
        variant="info"
        mode="dialog"
        onClose={() => {
          setBackupModalMember(null);
          setBackupTargetName('');
        }}
        title="Backup Asisten"
        description={
          backupModalMember
            ? `Masukkan nama asisten yang sedang di-backup oleh ${backupModalMember.name}.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setBackupModalMember(null);
                setBackupTargetName('');
              }}
            >
              Batal
            </Button>
            <Button size="sm" type="submit" form="backup-target-form">
              Simpan
            </Button>
          </>
        }
      >
        <form id="backup-target-form" onSubmit={handleConfirmBackupTarget} className="space-y-3">
          <Input
            label="Nama Asisten yang Di-backup"
            value={backupTargetName}
            onChange={(e) => setBackupTargetName(e.target.value)}
            placeholder="Contoh: Budi Santoso"
            autoFocus
            required
          />
        </form>
      </Modal>

      {/* EDIT ASSISTANT PASSWORD MODAL */}
      <Modal
        open={Boolean(editingPasswordMember)}
        variant="info"
        mode="drawer"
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
          className="space-y-3"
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
    </div>
  );
}
