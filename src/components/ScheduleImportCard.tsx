import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GripVertical,
  Info,
  KeyRound,
  MoreVertical,
  PencilLine,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { AssistantsListTab } from './AssistantsListTab';
import { ExcelUploadProcessingOverlay } from './ExcelUploadProcessingOverlay';
import { AssistantSearchDropdown } from './ui/AssistantSearchDropdown';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Input } from './ui/Input';
import { Modal } from './ui/Modal';
import { SegmentedSwitch } from './ui/SegmentedSwitch';
import { StoryIllustration } from './ui/StoryIllustration';
import { useToast } from './ui/Toast';
import { apiDownload, apiRequest, ApiError } from '../services/api';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export type ScheduleDayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
export type ScheduleRole = 'PJ' | 'PJL' | 'PENILAI';

const DAY_LABELS: Record<ScheduleDayKey, string> = {
  mon: 'Senin',
  tue: 'Selasa',
  wed: 'Rabu',
  thu: 'Kamis',
  fri: 'Jumat',
  sat: 'Sabtu',
};

const SHIFT_TIMES: Record<number, string> = {
  1: '07:30–09:30',
  2: '09:30–11:30',
  3: '11:30–13:30',
  4: '13:30–15:30',
  5: '15:30–17:30',
};

const DAY_KEYS: ScheduleDayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function getShiftNumbersForDay(dayKey: ScheduleDayKey): number[] {
  return dayKey === 'fri' ? [1, 2, 4, 5] : [1, 2, 3, 4, 5];
}

export interface StoredScheduleSlot {
  id: number;
  memberId: number;
  memberName: string;
  username: string;
  dayKey: ScheduleDayKey;
  dayLabel: string;
  shiftNumber: number;
  timeRange: string;
  labName: string;
  courseInfo: string;
  assistantName: string;
  defaultRole: ScheduleRole;
}

export interface ScheduleState {
  slots: StoredScheduleSlot[];
  assistants: Array<{ memberId: number; name: string; username: string; slotCount: number; days: ScheduleDayKey[] }>;
  todayDayKey: string;
  todayScheduledCount: number;
  importLocked?: boolean;
}

interface ParsedScheduleSlot {
  assistantName: string;
  normalizedKey: string;
  suggestedUsername: string;
  dayKey: ScheduleDayKey;
  shiftNumber: number;
  timeRange: string;
  labName: string;
  courseInfo: string;
  defaultRole?: ScheduleRole;
}

interface PreviewResponse {
  fileName: string;
  fileType: 'xlsx' | 'csv';
  sheetNames: string[];
  selectedSheetIndex: number;
  selectedSheetName: string;
  offlineLabsFound: string[];
  onlineLabsSkipped: string[];
  assistants: Array<{
    normalizedKey: string;
    displayName: string;
    suggestedUsername: string;
    slotCount: number;
    days: ScheduleDayKey[];
  }>;
  slots: ParsedScheduleSlot[];
  warnings: string[];
}

interface ManualMemberDraft {
  uid: string;
  name: string;
}

interface ManualShiftDraft {
  shiftNumber: number;
  members: ManualMemberDraft[];
}

let uidCounter = 1;
function makeUid(): string {
  uidCounter += 1;
  return `m_${Date.now()}_${uidCounter}`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

export function ScheduleImportCard({
  allMembers,
  onImported,
  onSchedulesLoaded,
}: {
  allMembers: Array<{ id: number; name: string; code: string; isActive: boolean }>;
  onImported?: () => void;
  onSchedulesLoaded?: (state: ScheduleState) => void;
}) {
  const { pushToast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [state, setState] = useState<ScheduleState | null>(null);
  const [activeTab, setActiveTab] = useState<'manual' | 'excel' | 'assistants'>('manual');

  useEffect(() => {
    const handleTourScheduleTab = (e: Event) => {
      const detail = (e as CustomEvent<'manual' | 'excel' | 'assistants'>).detail;
      if (detail === 'manual' || detail === 'excel' || detail === 'assistants') {
        setActiveTab(detail);
      }
    };
    window.addEventListener('oa:tour-schedule-tab', handleTourScheduleTab);
    return () => window.removeEventListener('oa:tour-schedule-tab', handleTourScheduleTab);
  }, []);
  const [activeDay, setActiveDay] = useState<ScheduleDayKey>('mon');
  const [isDragging, setIsDragging] = useState(false);

  // Absolute 3-dots popover menu state (keyed by `${section}:${slotId}`)
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);

  // Assistant action modals (Reset Password, Ganti Asisten, Move Shift)
  const [resetPwSlot, setResetPwSlot] = useState<StoredScheduleSlot | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  const [replaceSlot, setReplaceSlot] = useState<StoredScheduleSlot | null>(null);
  const [replaceTargetName, setReplaceTargetName] = useState('');
  const [savingReplace, setSavingReplace] = useState(false);

  const [moveSlot, setMoveSlot] = useState<StoredScheduleSlot | null>(null);
  const [moveTargetShift, setMoveTargetShift] = useState<number>(1);
  const [savingMove, setSavingMove] = useState(false);

  // Per-card Shift Edit modal state
  const [editingShift, setEditingShift] = useState<{
    dayKey: ScheduleDayKey;
    shiftNumber: number;
  } | null>(null);
  const [editingShiftMembers, setEditingShiftMembers] = useState<ManualMemberDraft[]>([]);
  const [savingShiftEdit, setSavingShiftEdit] = useState(false);

  // Pointer-based Drag & Drop state (supports Shift-click multi-select assistants + floating ghost + drop preview)
  interface SelectedDragSlot {
    slotId: number;
    dayKey: ScheduleDayKey;
    shiftNumber: number;
    memberName: string;
  }
  interface PointerDragState {
    kind: 'shift' | 'slot';
    dayKey: ScheduleDayKey;
    sourceShift: number;
    slots?: SelectedDragSlot[];
    memberCount?: number;
    shiftKeyAtDown?: boolean;
    clickedGrip?: boolean;
    toggledSlot?: SelectedDragSlot;
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
  }
  const [selectedSlots, setSelectedSlots] = useState<SelectedDragSlot[]>([]);
  const [pointerDrag, setPointerDrag] = useState<PointerDragState | null>(null);
  const pointerDragRef = useRef<PointerDragState | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const dropTargetRef = useRef<{ cardKey: string; dayKey: ScheduleDayKey; shiftNumber: number } | null>(null);
  const [pendingSwap, setPendingSwap] = useState<{
    dayKey: ScheduleDayKey;
    sourceShift: number;
    targetShift: number;
  } | null>(null);
  const [swapAnimatingShifts, setSwapAnimatingShifts] = useState<Record<string, number>>({});
  const [dndBusy, setDndBusy] = useState(false);
  const dropSlotsFnRef = useRef<
    | ((
        dayKey: ScheduleDayKey,
        slots: SelectedDragSlot[],
        fromShift: number,
        targetShift: number
      ) => Promise<void>)
    | null
  >(null);
  const showDragTipFnRef = useRef<(() => void) | null>(null);
  const isPointerDragging = Boolean(pointerDrag);

  // Clear multi-select when switching day/tab or pressing Escape
  useEffect(() => {
    setSelectedSlots([]);
  }, [activeDay, activeTab]);

  useEffect(() => {
    if (selectedSlots.length === 0) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setSelectedSlots([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedSlots.length]);

  // Excel import modal & smart upload UX state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedBase64, setUploadedBase64] = useState('');
  const [uploadedFileMeta, setUploadedFileMeta] = useState<{
    name: string;
    format: 'XLSX' | 'CSV';
    sizeBytes: number;
  } | null>(null);
  const [uploadPhase, setUploadPhase] = useState<'idle' | 'uploading' | 'error' | 'ready'>('idle');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [pausedProgress, setPausedProgress] = useState(0);
  const [uploadErrorMsg, setUploadErrorMsg] = useState<string | null>(null);
  const pendingFileRef = useRef<File | null>(null);
  const uploadProgressTimerRef = useRef<number | null>(null);
  const [processingOpen, setProcessingOpen] = useState(false);
  const [processingProgress, setProcessingProgress] = useState(0);
  const processingTimerRef = useRef<number | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [importPassword, setImportPassword] = useState('asisten');
  const [resetExistingPasswords, setResetExistingPasswords] = useState(false);

  useEffect(() => {
    return () => {
      if (uploadProgressTimerRef.current !== null) {
        window.clearInterval(uploadProgressTimerRef.current);
      }
      if (processingTimerRef.current !== null) {
        window.clearInterval(processingTimerRef.current);
      }
    };
  }, []);

  // Manual schedule modal state (variant="info", fixed 5 shifts / 4 on Friday, single-expand accordion)
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualDay, setManualDay] = useState<ScheduleDayKey>('mon');
  const [manualShifts, setManualShifts] = useState<ManualShiftDraft[]>(() =>
    getShiftNumbersForDay('mon').map((shiftNumber) => ({
      shiftNumber,
      members: [{ uid: makeUid(), name: '' }],
    }))
  );
  const manualDraftsByDayRef = useRef<Partial<Record<ScheduleDayKey, ManualShiftDraft[]>>>({});
  const [expandedShiftNum, setExpandedShiftNum] = useState<number | null>(1);
  const [savingManual, setSavingManual] = useState(false);

  // Delete all assistants & schedules danger confirmation modal
  const [deleteAllModalOpen, setDeleteAllModalOpen] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  const importLocked = Boolean(state?.importLocked);

  useEffect(() => {
    if (importLocked && activeTab === 'excel') {
      // Keep excel tab accessible so users see the instruction to clear schedules first
    }
  }, [activeTab, importLocked]);

  // Close popover menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!openMenuKey) return;
    const handleClick = () => setOpenMenuKey(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuKey(null);
    };
    window.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenuKey]);

  const onSchedulesLoadedRef = useRef(onSchedulesLoaded);
  const hasInitializedDayRef = useRef(false);

  useEffect(() => {
    onSchedulesLoadedRef.current = onSchedulesLoaded;
  }, [onSchedulesLoaded]);

  const loadSchedules = useCallback(async () => {
    try {
      const res = await apiRequest<ScheduleState>('/aslab/schedules');
      setState(res.data);
      onSchedulesLoadedRef.current?.(res.data);
      if (!hasInitializedDayRef.current) {
        hasInitializedDayRef.current = true;
        const todayKey = res.data.todayDayKey;
        if (DAY_KEYS.includes(todayKey as ScheduleDayKey)) {
          setActiveDay(todayKey as ScheduleDayKey);
        }
      }
    } catch {
      // ignore if empty
    }
  }, []);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const buildShiftsDraftForDay = useCallback(
    (dayKey: ScheduleDayKey, currentState: ScheduleState | null): ManualShiftDraft[] => {
      const shiftNums = getShiftNumbersForDay(dayKey);
      const daySlots = (currentState?.slots || []).filter((s) => s.dayKey === dayKey);
      const byShift = new Map<number, StoredScheduleSlot[]>();
      for (const s of daySlots) {
        const list = byShift.get(s.shiftNumber) || [];
        list.push(s);
        byShift.set(s.shiftNumber, list);
      }
      return shiftNums.map((sn) => {
        const existing = byShift.get(sn) || [];
        return {
          shiftNumber: sn,
          members:
            existing.length > 0
              ? existing.map((slot) => ({ uid: makeUid(), name: slot.memberName }))
              : [{ uid: makeUid(), name: '' }],
        };
      });
    },
    []
  );

  const openManualModalForDay = (dayKey: ScheduleDayKey) => {
    manualDraftsByDayRef.current = {};
    const shifts = buildShiftsDraftForDay(dayKey, state);
    setManualDay(dayKey);
    setManualShifts(shifts);
    setExpandedShiftNum(shifts[0]?.shiftNumber ?? 1);
    setManualModalOpen(true);
  };

  const handleManualDayChange = (nextDay: ScheduleDayKey) => {
    if (nextDay === manualDay) return;
    // Save unsaved edits for the current day so toggling back preserves typed names
    manualDraftsByDayRef.current[manualDay] = manualShifts;

    const allowedNums = getShiftNumbersForDay(nextDay);
    const savedDraft = manualDraftsByDayRef.current[nextDay];
    const baseShifts = savedDraft ?? buildShiftsDraftForDay(nextDay, state);
    const byNum = new Map<number, ManualShiftDraft>(baseShifts.map((s) => [s.shiftNumber, s]));
    const nextShifts: ManualShiftDraft[] = allowedNums.map((sn) => {
      const found = byNum.get(sn);
      return found && found.members.length > 0
        ? found
        : { shiftNumber: sn, members: [{ uid: makeUid(), name: '' }] };
    });

    setManualDay(nextDay);
    setManualShifts(nextShifts);
    setExpandedShiftNum((prev) =>
      prev !== null && allowedNums.includes(prev) ? prev : allowedNums[0] ?? 1
    );
  };

  // Single-expand accordion: opening a shift automatically collapses the previously open shift
  const handleToggleShiftExpand = (shiftNumber: number) => {
    setExpandedShiftNum((prev) => (prev === shiftNumber ? null : shiftNumber));
  };

  const handleAddMemberRow = (shiftNumber: number) => {
    setExpandedShiftNum(shiftNumber);
    setManualShifts((prev) =>
      prev.map((s) =>
        s.shiftNumber === shiftNumber
          ? {
              ...s,
              members: [...s.members, { uid: makeUid(), name: '' }],
            }
          : s
      )
    );
  };

  const handleRemoveMemberRow = (shiftNumber: number, uid: string) => {
    setManualShifts((prev) =>
      prev.map((s) => {
        if (s.shiftNumber !== shiftNumber) return s;
        if (s.members.length <= 1) {
          return { ...s, members: [{ uid: makeUid(), name: '' }] };
        }
        return { ...s, members: s.members.filter((m) => m.uid !== uid) };
      })
    );
  };

  const handleUpdateMemberName = (shiftNumber: number, uid: string, name: string) => {
    setManualShifts((prev) =>
      prev.map((s) =>
        s.shiftNumber === shiftNumber
          ? {
              ...s,
              members: s.members.map((m) => (m.uid === uid ? { ...m, name } : m)),
            }
          : s
      )
    );
  };

  const handleSaveManualSchedule = async (e: FormEvent) => {
    e.preventDefault();
    const shiftsPayload = manualShifts
      .map((s) => ({
        shiftNumber: s.shiftNumber,
        labName: 'LAB J322 (OFFLINE)',
        members: s.members
          .map((m) => ({ name: m.name.trim() }))
          .filter((m) => m.name.length >= 2),
      }))
      .filter((s) => s.members.length > 0);

    setSavingManual(true);
    try {
      const res = await apiRequest<{
        createdUsers: Array<{ id: number; name: string; username: string }>;
        existingUsers: Array<{ id: number; name: string; username: string }>;
        totalSlotsSaved: number;
        scheduleState: ScheduleState;
      }>(`/aslab/schedules/day/${manualDay}`, {
        method: 'PUT',
        body: {
          labName: 'LAB J322 (OFFLINE)',
          defaultPassword: 'asisten',
          resetExistingPasswords: false,
          shifts: shiftsPayload,
        },
      });
      setState(res.data.scheduleState);
      onSchedulesLoaded?.(res.data.scheduleState);
      setActiveDay(manualDay);
      setManualModalOpen(false);
      pushToast({
        type: 'success',
        title: `Jadwal hari ${DAY_LABELS[manualDay]} tersimpan`,
        message: `${res.data.totalSlotsSaved} slot disimpan · ${res.data.createdUsers.length} akun baru dibuat.`,
      });
      onImported?.();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan jadwal manual',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingManual(false);
    }
  };

  // Actions from 3-dots popover menu
  const handleSaveResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetPwSlot) return;
    if (newPasswordInput.length < 4) {
      pushToast({ type: 'warning', title: 'Password baru minimal 4 karakter' });
      return;
    }
    setSavingPw(true);
    try {
      const res = await apiRequest<{ pushSentCount?: number }>(
        `/aslab/assistants/${resetPwSlot.memberId}/password`,
        {
          method: 'PUT',
          body: { password: newPasswordInput },
        }
      );
      const pushCount = res.data?.pushSentCount ?? 0;
      pushToast({
        type: 'success',
        title: 'Password diperbarui',
        message:
          pushCount > 0
            ? `Password untuk ${resetPwSlot.memberName} direset & push notifikasi terkirim ke ${pushCount} perangkat.`
            : `Password untuk ${resetPwSlot.memberName} berhasil direset.`,
      });
      setResetPwSlot(null);
      setNewPasswordInput('');
      setShowNewPw(false);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mereset password',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingPw(false);
    }
  };

  const persistDaySlots = useCallback(
    async (
      dayKey: ScheduleDayKey,
      slotsByShift: Map<number, Array<{ name: string }>>
    ): Promise<ScheduleState> => {
      const shiftsPayload = [1, 2, 3, 4, 5]
        .map((sn) => ({
          shiftNumber: sn,
          labName: 'LAB J322 (OFFLINE)',
          members: (slotsByShift.get(sn) || [])
            .map((m) => ({ name: m.name.trim() }))
            .filter((m) => m.name.length >= 2),
        }))
        .filter((s) => s.members.length > 0);

      const res = await apiRequest<{ scheduleState: ScheduleState }>(
        `/aslab/schedules/day/${dayKey}`,
        {
          method: 'PUT',
          body: {
            labName: 'LAB J322 (OFFLINE)',
            defaultPassword: 'asisten',
            resetExistingPasswords: false,
            shifts: shiftsPayload,
          },
        }
      );
      setState(res.data.scheduleState);
      onSchedulesLoadedRef.current?.(res.data.scheduleState);
      onImported?.();
      return res.data.scheduleState;
    },
    [onImported]
  );

  const handleSaveReplaceAssistant = async (e: FormEvent) => {
    e.preventDefault();
    if (!replaceSlot) return;
    const cleanName = replaceTargetName.trim();
    if (cleanName.length < 2) {
      pushToast({ type: 'warning', title: 'Pilih asisten pengganti terlebih dahulu' });
      return;
    }
    if (cleanName.toLowerCase() === replaceSlot.memberName.trim().toLowerCase()) {
      setReplaceSlot(null);
      return;
    }
    const daySlots = (state?.slots || []).filter((s) => s.dayKey === replaceSlot.dayKey);
    const sameShiftDup = daySlots.some(
      (s) =>
        s.shiftNumber === replaceSlot.shiftNumber &&
        s.id !== replaceSlot.id &&
        s.memberName.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (sameShiftDup) {
      pushToast({
        type: 'warning',
        title: 'Tidak dapat mengganti asisten',
        message: `${cleanName} sudah terdaftar di Shift ${replaceSlot.shiftNumber}.`,
      });
      return;
    }

    setSavingReplace(true);
    try {
      const map = new Map<number, Array<{ name: string }>>();
      for (const sn of [1, 2, 3, 4, 5]) map.set(sn, []);
      for (const slot of daySlots) {
        const list = map.get(slot.shiftNumber) || [];
        list.push({
          name: slot.id === replaceSlot.id ? cleanName : slot.memberName,
        });
        map.set(slot.shiftNumber, list);
      }
      await persistDaySlots(replaceSlot.dayKey, map);
      pushToast({
        type: 'success',
        title: 'Asisten berhasil diganti',
        message: `${replaceSlot.memberName} diganti menjadi ${cleanName} di Shift ${replaceSlot.shiftNumber}.`,
      });
      setReplaceSlot(null);
      setReplaceTargetName('');
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengganti asisten',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingReplace(false);
    }
  };

  const openEditShiftModal = (dayKey: ScheduleDayKey, shiftNumber: number) => {
    const existing = (state?.slots || []).filter(
      (s) => s.dayKey === dayKey && s.shiftNumber === shiftNumber
    );
    setEditingShift({ dayKey, shiftNumber });
    setEditingShiftMembers(
      existing.length > 0
        ? existing.map((s) => ({ uid: makeUid(), name: s.memberName }))
        : [{ uid: makeUid(), name: '' }]
    );
  };

  const handleSaveShiftEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingShift) return;
    const { dayKey, shiftNumber } = editingShift;

    const cleanMembers: Array<{ name: string }> = [];
    const seen = new Set<string>();
    for (const row of editingShiftMembers) {
      const n = row.name.trim();
      if (n.length < 2) continue;
      const lower = n.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      cleanMembers.push({ name: n });
    }

    setSavingShiftEdit(true);
    try {
      const daySlots = (state?.slots || []).filter((s) => s.dayKey === dayKey);
      const map = new Map<number, Array<{ name: string }>>();
      for (const sn of [1, 2, 3, 4, 5]) map.set(sn, []);
      for (const slot of daySlots) {
        if (slot.shiftNumber === shiftNumber) continue;
        const list = map.get(slot.shiftNumber) || [];
        list.push({ name: slot.memberName });
        map.set(slot.shiftNumber, list);
      }
      map.set(shiftNumber, cleanMembers);
      await persistDaySlots(dayKey, map);
      pushToast({
        type: 'success',
        title: `Shift ${shiftNumber} (${DAY_LABELS[dayKey]}) diperbarui`,
        message:
          cleanMembers.length > 0
            ? `${cleanMembers.length} asisten tersimpan pada Shift ${shiftNumber}.`
            : `Shift ${shiftNumber} dikosongkan.`,
      });
      setEditingShift(null);
    } catch (err) {
      pushToast({
        type: 'error',
        title: `Gagal menyimpan Shift ${shiftNumber}`,
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingShiftEdit(false);
    }
  };

  const triggerSwapAnimation = (dayKey: ScheduleDayKey, shiftA: number, shiftB: number) => {
    const token = Date.now();
    setSwapAnimatingShifts((prev) => ({
      ...prev,
      [`${dayKey}:${shiftA}`]: token,
      [`${dayKey}:${shiftB}`]: token,
    }));
  };

  const handleSwapShifts = async (
    dayKey: ScheduleDayKey,
    sourceShift: number,
    targetShift: number
  ) => {
    if (sourceShift === targetShift || dndBusy) return;
    const daySlots = (state?.slots || []).filter((s) => s.dayKey === dayKey);
    const map = new Map<number, Array<{ name: string }>>();
    for (const sn of [1, 2, 3, 4, 5]) map.set(sn, []);
    for (const slot of daySlots) {
      let target = slot.shiftNumber;
      if (slot.shiftNumber === sourceShift) target = targetShift;
      else if (slot.shiftNumber === targetShift) target = sourceShift;
      const list = map.get(target) || [];
      list.push({ name: slot.memberName });
      map.set(target, list);
    }

    const sourceCount = map.get(targetShift)?.length ?? 0;
    const targetCount = map.get(sourceShift)?.length ?? 0;
    if (sourceCount === 0 && targetCount === 0) return;

    setDndBusy(true);
    triggerSwapAnimation(dayKey, sourceShift, targetShift);
    try {
      await persistDaySlots(dayKey, map);
      pushToast({
        type: 'success',
        title: `Shift ${sourceShift} ↔ Shift ${targetShift} ditukar`,
        message: `Jadwal hari ${DAY_LABELS[dayKey]} berhasil diperbarui.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menukar shift',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDndBusy(false);
    }
  };

  const handleDropMultipleSlotsOnShift = async (
    dayKey: ScheduleDayKey,
    slots: SelectedDragSlot[],
    fromShift: number,
    targetShift: number
  ) => {
    if (fromShift === targetShift || dndBusy || slots.length === 0) return;

    const existingNamesInTarget = new Set(
      (state?.slots || [])
        .filter((s) => s.dayKey === dayKey && s.shiftNumber === targetShift)
        .map((s) => s.memberName.trim().toLowerCase())
    );

    const movable = slots.filter(
      (s) => !existingNamesInTarget.has(s.memberName.trim().toLowerCase())
    );
    const skipped = slots.filter((s) =>
      existingNamesInTarget.has(s.memberName.trim().toLowerCase())
    );

    if (movable.length === 0) {
      pushToast({
        type: 'warning',
        title: 'Tidak dapat memindahkan asisten',
        message: `${skipped.map((s) => s.memberName).join(', ')} sudah berada di Shift ${targetShift}.`,
      });
      return;
    }

    setDndBusy(true);
    triggerSwapAnimation(dayKey, fromShift, targetShift);
    let latestScheduleState: ScheduleState | null = null;
    const movedNames: string[] = [];
    try {
      for (const item of movable) {
        const res = await apiRequest<{ scheduleState: ScheduleState }>(
          `/aslab/schedules/slot/${item.slotId}/move`,
          {
            method: 'PUT',
            body: { shiftNumber: targetShift },
          }
        );
        latestScheduleState = res.data.scheduleState;
        movedNames.push(item.memberName);
      }
      if (latestScheduleState) {
        setState(latestScheduleState);
        onSchedulesLoadedRef.current?.(latestScheduleState);
      }
      setSelectedSlots([]);
      onImported?.();

      const skippedNote =
        skipped.length > 0
          ? ` (${skipped.map((s) => s.memberName).join(', ')} dilewati karena sudah ada di Shift ${targetShift}).`
          : '';
      pushToast({
        type: 'success',
        title:
          movedNames.length === 1
            ? 'Asisten dipindahkan'
            : `${movedNames.length} asisten dipindahkan`,
        message: `${movedNames.join(', ')} dipindah dari Shift ${fromShift} ke Shift ${targetShift}.${skippedNote}`,
      });
    } catch (err) {
      if (latestScheduleState) {
        setState(latestScheduleState);
        onSchedulesLoadedRef.current?.(latestScheduleState);
      }
      pushToast({
        type: 'error',
        title: 'Gagal memindahkan asisten',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDndBusy(false);
    }
  };

  dropSlotsFnRef.current = handleDropMultipleSlotsOnShift;

  const showDragTipToast = () => {
    pushToast({
      type: 'info',
      title: 'Tips Tarik & Lepas',
      message:
        'Seret header kartu shift untuk menukar isi shift. Tahan Shift lalu klik beberapa asisten untuk memilih lebih dari satu, kemudian seret tanpa Shift.',
    });
  };

  showDragTipFnRef.current = showDragTipToast;

  const isNoDragTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button:not([data-drag-grip]), select, input, a, [data-no-drag]'));
  };

  const isGripTarget = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('[data-drag-grip]'));
  };

  const startShiftPointerDrag = (
    e: ReactPointerEvent<HTMLElement>,
    dayKey: ScheduleDayKey,
    shiftNumber: number,
    memberCount: number
  ) => {
    if (dndBusy || e.button !== 0 || isNoDragTarget(e.target)) return;
    // Prevent native text selection / drag ghost from canceling custom pointermove tracking
    e.preventDefault();
    const next: PointerDragState = {
      kind: 'shift',
      dayKey,
      sourceShift: shiftNumber,
      memberCount,
      clickedGrip: isGripTarget(e.target),
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
    };
    pointerDragRef.current = next;
    dropTargetRef.current = null;
    setPointerDrag(next);
  };

  const startSlotPointerDrag = (
    e: ReactPointerEvent<HTMLElement>,
    dayKey: ScheduleDayKey,
    slotId: number,
    fromShift: number,
    memberName: string
  ) => {
    if (dndBusy || e.button !== 0 || isNoDragTarget(e.target)) return;
    e.stopPropagation();
    // Prevent native text selection / drag ghost so dragging works smoothly without holding Shift
    e.preventDefault();

    const clickedSlot: SelectedDragSlot = { slotId, dayKey, shiftNumber: fromShift, memberName };
    const isAlreadySelected = selectedSlots.some((s) => s.slotId === slotId);
    const sameGroupSelected =
      selectedSlots.length > 0 &&
      selectedSlots[0].dayKey === dayKey &&
      selectedSlots[0].shiftNumber === fromShift;

    const dragList: SelectedDragSlot[] = e.shiftKey
      ? sameGroupSelected
        ? isAlreadySelected
          ? selectedSlots
          : [...selectedSlots, clickedSlot]
        : [clickedSlot]
      : sameGroupSelected && isAlreadySelected
        ? selectedSlots
        : [clickedSlot];

    const next: PointerDragState = {
      kind: 'slot',
      dayKey,
      sourceShift: fromShift,
      slots: dragList,
      shiftKeyAtDown: e.shiftKey,
      clickedGrip: isGripTarget(e.target),
      toggledSlot: clickedSlot,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
    };
    pointerDragRef.current = next;
    dropTargetRef.current = null;
    setPointerDrag(next);
  };

  useEffect(() => {
    if (!isPointerDragging) return;

    const findDropZone = (
      clientX: number,
      clientY: number,
      cur: PointerDragState
    ): { cardKey: string; dayKey: ScheduleDayKey; shiftNumber: number } | null => {
      const zones = document.querySelectorAll<HTMLElement>('[data-shift-drop-zone]');
      for (const el of zones) {
        const rect = el.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const raw = el.dataset.shiftDropZone || '';
          const [zDay, zShiftStr] = raw.split(':');
          const zShift = Number(zShiftStr);
          const cardKey = el.dataset.dropCardKey || '';
          if (zDay === cur.dayKey && zShift >= 1 && zShift <= 5 && zShift !== cur.sourceShift) {
            return { cardKey, dayKey: zDay as ScheduleDayKey, shiftNumber: zShift };
          }
          return null;
        }
      }
      return null;
    };

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;

    const onMove = (ev: globalThis.PointerEvent) => {
      const cur = pointerDragRef.current;
      if (!cur) return;
      const dist = Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY);
      const becameActive = cur.active || dist >= 6;
      if (!becameActive) return;

      if (!cur.active) {
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        setOpenMenuKey(null);
      }

      const updated: PointerDragState = {
        ...cur,
        x: ev.clientX,
        y: ev.clientY,
        active: true,
      };
      pointerDragRef.current = updated;
      setPointerDrag(updated);

      const zone = findDropZone(ev.clientX, ev.clientY, updated);
      dropTargetRef.current = zone;
      setDropTargetKey(zone ? zone.cardKey : null);
    };

    const finishDrag = () => {
      const cur = pointerDragRef.current;
      const target = dropTargetRef.current;
      pointerDragRef.current = null;
      dropTargetRef.current = null;
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      setPointerDrag(null);
      setDropTargetKey(null);

      if (!cur) return;

      // Quick click (not dragged past threshold)
      if (!cur.active) {
        if (cur.clickedGrip && !cur.shiftKeyAtDown) {
          showDragTipFnRef.current?.();
          return;
        }
        if (cur.kind === 'slot' && cur.toggledSlot) {
          const item = cur.toggledSlot;
          if (cur.shiftKeyAtDown) {
            setSelectedSlots((prev) => {
              const sameShift =
                prev.length > 0 &&
                prev[0].dayKey === item.dayKey &&
                prev[0].shiftNumber === item.shiftNumber;
              if (!sameShift) return [item];
              const exists = prev.some((s) => s.slotId === item.slotId);
              return exists ? prev.filter((s) => s.slotId !== item.slotId) : [...prev, item];
            });
          } else {
            setSelectedSlots([]);
          }
        }
        return;
      }

      if (!target) return;
      if (target.dayKey !== cur.dayKey || target.shiftNumber === cur.sourceShift) return;

      if (cur.kind === 'shift') {
        setPendingSwap({
          dayKey: cur.dayKey,
          sourceShift: cur.sourceShift,
          targetShift: target.shiftNumber,
        });
      } else if (cur.kind === 'slot' && cur.slots && cur.slots.length > 0) {
        void dropSlotsFnRef.current?.(
          cur.dayKey,
          cur.slots,
          cur.sourceShift,
          target.shiftNumber
        );
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [isPointerDragging]);

  const handleConfirmSwapShifts = async () => {
    if (!pendingSwap) return;
    const { dayKey, sourceShift, targetShift } = pendingSwap;
    setPendingSwap(null);
    await handleSwapShifts(dayKey, sourceShift, targetShift);
  };

  const handleSaveMoveShift = async (e: FormEvent) => {
    e.preventDefault();
    if (!moveSlot) return;
    if (moveTargetShift === moveSlot.shiftNumber) {
      setMoveSlot(null);
      return;
    }
    setSavingMove(true);
    try {
      const res = await apiRequest<{ scheduleState: ScheduleState }>(
        `/aslab/schedules/slot/${moveSlot.id}/move`,
        {
          method: 'PUT',
          body: { shiftNumber: moveTargetShift },
        }
      );
      setState(res.data.scheduleState);
      onSchedulesLoaded?.(res.data.scheduleState);
      onImported?.();
      pushToast({
        type: 'success',
        title: 'Shift berhasil dipindahkan',
        message: `${moveSlot.memberName} dipindah ke Shift ${moveTargetShift}.`,
      });
      setMoveSlot(null);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memindahkan shift',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingMove(false);
    }
  };

  const handleDeleteSlot = async (slotId: number) => {
    try {
      const res = await apiRequest<{ deleted: boolean; undoToken?: string | null }>(
        `/aslab/schedules/slot/${slotId}`,
        { method: 'DELETE' }
      );
      const undoToken = res.data?.undoToken || null;
      await loadSchedules();
      onImported?.();
      pushToast(
        {
          type: 'success',
          title: 'Slot jadwal dihapus',
          action: undoToken
            ? {
                label: 'Urungkan',
                onClick: () => {
                  void (async () => {
                    try {
                      await apiRequest(`/undo/${encodeURIComponent(undoToken)}`, { method: 'POST' });
                      await loadSchedules();
                      onImported?.();
                      pushToast({ type: 'success', title: 'Slot jadwal dikembalikan' });
                    } catch (undoErr) {
                      pushToast({
                        type: 'error',
                        title: 'Gagal mengurungkan penghapusan',
                        message: undoErr instanceof ApiError ? undoErr.message : undefined,
                      });
                    }
                  })();
                },
              }
            : undefined,
        },
        8000
      );
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus slot',
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const handleConfirmDeleteAll = async () => {
    setDeletingAll(true);
    try {
      const res = await apiRequest<{
        deletedSchedules: number;
        deletedAssistants: number;
        scheduleState: ScheduleState;
        undoToken?: string | null;
      }>('/aslab/schedules/all', { method: 'DELETE' });
      const undoToken = res.data?.undoToken || null;
      setState(res.data.scheduleState);
      onSchedulesLoaded?.(res.data.scheduleState);
      setDeleteAllModalOpen(false);
      setPreview(null);
      setUploadedBase64('');
      setUploadedFileName('');
      pushToast(
        {
          type: 'success',
          title: 'Semua jadwal berhasil dihapus',
          message: `${res.data.deletedSchedules} slot jadwal dikosongkan. Seluruh akun asisten tetap aman tersimpan.`,
          action: undoToken
            ? {
                label: 'Urungkan',
                onClick: () => {
                  void (async () => {
                    try {
                      await apiRequest(`/undo/${encodeURIComponent(undoToken)}`, { method: 'POST' });
                      await loadSchedules();
                      onImported?.();
                      pushToast({
                        type: 'success',
                        title: 'Semua jadwal dikembalikan',
                        message: `${res.data.deletedSchedules} slot jadwal berhasil dipulihkan.`,
                      });
                    } catch (undoErr) {
                      pushToast({
                        type: 'error',
                        title: 'Gagal mengurungkan penghapusan',
                        message: undoErr instanceof ApiError ? undoErr.message : undefined,
                      });
                    }
                  })();
                },
              }
            : undefined,
        },
        8000
      );
      onImported?.();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus semua jadwal',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeletingAll(false);
    }
  };

  // Excel import / Drag & Drop
  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await apiDownload('/aslab/schedules/template', 'template-jadwal-aslab.xlsx');
      pushToast({ type: 'success', title: 'Template Excel berhasil diunduh' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengunduh template',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const stopUploadProgressTimer = () => {
    if (uploadProgressTimerRef.current !== null) {
      window.clearInterval(uploadProgressTimerRef.current);
      uploadProgressTimerRef.current = null;
    }
  };

  /**
   * Two-phase decelerating progress bar:
   * - Phase 1 (first 1000ms): fast climb up to 70%
   * - Phase 2 (next 2000ms): smooth deceleration from 70% toward 96%
   */
  const startUploadProgressAnimation = (startFrom = 0) => {
    stopUploadProgressTimer();
    const clampedStart = Math.max(0, Math.min(95, startFrom));
    setUploadProgress(clampedStart);
    const startTs = performance.now();

    uploadProgressTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - startTs;
      let next = clampedStart;
      if (clampedStart < 70) {
        const fastDuration = Math.max(250, ((70 - clampedStart) / 70) * 1000);
        if (elapsed <= fastDuration) {
          const t = elapsed / fastDuration;
          // Slight ease-out into 70%
          next = clampedStart + (70 - clampedStart) * (1 - Math.pow(1 - t, 1.6));
        } else {
          const slowElapsed = elapsed - fastDuration;
          const t2 = Math.min(1, slowElapsed / 2000);
          next = 70 + 26 * (1 - Math.pow(1 - t2, 2.2));
        }
      } else {
        const t2 = Math.min(1, elapsed / 1800);
        next = clampedStart + (96 - clampedStart) * (1 - Math.pow(1 - t2, 2.2));
      }
      setUploadProgress(Math.min(96, next));
    }, 50);
  };

  const runPreview = async (
    fileName: string,
    contentBase64: string,
    sheetIndex?: number,
    options?: { resumeFrom?: number; sizeBytes?: number }
  ) => {
    setPreviewLoading(true);
    setUploadPhase('uploading');
    setUploadErrorMsg(null);
    const isResuming = (options?.resumeFrom ?? 0) > 0;
    let latestProgress = options?.resumeFrom ?? 0;
    const trackStart = performance.now();
    startUploadProgressAnimation(latestProgress);

    try {
      const res = await apiRequest<PreviewResponse>('/aslab/schedules/preview', {
        method: 'POST',
        body: { fileName, contentBase64, sheetIndex },
      });

      // Keep fast-then-slow curve feeling authentic without dragging overly long
      const elapsed = performance.now() - trackStart;
      const minVisualMs = isResuming ? 550 : 1200;
      if (elapsed < minVisualMs) {
        await new Promise((r) => window.setTimeout(r, minVisualMs - elapsed));
      }

      stopUploadProgressTimer();
      setUploadProgress(100);
      setPausedProgress(0);
      setPreview(res.data);

      // Smart validation toasts
      if (res.data.slots.length === 0) {
        setUploadPhase('error');
        setUploadErrorMsg('File tidak berisi data jadwal OFFLINE yang valid.');
        pushToast({
          type: 'error',
          title: 'File jadwal kosong',
          message:
            'Tidak ditemukan data jadwal OFFLINE pada file ini. Pastikan Anda mengisi Sheet 2 sesuai template.',
        });
        return;
      }

      setUploadPhase('ready');

      if (res.data.warnings && res.data.warnings.length > 0) {
        pushToast({
          type: 'warning',
          title: 'Format file tidak mengikuti template',
          message:
            'File tetap bisa digunakan, namun disarankan memakai template resmi agar jadwal terbaca akurat.',
          action: {
            label: 'Lihat Panduan AI',
            onClick: () => {
              window.dispatchEvent(
                new CustomEvent('oa:open-tour-guide', {
                  detail: { section: 'assign-auto', slide: 1 },
                })
              );
            },
          },
        });
      }
    } catch (err) {
      stopUploadProgressTimer();
      // Preserve progress percentage & file in memory so Retry resumes smoothly
      setUploadProgress((cur) => {
        latestProgress = Math.max(12, Math.min(92, Math.round(cur)));
        setPausedProgress(latestProgress);
        return latestProgress;
      });
      setUploadPhase('error');
      const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
      const errMessage = isOfflineNow
        ? 'Koneksi internet terputus saat mengunggah file. Klik Coba Lagi untuk melanjutkan.'
        : err instanceof ApiError
        ? err.message
        : 'Gagal menghubungi server saat membaca file.';
      setUploadErrorMsg(errMessage);
      pushToast({
        type: 'error',
        title: isOfflineNow ? 'Upload terhenti karena offline' : 'Gagal membaca file jadwal',
        message: errMessage,
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const processSelectedFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.csv')) {
      pushToast({
        type: 'warning',
        title: 'Format file tidak didukung',
        message: 'Silakan pilih file Excel (.xlsx) atau CSV (.csv).',
      });
      return;
    }

    if (file.size === 0) {
      pushToast({
        type: 'error',
        title: 'File kosong',
        message: 'Ukuran file yang dipilih adalah 0 byte. Silakan pilih file jadwal yang sudah terisi.',
      });
      return;
    }

    pendingFileRef.current = file;
    const format: 'XLSX' | 'CSV' = lower.endsWith('.csv') ? 'CSV' : 'XLSX';
    setUploadedFileMeta({ name: file.name, format, sizeBytes: file.size });
    setUploadedFileName(file.name);
    setPausedProgress(0);
    setUploadErrorMsg(null);

    try {
      const base64 = await readFileAsBase64(file);
      setUploadedBase64(base64);
      await runPreview(file.name, base64, undefined, { resumeFrom: 0, sizeBytes: file.size });
    } catch {
      setUploadPhase('error');
      setUploadErrorMsg('Gagal membaca isi file dari perangkat Anda.');
      pushToast({ type: 'error', title: 'Gagal membaca file' });
    }
  };

  const handleRetryUpload = async () => {
    if (uploadedFileName && uploadedBase64) {
      await runPreview(uploadedFileName, uploadedBase64, undefined, {
        resumeFrom: pausedProgress,
        sizeBytes: uploadedFileMeta?.sizeBytes,
      });
      return;
    }
    if (pendingFileRef.current) {
      const file = pendingFileRef.current;
      try {
        const base64 = await readFileAsBase64(file);
        setUploadedBase64(base64);
        await runPreview(file.name, base64, undefined, {
          resumeFrom: pausedProgress,
          sizeBytes: file.size,
        });
      } catch {
        pushToast({ type: 'error', title: 'Gagal membaca ulang file' });
      }
    }
  };

  const handleResetUpload = () => {
    stopUploadProgressTimer();
    pendingFileRef.current = null;
    setUploadedFileMeta(null);
    setUploadedFileName('');
    setUploadedBase64('');
    setPreview(null);
    setUploadPhase('idle');
    setUploadProgress(0);
    setPausedProgress(0);
    setUploadErrorMsg(null);
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await processSelectedFile(file);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await processSelectedFile(file);
  };

  const handleSheetSwitch = async (nextIndex: number) => {
    if (!uploadedFileName || !uploadedBase64) return;
    await runPreview(uploadedFileName, uploadedBase64, nextIndex, { resumeFrom: 0 });
  };

  const handleCommitImport = async () => {
    if (!preview || preview.slots.length === 0) {
      pushToast({
        type: 'warning',
        title: 'Import ditolak',
        message: 'Tidak ada data jadwal OFFLINE valid yang dapat diimpor.',
      });
      return;
    }
    if (importPassword.trim().length < 4) {
      pushToast({ type: 'error', title: 'Password bawaan minimal 4 karakter' });
      return;
    }

    setImporting(true);
    setImportModalOpen(false);
    setProcessingOpen(true);
    setProcessingProgress(8);

    if (processingTimerRef.current !== null) {
      window.clearInterval(processingTimerRef.current);
    }
    const startTs = performance.now();
    processingTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - startTs;
      setProcessingProgress((prev) => {
        if (elapsed < 900) {
          return Math.min(68, Math.max(prev, 8 + (elapsed / 900) * 60));
        }
        const t2 = Math.min(1, (elapsed - 900) / 2200);
        return Math.min(94, 68 + 26 * (1 - Math.pow(1 - t2, 2)));
      });
    }, 60);

    try {
      const res = await apiRequest<{
        createdUsers: Array<{ id: number; name: string; username: string }>;
        existingUsers: Array<{ id: number; name: string; username: string }>;
        skippedAdmins?: string[];
        totalSlotsSaved: number;
        scheduleState: ScheduleState;
      }>('/aslab/schedules/import', {
        method: 'POST',
        body: {
          slots: preview.slots,
          defaultPassword: importPassword.trim(),
          resetExistingPasswords,
          replaceExisting: true,
        },
      });

      const elapsed = performance.now() - startTs;
      if (elapsed < 1200) {
        await new Promise((r) => window.setTimeout(r, 1200 - elapsed));
      }

      if (processingTimerRef.current !== null) {
        window.clearInterval(processingTimerRef.current);
        processingTimerRef.current = null;
      }
      setProcessingProgress(100);
      await new Promise((r) => window.setTimeout(r, 260));

      setState(res.data.scheduleState);
      onSchedulesLoaded?.(res.data.scheduleState);
      setProcessingOpen(false);
      handleResetUpload();
      setActiveTab('manual');
      const skippedCount = res.data.skippedAdmins?.length || 0;
      pushToast({
        type: 'success',
        title: 'Jadwal OFFLINE berhasil diimpor',
        message: `${res.data.createdUsers.length} akun baru dibuat, ${res.data.totalSlotsSaved} slot tersimpan${
          skippedCount > 0 ? `, ${skippedCount} nama admin dilewati.` : '.'
        }`,
      });
      onImported?.();
    } catch (err) {
      if (processingTimerRef.current !== null) {
        window.clearInterval(processingTimerRef.current);
        processingTimerRef.current = null;
      }
      setProcessingOpen(false);
      pushToast({
        type: 'error',
        title: 'Gagal mengimpor jadwal',
        message:
          err instanceof ApiError
            ? err.message
            : 'Terjadi kesalahan jaringan saat menyimpan jadwal ke sistem. Silakan coba lagi.',
      });
    } finally {
      setImporting(false);
    }
  };

  const activeDaySlots = useMemo(
    () => (state?.slots || []).filter((s) => s.dayKey === activeDay),
    [state?.slots, activeDay]
  );

  const activeDaySlotsByShift = useMemo(() => {
    const map = new Map<number, StoredScheduleSlot[]>();
    for (const sn of [1, 2, 3, 4, 5]) map.set(sn, []);
    for (const slot of activeDaySlots) {
      const list = map.get(slot.shiftNumber) || [];
      list.push(slot);
      map.set(slot.shiftNumber, list);
    }
    return map;
  }, [activeDaySlots]);

  const allAssistantNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const m of allMembers) {
      const clean = m.name.trim();
      if (clean && !names.has(clean.toLowerCase())) {
        names.set(clean.toLowerCase(), clean);
      }
    }
    for (const a of state?.assistants || []) {
      const clean = a.name.trim();
      if (clean && !names.has(clean.toLowerCase())) {
        names.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(names.values()).sort((a, b) => a.localeCompare(b, 'id'));
  }, [allMembers, state?.assistants]);

  const hasAnySchedules = (state?.slots.length || 0) > 0 || importLocked;

  const renderSlotActionMenu = (slot: StoredScheduleSlot, menuKey: string) => {
    const isOpen = openMenuKey === menuKey;
    return (
      <div
        className="relative shrink-0"
        data-no-drag="true"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setOpenMenuKey((cur) => (cur === menuKey ? null : menuKey))}
          aria-label={`Opsi untuk ${slot.memberName}`}
          className="inline-flex items-center justify-center w-7 h-7 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
        >
          <MoreVertical className="w-4 h-4" aria-hidden="true" />
        </button>

        {isOpen && (
          <div className="oa-smart-pop origin-top-right absolute right-0 top-8 z-30 w-44 rounded-[var(--radius-md)] border border-[var(--color-border-strong)]/40 bg-[var(--color-surface)] shadow-lg py-1 text-left">
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                setResetPwSlot(slot);
                setNewPasswordInput('');
                setShowNewPw(false);
              }}
              className="w-full px-3 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
              Reset Password
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                setReplaceSlot(slot);
                setReplaceTargetName(slot.memberName);
              }}
              className="w-full px-3 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
              Ganti Asisten
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                setMoveSlot(slot);
                setMoveTargetShift(slot.shiftNumber === 5 ? 1 : slot.shiftNumber + 1);
              }}
              className="w-full px-3 py-2 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2 cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
              Pindah Shift
            </button>
            <div className="my-1 border-t border-[var(--color-border)]" />
            <button
              type="button"
              onClick={() => {
                setOpenMenuKey(null);
                void handleDeleteSlot(slot.id);
              }}
              className="w-full px-3 py-2 text-xs font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Hapus dari Shift
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderShiftGrid = (
    slotsByShift: Map<number, StoredScheduleSlot[]>,
    dayKey: ScheduleDayKey,
    prefix: string
  ) => {
    const activeDrag = pointerDrag?.active ? pointerDrag : null;
    const draggedSlotIds = new Set(
      activeDrag?.kind === 'slot' && activeDrag.slots
        ? activeDrag.slots.map((s) => s.slotId)
        : []
    );
    const draggedSlotNamesLabel =
      activeDrag?.kind === 'slot' && activeDrag.slots
        ? activeDrag.slots.length > 1
          ? `${activeDrag.slots.length} data`
          : activeDrag.slots[0]?.memberName || ''
        : '';

    const visibleShiftNums =
      dayKey === 'fri'
        ? [1, 2, 4, 5, ...((slotsByShift.get(3)?.length || 0) > 0 ? [3] : [])].sort((a, b) => a - b)
        : [1, 2, 3, 4, 5];

    return (
      <div
        key={prefix}
        className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-left ${
          activeDrag ? 'select-none' : ''
        }`}
      >
        {visibleShiftNums.map((sn, idx) => {
          const members = slotsByShift.get(sn) || [];
          const cardKey = `${prefix}:card:${sn}`;
          const isDropTarget = Boolean(activeDrag) && dropTargetKey === cardKey;
          const swapToken = swapAnimatingShifts[`${dayKey}:${sn}`] || 0;
          const isBeingDragged =
            activeDrag?.kind === 'shift' &&
            activeDrag.dayKey === dayKey &&
            activeDrag.sourceShift === sn;
          const isShiftDropTarget = isDropTarget && activeDrag?.kind === 'shift';
          const isSlotDropTarget = isDropTarget && activeDrag?.kind === 'slot';

          return (
            <div
              key={`${sn}-${swapToken}`}
              data-shift-drop-zone={`${dayKey}:${sn}`}
              data-drop-card-key={cardKey}
              style={swapToken ? undefined : { animationDelay: `${Math.min(idx * 30, 200)}ms` }}
              className={`${swapToken ? 'oa-smart-pop' : 'oa-row-stagger'} rounded-[var(--radius-md)] border p-3 space-y-2 transition-all duration-150 ${
                isDropTarget
                  ? 'border-dashed border-2 border-[var(--color-accent)] bg-[var(--color-accent)]/[0.06] ring-2 ring-[var(--color-accent)]/20 scale-[1.015] shadow-md'
                  : isBeingDragged
                    ? 'opacity-45 border-dashed border-[var(--color-accent)] bg-[var(--color-surface-muted)] scale-[0.98]'
                    : 'border-[var(--color-border)] bg-[var(--color-bg)]'
              }`}
            >
              <div
                onPointerDown={(e) => startShiftPointerDrag(e, dayKey, sn, members.length)}
                className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--color-border)] cursor-grab active:cursor-grabbing select-none touch-none"
              >
                <div className="flex items-center gap-1 min-w-0">
                  <button
                    type="button"
                    data-drag-grip="true"
                    aria-label="Seret atau lihat tips drag & drop"
                    className="inline-flex items-center justify-center w-5 h-5 rounded hover:bg-[var(--color-surface-muted)] text-[var(--color-text-subtle)] hover:text-[var(--color-accent)] shrink-0 cursor-grab active:cursor-grabbing transition-colors touch-none"
                  >
                    <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <span className="text-xs font-bold text-[var(--color-text)] truncate">
                    Shift {sn}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono text-[var(--color-text-subtle)]">
                    {SHIFT_TIMES[sn]}
                  </span>
                  <button
                    type="button"
                    data-no-drag="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditShiftModal(dayKey, sn);
                    }}
                    title={`Edit Shift ${sn}`}
                    aria-label={`Edit Shift ${sn}`}
                    className="oa-press inline-flex items-center justify-center w-6 h-6 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-accent)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
                  >
                    <PencilLine className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Place preview banner when dragging another Shift card over this card */}
              {isShiftDropTarget && activeDrag && (
                <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-dashed border-[var(--color-accent)] bg-[var(--color-surface)] px-2.5 py-2 text-[11px] font-semibold text-[var(--color-accent)]">
                  <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Lepas untuk menukar dengan Shift {activeDrag.sourceShift}</span>
                </div>
              )}

              {members.length === 0 ? (
                isSlotDropTarget && draggedSlotNamesLabel ? (
                  <div className="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/10 px-2 py-1.5 text-xs font-medium text-[var(--color-accent)]">
                    <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{draggedSlotNamesLabel}</span>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--color-text-subtle)] py-1">
                    Belum ada jadwal
                  </p>
                )
              ) : (
                <ul className="space-y-1.5">
                  {members.map((slot) => {
                    const isSlotDragged = draggedSlotIds.has(slot.id);
                    const isSlotSelected = selectedSlots.some((s) => s.slotId === slot.id);
                    return (
                      <li
                        key={slot.id}
                        onPointerDown={(e) =>
                          startSlotPointerDrag(e, dayKey, slot.id, sn, slot.memberName)
                        }
                        className={`flex items-center justify-between gap-1.5 text-xs rounded-[var(--radius-sm)] px-1 py-0.5 -mx-1 transition-all cursor-grab active:cursor-grabbing select-none touch-none ${
                          isSlotDragged
                            ? 'opacity-35 border border-dashed border-[var(--color-accent)]/60 bg-[var(--color-surface-muted)]'
                            : isSlotSelected
                              ? 'border border-[var(--color-accent)]/60 bg-[var(--color-accent)]/10 text-[var(--color-accent)]'
                              : 'border border-transparent hover:bg-[var(--color-surface-muted)]/70'
                        }`}
                      >
                        <span className="flex items-center gap-1 min-w-0 flex-1">
                          <button
                            type="button"
                            data-drag-grip="true"
                            aria-label="Seret atau lihat tips drag & drop asisten"
                            className="inline-flex items-center justify-center w-4 h-4 rounded text-[var(--color-text-subtle)]/70 hover:text-[var(--color-accent)] shrink-0 cursor-grab active:cursor-grabbing touch-none"
                          >
                            {isSlotSelected ? (
                              <Check className="w-3 h-3 text-[var(--color-accent)]" aria-hidden="true" />
                            ) : (
                              <GripVertical className="w-3 h-3" aria-hidden="true" />
                            )}
                          </button>
                          <span
                            className={`truncate ${
                              isSlotSelected
                                ? 'font-semibold text-[var(--color-accent)]'
                                : 'font-medium text-[var(--color-text)]'
                            }`}
                          >
                            {slot.memberName}
                          </span>
                        </span>
                        {renderSlotActionMenu(slot, `${prefix}:${slot.id}`)}
                      </li>
                    );
                  })}

                  {/* Place preview row when dragging assistant(s) into this non-empty shift */}
                  {isSlotDropTarget && draggedSlotNamesLabel && (
                    <li className="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--color-accent)] bg-[var(--color-accent)]/10 px-2 py-1 text-xs font-medium text-[var(--color-accent)]">
                      <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{draggedSlotNamesLabel}</span>
                    </li>
                  )}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="space-y-4 text-left">
          {/* Header + active-today label aligned right */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--color-text)]">
              Jadwal Jaga Asisten (OFFLINE)
            </h2>
            <span className="inline-flex items-center px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface-muted)] text-xs text-[var(--color-text-muted)] shrink-0">
              Bertugas hari ini:{' '}
              <strong className="ml-1 font-semibold text-[var(--color-text)]">
                {state?.todayScheduledCount ?? 0} orang
              </strong>
            </span>
          </div>

          {/* Mode Underline Tabs with sliding indicator */}
          <SegmentedSwitch<'manual' | 'excel' | 'assistants'>
            ariaLabel="Mode Pengelolaan Jadwal"
            variant="underline"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { id: 'manual', label: 'Tambah Manual' },
              { id: 'excel', label: 'Impor Excel' },
              { id: 'assistants', label: 'Daftar Asisten' },
            ]}
          />

          {/* TAB 1: TAMBAH MANUAL (3-column Shift Cards directly inside Card 1 — NO Card 2) */}
          {activeTab === 'manual' && (
            <div key="sched-manual" data-tour="schedule-manual-area" className="oa-tab-panel @container space-y-4">
              <div className="flex flex-nowrap items-center justify-between gap-1.5 @[780px]:gap-3 overflow-x-auto pb-0.5">
                {/* Soft-tinted day selector scaled down smoothly so all controls stay on one line in dual-layer mode */}
                <div className="flex flex-nowrap items-center gap-1 @[780px]:gap-1.5 shrink-0">
                  {DAY_KEYS.map((day) => {
                    const count = (state?.slots || []).filter((s) => s.dayKey === day).length;
                    const active = activeDay === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setActiveDay(day)}
                        className={`px-1.5 py-1 text-[11px] @[780px]:px-3 @[780px]:py-1.5 @[780px]:text-xs rounded-[var(--radius-sm)] border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/40 font-semibold'
                            : 'bg-[var(--color-surface)] text-[var(--color-text-muted)] border-[var(--color-border)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                        }`}
                      >
                        {DAY_LABELS[day]} ({count})
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-nowrap items-center gap-1.5 @[780px]:gap-2 shrink-0">
                  {hasAnySchedules && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDeleteAllModalOpen(true)}
                      className="text-[var(--color-danger)] border-[var(--color-danger-border)] hover:bg-[var(--color-danger-soft)] whitespace-nowrap !h-7 !px-2 !text-[11px] @[780px]:!h-8 @[780px]:!px-3 @[780px]:!text-xs"
                    >
                      <Trash2 className="w-3 h-3 @[780px]:w-3.5 @[780px]:h-3.5 shrink-0" aria-hidden="true" />
                      <span className="@[860px]:hidden">Hapus Semua</span>
                      <span className="hidden @[860px]:inline">Hapus Semua Jadwal</span>
                    </Button>
                  )}
                  {activeDaySlots.length === 0 && (
                    <Button
                      size="sm"
                      onClick={() => openManualModalForDay(activeDay)}
                      className="whitespace-nowrap !h-7 !px-2 !text-[11px] @[780px]:!h-8 @[780px]:!px-3 @[780px]:!text-xs"
                    >
                      <Plus className="w-3 h-3 @[780px]:w-3.5 @[780px]:h-3.5 shrink-0" aria-hidden="true" />
                      <span className="@[860px]:hidden">Tambah {DAY_LABELS[activeDay]}</span>
                      <span className="hidden @[860px]:inline">Tambah Jadwal {DAY_LABELS[activeDay]}</span>
                    </Button>
                  )}
                </div>
              </div>

              {activeDaySlots.length === 0 ? (
                <div className="py-6 px-4 flex flex-col items-center text-center gap-3">
                  <StoryIllustration variant="empty" className="w-32" />
                  <p className="text-xs text-[var(--color-text-muted)] max-w-md leading-relaxed">
                    Belum ada jadwal OFFLINE untuk hari {DAY_LABELS[activeDay]}. Klik tombol di atas
                    untuk menyusun Shift 1 s/d Shift 5.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {selectedSlots.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-accent)]/35 bg-[var(--color-accent)]/[0.06] px-3 py-1.5 text-xs">
                      <span className="font-medium text-[var(--color-accent)]">
                        {selectedSlots.length} asisten dipilih dari Shift {selectedSlots[0].shiftNumber} — seret ke shift tujuan
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedSlots([])}
                        className="text-[11px] font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-text)] underline cursor-pointer"
                      >
                        Batal pilih
                      </button>
                    </div>
                  )}
                  {renderShiftGrid(activeDaySlotsByShift, activeDay, `day-${activeDay}`)}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: IMPORT EXCEL (Dropzone ONLY when ZERO schedule slots exist anywhere) */}
          {activeTab === 'excel' && (
            <div key="sched-excel" data-tour="schedule-excel-area" className="oa-tab-panel space-y-4">
              <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                Sistem otomatis membaca <strong>Sheet 2</strong> dan hanya mengambil blok{' '}
                <strong>OFFLINE</strong>. Nama ganda digabung jadi 1 akun, dan nama admin dilewati
                otomatis. Silahkan unduh template excelnya{' '}
                <button
                  type="button"
                  disabled={downloadingTemplate}
                  onClick={() => void handleDownloadTemplate()}
                  className="underline font-semibold text-[var(--color-accent)] hover:opacity-80 disabled:opacity-50 cursor-pointer"
                >
                  {downloadingTemplate ? 'Disini (mengunduh...)' : 'Disini'}
                </button>
                .
              </p>

              {(state?.slots.length || 0) > 0 ? (
                <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]/45 p-8 flex flex-col items-center text-center gap-3">
                  <StoryIllustration variant="empty" className="w-36" />
                  <div className="space-y-1 max-w-md">
                    <p className="text-sm font-semibold text-[var(--color-text)]">
                      Jadwal masih terisi
                    </p>
                    <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                      Kalau mau upload file Excel, pastikan semua data jadwal kosong dulu (harus
                      dihapus seluruhnya terlebih dahulu).
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDeleteAllModalOpen(true)}
                    className="text-[var(--color-danger)] border-[var(--color-danger-border)] hover:bg-[var(--color-danger-soft)]"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Hapus Semua Jadwal
                  </Button>
                </div>
              ) : (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                    onChange={(e) => void handleFileChange(e)}
                    className="hidden"
                  />

                  {uploadPhase === 'ready' && uploadedFileMeta && preview ? (
                    <div className="oa-smart-pop rounded-[var(--radius-lg)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-14 h-14 shrink-0 rounded-[var(--radius-md)] border border-[var(--color-success-border)] bg-[var(--color-success-bg)] flex items-center justify-center text-[var(--color-success)]">
                            <FileSpreadsheet className="w-7 h-7" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <p className="text-sm font-bold text-[var(--color-text)] truncate">
                              {uploadedFileMeta.name}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-[var(--radius-xs)] border border-[var(--color-border)] bg-[var(--color-surface)] font-mono font-bold text-[10px] text-[var(--color-text)]">
                                {uploadedFileMeta.format}
                              </span>
                              <span className="font-mono tabular-nums">
                                {formatBytes(uploadedFileMeta.sizeBytes)}
                              </span>
                              <span>·</span>
                              <span className="text-[var(--color-success)] font-medium">
                                {preview.slots.length} slot siap disimpan
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setImportModalOpen(true)}
                          >
                            Pratinjau
                          </Button>
                          <Button variant="ghost" size="sm" onClick={handleResetUpload}>
                            Ganti File
                          </Button>
                          <Button
                            size="sm"
                            loading={importing}
                            onClick={() => void handleCommitImport()}
                          >
                            Submit
                          </Button>
                        </div>
                      </div>

                      {preview.warnings && preview.warnings.length > 0 && (
                        <div className="rounded-[var(--radius-md)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-warning-text)]">
                          <span>
                            Format file agak berbeda dari template resmi, tetapi data tetap bisa
                            disimpan.
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              window.dispatchEvent(
                                new CustomEvent('oa:open-tour-guide', {
                                  detail: { section: 'assign-auto', slide: 1 },
                                })
                              )
                            }
                            className="underline font-semibold cursor-pointer shrink-0"
                          >
                            Lihat Panduan AI
                          </button>
                        </div>
                      )}
                    </div>
                  ) : uploadPhase === 'uploading' || uploadPhase === 'error' ? (
                    <div className="oa-smart-pop rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-bg)] p-6 space-y-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-11 h-11 shrink-0 rounded-[var(--radius-md)] border flex items-center justify-center ${
                            uploadPhase === 'error'
                              ? 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger)]'
                              : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-accent)]'
                          }`}
                        >
                          <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[var(--color-text)] truncate">
                            {uploadedFileMeta?.name || 'Memproses file...'}
                          </p>
                          <p className="text-xs text-[var(--color-text-muted)]">
                            {uploadPhase === 'error'
                              ? uploadErrorMsg || 'Upload terhenti. Silakan coba lagi.'
                              : 'Mengunggah & memvalidasi file jadwal...'}
                          </p>
                        </div>
                        <span className="font-mono text-xs font-bold tabular-nums text-[var(--color-text)] shrink-0">
                          {Math.round(uploadProgress)}%
                        </span>
                      </div>

                      <div className="w-full h-2.5 rounded-full bg-[var(--color-surface-muted)] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-[width] duration-100 ease-out ${
                            uploadPhase === 'error'
                              ? 'bg-[var(--color-danger)]'
                              : 'bg-[var(--color-accent)]'
                          }`}
                          style={{ width: `${Math.max(0, Math.min(100, uploadProgress))}%` }}
                        />
                      </div>

                      {uploadPhase === 'error' && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button variant="ghost" size="sm" onClick={handleResetUpload}>
                            Pilih File Lain
                          </Button>
                          <Button size="sm" onClick={() => void handleRetryUpload()}>
                            <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            Coba Lagi
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => fileRef.current?.click()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          fileRef.current?.click();
                        }
                      }}
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={(e) => void handleDrop(e)}
                      className={`rounded-[var(--radius-lg)] border-2 border-dashed p-8 text-center transition-colors cursor-pointer ${
                        isDragging
                          ? 'border-[var(--color-accent)] bg-[var(--color-accent)]/5'
                          : 'border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] hover:border-[var(--color-accent)]/60 hover:bg-[var(--color-surface-muted)]/60'
                      }`}
                    >
                      <div className="w-11 h-11 mx-auto mb-3 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] flex items-center justify-center text-[var(--color-accent)]">
                        <Upload className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-semibold text-[var(--color-text)]">
                        {isDragging
                          ? 'Lepaskan file di sini'
                          : 'Tarik & letakkan file Excel / CSV di sini'}
                      </p>
                      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                        atau{' '}
                        <span className="underline font-medium text-[var(--color-text)]">
                          klik untuk memilih file
                        </span>{' '}
                        (.xlsx / .csv)
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 3: DAFTAR ASISTEN (10/page, 400ms debounced search, FLIP sort, inline edit & delete) */}
          {activeTab === 'assistants' && (
            <AssistantsListTab
              allMembers={allMembers}
              onChanged={() => {
                void loadSchedules();
                onImported?.();
              }}
            />
          )}
        </div>
      </Card>

      {/* MANUAL SCHEDULE MODAL (variant="info", 3 sections, single-expand scrollable Section 2) */}
      <Modal
        open={manualModalOpen}
        variant="info"
        mode="drawer"
        bodyScrollable={false}
        onClose={() => {
          if (!savingManual) setManualModalOpen(false);
        }}
        title={`Jadwal Manual · ${DAY_LABELS[manualDay]}`}
        description="Susun daftar asisten per shift. Akun asisten baru dibuat otomatis."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingManual}
              onClick={() => setManualModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              type="submit"
              form="manual-schedule-form"
              loading={savingManual}
            >
              Simpan Jadwal
            </Button>
          </>
        }
      >
        <form
          id="manual-schedule-form"
          onSubmit={(e) => void handleSaveManualSchedule(e)}
          className="flex flex-col flex-1 min-h-0 gap-4 text-left"
        >
          {/* SECTION 1: Hari (clickable buttons only, NO Nama Lab input) */}
          <section className="shrink-0 space-y-2">
            <p className="text-xs font-semibold text-[var(--color-text)]">Pilih Hari</p>
            <div className="flex flex-wrap gap-1.5">
              {DAY_KEYS.map((day) => {
                const selected = manualDay === day;
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => handleManualDayChange(day)}
                    className={`px-3 py-1.5 text-xs rounded-[var(--radius-sm)] border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/40 font-semibold'
                        : 'bg-[var(--color-surface)] text-[var(--color-text-muted)] border-[var(--color-border)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                    }`}
                  >
                    {DAY_LABELS[day]}
                  </button>
                );
              })}
            </div>
          </section>

          {/* SECTION 2: Kelola Jadwal (ONLY scrollable section, single-expand accordion) */}
          <section className="flex flex-col flex-1 min-h-0 gap-2 pt-3 border-t border-[var(--color-border)]">
            <p className="shrink-0 text-xs font-semibold text-[var(--color-text)]">
              Kelola Jadwal
            </p>
            <div className="flex-1 min-h-0 max-h-[42vh] overflow-y-auto space-y-2.5 pr-0.5">
              {manualShifts.map((shift) => {
                const isExpanded = expandedShiftNum === shift.shiftNumber;
                return (
                  <div
                    key={shift.shiftNumber}
                    className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden"
                  >
                    {/* Shift header: fixed 5 shifts (Shift 3 omitted on Friday), click anywhere to expand/collapse */}
                    <button
                      type="button"
                      onClick={() => handleToggleShiftExpand(shift.shiftNumber)}
                      aria-expanded={isExpanded}
                      className="w-full px-3 py-2.5 flex items-center justify-between gap-2 bg-[var(--color-surface)] hover:bg-[var(--color-surface-muted)]/60 transition-colors border-b border-[var(--color-border)] text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                        )}
                        <span className="text-xs font-bold text-[var(--color-text)]">
                          Shift {shift.shiftNumber}
                        </span>
                        <span className="text-[11px] font-mono text-[var(--color-text-subtle)]">
                          {SHIFT_TIMES[shift.shiftNumber]}
                        </span>
                      </div>
                      {(() => {
                        const filledCount = shift.members.filter((m) => m.name.trim().length > 0).length;
                        return filledCount > 0 ? (
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-[var(--color-accent)] shrink-0">
                            {filledCount} orang
                          </span>
                        ) : null;
                      })()}
                    </button>

                    {isExpanded && (
                      <div className="p-3 space-y-2">
                        {shift.members.map((member, mIdx) => {
                          const takenInShift = new Set(
                            shift.members
                              .filter((other) => other.uid !== member.uid)
                              .map((other) => other.name.trim().toLowerCase())
                              .filter(Boolean)
                          );
                          return (
                            <div key={member.uid} className="flex items-center gap-2">
                              <AssistantSearchDropdown
                                value={member.name}
                                onChange={(nextName) =>
                                  handleUpdateMemberName(shift.shiftNumber, member.uid, nextName)
                                }
                                options={allAssistantNames.map((name) => {
                                  const isTaken = takenInShift.has(name.toLowerCase());
                                  return {
                                    value: name,
                                    label: name,
                                    disabled: isTaken,
                                    disabledReason: isTaken ? 'Sudah dipilih' : undefined,
                                  };
                                })}
                                placeholder={`Pilih / cari asisten ${mIdx + 1}...`}
                                searchPlaceholder="Ketik nama asisten (mis. mar)..."
                                allowCustom
                                ariaLabel={`Asisten ${mIdx + 1} Shift ${shift.shiftNumber}`}
                              />
                              <button
                              type="button"
                              onClick={() => handleRemoveMemberRow(shift.shiftNumber, member.uid)}
                              title="Hapus baris asisten"
                              aria-label="Hapus baris asisten"
                              className="inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddMemberRow(shift.shiftNumber)}
                              title="Tambah asisten di shift ini"
                              aria-label="Tambah asisten di shift ini"
                              className="inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--color-border-strong)]/40 bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* SECTION 3: Information-only default password notice */}
          <section className="shrink-0 pt-3 border-t border-[var(--color-border)]">
            <div className="flex items-start gap-2.5 p-3 rounded-[var(--radius-md)] border border-[var(--color-info-border)] bg-[var(--color-info-soft)] text-xs text-[var(--color-text)]">
              <Info className="w-4 h-4 text-[var(--color-info)] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Password bawaan untuk akun asisten baru adalah{' '}
                <strong className="font-mono">asisten</strong>.
              </p>
            </div>
          </section>
        </form>
      </Modal>

      {/* RESET PASSWORD MODAL (from 3-dots menu) */}
      <Modal
        open={Boolean(resetPwSlot)}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!savingPw) {
            setResetPwSlot(null);
            setNewPasswordInput('');
            setShowNewPw(false);
          }
        }}
        title="Reset Kata Sandi Asisten"
        description={
          resetPwSlot ? `Atur password baru untuk ${resetPwSlot.memberName}.` : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingPw}
              onClick={() => {
                setResetPwSlot(null);
                setNewPasswordInput('');
                setShowNewPw(false);
              }}
            >
              Batal
            </Button>
            <Button
              size="sm"
              type="submit"
              form="slot-reset-password-form"
              loading={savingPw}
            >
              <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Simpan Password
            </Button>
          </>
        }
      >
        <form
          id="slot-reset-password-form"
          onSubmit={(e) => void handleSaveResetPassword(e)}
          className="space-y-3 text-left"
        >
          <Input
            label="Password Baru"
            type={showNewPw ? 'text' : 'password'}
            value={newPasswordInput}
            onChange={(e) => setNewPasswordInput(e.target.value)}
            placeholder="Minimal 4 karakter"
            autoFocus
            required
            rightSlot={
              <button
                type="button"
                onClick={() => setShowNewPw((v) => !v)}
                aria-label={showNewPw ? 'Sembunyikan password' : 'Lihat password'}
                className="p-1.5 rounded-[var(--radius-sm)] text-[var(--color-text-subtle)] hover:text-[var(--color-text)] transition-colors cursor-pointer"
              >
                {showNewPw ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            }
          />
        </form>
      </Modal>

      {/* REPLACE ASSISTANT MODAL (from 3-dots menu — dropdown of all assistant names) */}
      <Modal
        open={Boolean(replaceSlot)}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!savingReplace) {
            setReplaceSlot(null);
            setReplaceTargetName('');
          }
        }}
        title="Ganti Asisten"
        description={
          replaceSlot
            ? `Ganti ${replaceSlot.memberName} di Shift ${replaceSlot.shiftNumber} (${DAY_LABELS[replaceSlot.dayKey]}).`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingReplace}
              onClick={() => {
                setReplaceSlot(null);
                setReplaceTargetName('');
              }}
            >
              Batal
            </Button>
            <Button
              size="sm"
              type="submit"
              form="slot-replace-assistant-form"
              loading={savingReplace}
            >
              <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Simpan Perubahan
            </Button>
          </>
        }
      >
        <form
          id="slot-replace-assistant-form"
          onSubmit={(e) => void handleSaveReplaceAssistant(e)}
          className="space-y-3 text-left"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="replace-assistant-select"
              className="block text-xs font-medium text-[var(--color-text-muted)]"
            >
              Pilih Asisten Pengganti
            </label>
            <AssistantSearchDropdown
              id="replace-assistant-select"
              size="md"
              value={replaceTargetName}
              onChange={setReplaceTargetName}
              options={allAssistantNames.map((name) => ({
                value: name,
                label: name,
              }))}
              placeholder="-- Pilih nama asisten --"
              searchPlaceholder="Cari nama asisten pengganti..."
              ariaLabel="Pilih Asisten Pengganti"
            />
          </div>
        </form>
      </Modal>

      {/* PER-CARD EDIT SHIFT MODAL (triggered by Pencil icon in each Shift card header) */}
      <Modal
        open={Boolean(editingShift)}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!savingShiftEdit) setEditingShift(null);
        }}
        title={
          editingShift
            ? `Edit Shift ${editingShift.shiftNumber} · ${DAY_LABELS[editingShift.dayKey]}`
            : 'Edit Shift'
        }
        description={
          editingShift
            ? `Jam jaga ${SHIFT_TIMES[editingShift.shiftNumber]}. Tambah, ganti, atau hapus asisten untuk shift ini.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingShiftEdit}
              onClick={() => setEditingShift(null)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              type="submit"
              form="edit-single-shift-form"
              loading={savingShiftEdit}
            >
              <Save className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Simpan Shift
            </Button>
          </>
        }
      >
        <form
          id="edit-single-shift-form"
          onSubmit={(e) => void handleSaveShiftEdit(e)}
          className="space-y-3 text-left"
        >
          <div className="space-y-2 max-h-[45vh] overflow-y-auto pr-0.5">
            {editingShiftMembers.map((member) => {
              const trimmedCurrent = member.name.trim().toLowerCase();
              const selectedInOtherRows = new Set(
                editingShiftMembers
                  .filter((other) => other.uid !== member.uid)
                  .map((other) => other.name.trim().toLowerCase())
                  .filter(Boolean)
              );
              const isLegacyName =
                trimmedCurrent.length > 0 &&
                !allAssistantNames.some((n) => n.toLowerCase() === trimmedCurrent);

              const editOptions = [
                ...(isLegacyName ? [{ value: member.name, label: member.name }] : []),
                ...allAssistantNames.map((name) => {
                  const isTaken = selectedInOtherRows.has(name.toLowerCase());
                  return {
                    value: name,
                    label: name,
                    disabled: isTaken,
                    disabledReason: isTaken ? 'Sudah dipilih' : undefined,
                  };
                }),
              ];

              return (
                <div key={member.uid} className="flex items-center gap-2">
                  <AssistantSearchDropdown
                    value={member.name}
                    onChange={(nextName) =>
                      setEditingShiftMembers((prev) =>
                        prev.map((m) => (m.uid === member.uid ? { ...m, name: nextName } : m))
                      )
                    }
                    options={editOptions}
                    placeholder="-- Pilih / cari asisten --"
                    searchPlaceholder="Ketik nama asisten (mis. mar)..."
                    ariaLabel="Pilih asisten shift"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEditingShiftMembers((prev) => {
                        if (prev.length <= 1) return [{ uid: makeUid(), name: '' }];
                        return prev.filter((m) => m.uid !== member.uid);
                      })
                    }
                    title="Hapus asisten dari shift"
                    aria-label="Hapus asisten dari shift"
                    className="oa-press inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setEditingShiftMembers((prev) => [...prev, { uid: makeUid(), name: '' }])
            }
            className="w-full"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Tambah Asisten
          </Button>
        </form>
      </Modal>

      {/* MOVE SHIFT MODAL (from 3-dots menu) */}
      <Modal
        open={Boolean(moveSlot)}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!savingMove) setMoveSlot(null);
        }}
        title="Pindah Shift"
        description={
          moveSlot
            ? `Pindahkan ${moveSlot.memberName} dari Shift ${moveSlot.shiftNumber} (${DAY_LABELS[moveSlot.dayKey]}).`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingMove}
              onClick={() => setMoveSlot(null)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              type="submit"
              form="slot-move-shift-form"
              loading={savingMove}
            >
              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Pindahkan
            </Button>
          </>
        }
      >
        <form
          id="slot-move-shift-form"
          onSubmit={(e) => void handleSaveMoveShift(e)}
          className="space-y-3 text-left"
        >
          <p className="text-xs font-medium text-[var(--color-text-muted)]">Pilih Shift Tujuan</p>
          <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
            {getShiftNumbersForDay(moveSlot?.dayKey || 'mon').map((sn) => {
              const selected = moveTargetShift === sn;
              return (
                <button
                  key={sn}
                  type="button"
                  onClick={() => setMoveTargetShift(sn)}
                  className={`h-10 rounded-[var(--radius-sm)] border text-xs font-semibold transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--color-accent)]/10 text-[var(--color-accent)] border-[var(--color-accent)]/40'
                      : 'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                >
                  Shift {sn}
                </button>
              );
            })}
          </div>
        </form>
      </Modal>

      {/* Preview & Confirm Import Modal */}
      <Modal
        open={importModalOpen}
        variant="info"
        onClose={() => {
          if (!importing) setImportModalOpen(false);
        }}
        title="Pratinjau Impor Jadwal (OFFLINE)"
        description={uploadedFileName || 'Memeriksa struktur file Excel / CSV'}
      >
        {previewLoading || !preview ? (
          <p className="py-8 text-center text-xs text-[var(--color-text-muted)]">
            Membaca isi file jadwal...
          </p>
        ) : (
          <div className="space-y-4 text-left">
            {preview.sheetNames.length > 1 && (
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-[var(--color-text-muted)]">
                  Pilih Sheet (otomatis Sheet 2)
                </label>
                <select
                  value={preview.selectedSheetIndex}
                  onChange={(e) => void handleSheetSwitch(Number(e.target.value))}
                  className="h-9 px-2.5 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]"
                >
                  {preview.sheetNames.map((name, idx) => (
                    <option key={`${name}-${idx}`} value={idx}>
                      Sheet {idx + 1}: {name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap gap-2 text-xs">
              <Badge
                variant="success"
                label={`OFFLINE: ${preview.offlineLabsFound.length > 0 ? preview.offlineLabsFound.join(', ') : 'Tidak ada'}`}
              />
              {preview.onlineLabsSkipped.length > 0 && (
                <Badge
                  variant="neutral"
                  label={`Dilewati (ONLINE): ${preview.onlineLabsSkipped.join(', ')}`}
                />
              )}
            </div>

            {preview.warnings.length > 0 && (
              <div className="text-xs text-[var(--color-warning)] bg-[var(--color-warning-bg)] border border-[var(--color-warning)]/30 rounded-[var(--radius-sm)] p-2.5 space-y-1">
                {preview.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs bg-[var(--color-surface-muted)] rounded-[var(--radius-sm)] p-3 border border-[var(--color-border)]">
              <div>
                <p className="text-[var(--color-text-muted)]">Akun asisten unik</p>
                <p className="text-lg font-bold text-[var(--color-text)]">
                  {preview.assistants.length} orang
                </p>
              </div>
              <div>
                <p className="text-[var(--color-text-muted)]">Total slot OFFLINE</p>
                <p className="text-lg font-bold text-[var(--color-text)]">
                  {preview.slots.length} slot
                </p>
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-sm)] px-3">
              {preview.assistants.map((a) => (
                <div key={a.normalizedKey} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--color-text)]">{a.displayName}</p>
                    <p className="text-[var(--color-text-muted)]">
                      {a.days.map((d) => DAY_LABELS[d]).join(', ')}
                    </p>
                  </div>
                  <Badge variant="neutral" label={`${a.slotCount} slot`} />
                </div>
              ))}
            </div>

            <Input
              label="Password Bawaan (untuk akun asisten baru)"
              value={importPassword}
              onChange={(e) => setImportPassword(e.target.value)}
              placeholder="asisten"
            />

            <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={resetExistingPasswords}
                onChange={(e) => setResetExistingPasswords(e.target.checked)}
              />
              Reset juga password akun asisten yang sudah ada sebelumnya
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--color-border)]">
              <Button variant="outline" size="sm" disabled={importing} onClick={() => setImportModalOpen(false)}>
                Batal
              </Button>
              <Button
                size="sm"
                loading={importing}
                disabled={preview.slots.length === 0}
                onClick={() => void handleCommitImport()}
              >
                Import & Simpan ({preview.assistants.length} User)
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Danger Confirmation Modal: Delete All Schedules & Non-Admin Assistants */}
      <Modal
        open={deleteAllModalOpen}
        variant="error"
        mode="dialog"
        onClose={() => {
          if (!deletingAll) setDeleteAllModalOpen(false);
        }}
        title="Hapus Semua Jadwal?"
        description="Tindakan ini hanya menghapus seluruh jadwal jaga. Semua akun asisten dan admin tetap aman dan tidak terhapus."
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={deletingAll}
              onClick={() => setDeleteAllModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deletingAll}
              onClick={() => void handleConfirmDeleteAll()}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Ya, Hapus Jadwal
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-left text-xs text-[var(--color-text-muted)] leading-relaxed">
          <p className="text-sm font-medium text-[var(--color-text)]">
            Apakah Anda yakin ingin mengosongkan seluruh jadwal jaga?
          </p>
          <p>
            Setelah dikosongkan, akun asisten tetap tersimpan di tab{' '}
            <strong>Daftar Asisten</strong> dan tab <strong>Impor Excel</strong> siap digunakan
            kembali.
          </p>
        </div>
      </Modal>

      {/* Confirmation Modal: Swap Shift Schedules */}
      <Modal
        open={Boolean(pendingSwap)}
        variant="info"
        mode="dialog"
        onClose={() => setPendingSwap(null)}
        title="Konfirmasi Tukar Jadwal"
        description={
          pendingSwap
            ? `Jadwal hari ${DAY_LABELS[pendingSwap.dayKey]}`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setPendingSwap(null)}>
              Batal
            </Button>
            <Button size="sm" loading={dndBusy} onClick={() => void handleConfirmSwapShifts()}>
              <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Ya, Tukar Shift
            </Button>
          </>
        }
      >
        {pendingSwap && (
          <p className="text-sm text-[var(--color-text)] leading-relaxed text-left">
            Apakah jadwal <strong>Shift {pendingSwap.sourceShift}</strong> mau ditukar dengan jadwal{' '}
            <strong>Shift {pendingSwap.targetShift}</strong>?
          </p>
        )}
      </Modal>

      {/* Floating Drag Ghost Preview (rendered into body so transformed parents never clip/offset it) */}
      {pointerDrag?.active &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              left: pointerDrag.x,
              top: pointerDrag.y,
            }}
            className="fixed z-[120] pointer-events-none -translate-x-1/2 -translate-y-1/2 rotate-[2deg] scale-[1.03]"
          >
            {pointerDrag.kind === 'shift' ? (
              <div className="w-56 rounded-[var(--radius-md)] border-2 border-[var(--color-accent)] bg-[var(--color-surface)] px-3.5 py-2.5 shadow-2xl">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--color-border)]">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--color-text)]">
                    <GripVertical className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                    Shift {pointerDrag.sourceShift}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--color-text-muted)]">
                    {SHIFT_TIMES[pointerDrag.sourceShift]}
                  </span>
                </div>
                <p className="pt-1.5 text-[11px] font-medium text-[var(--color-text-muted)]">
                  {pointerDrag.memberCount ?? 0} asisten terdaftar
                </p>
              </div>
            ) : pointerDrag.slots && pointerDrag.slots.length > 1 ? (
              <div className="relative min-w-[190px] max-w-[260px]">
                {/* Stacked back card layer 2 (when dragging 3+ items) */}
                {pointerDrag.slots.length >= 3 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 translate-x-[12px] translate-y-[12px] rotate-[4deg] rounded-[var(--radius-md)] border border-[var(--color-border-strong)]/40 bg-[var(--color-surface-muted)] shadow-lg"
                  />
                )}
                {/* Stacked back card layer 1 */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 translate-x-[6px] translate-y-[6px] rotate-[2deg] rounded-[var(--radius-md)] border border-[var(--color-accent)]/50 bg-[var(--color-surface-elevated)] shadow-xl"
                />
                {/* Front card showing first assistant + compact count indicator */}
                <div className="relative flex items-center gap-2 rounded-[var(--radius-md)] border-2 border-[var(--color-accent)] bg-[var(--color-surface)] px-3 py-2.5 shadow-2xl">
                  <GripVertical className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                      {pointerDrag.slots[0]?.memberName || ''}
                    </p>
                    <p className="text-[10px] text-[var(--color-text-muted)] truncate">
                      Dari Shift {pointerDrag.sourceShift}
                    </p>
                  </div>
                  <span className="ml-1 inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-text)] text-[11px] font-bold font-mono tabular-nums shrink-0">
                    {pointerDrag.slots.length}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-[var(--radius-md)] border-2 border-[var(--color-accent)] bg-[var(--color-surface)] px-3 py-2 shadow-2xl min-w-[170px] max-w-[260px]">
                <GripVertical className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                    {pointerDrag.slots?.[0]?.memberName || ''}
                  </p>
                  <p className="text-[10px] text-[var(--color-text-muted)] truncate">
                    Dari Shift {pointerDrag.sourceShift}
                  </p>
                </div>
              </div>
            )}
          </div>,
          document.body
        )}

      <ExcelUploadProcessingOverlay
        open={processingOpen}
        progress={processingProgress}
        fileName={uploadedFileMeta?.name}
      />
    </div>
  );
}
