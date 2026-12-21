import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  PencilLine,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Input } from './ui/Input';
import { Modal } from './ui/Modal';
import { useToast } from './ui/Toast';
import { apiDownload, apiRequest, ApiError } from '../services/api';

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
  role: ScheduleRole;
}

interface ManualShiftDraft {
  shiftNumber: number;
  expanded: boolean;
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

function roleBadgeVariant(role: ScheduleRole): 'success' | 'warning' | 'neutral' {
  if (role === 'PJ') return 'success';
  if (role === 'PJL') return 'warning';
  return 'neutral';
}

function roleLabel(role: ScheduleRole): string {
  if (role === 'PJ') return 'PJ';
  if (role === 'PJL') return 'PJL';
  return 'Penilai';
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
  const [activeTab, setActiveTab] = useState<'manual' | 'excel'>('manual');
  const [activeDay, setActiveDay] = useState<ScheduleDayKey>('mon');

  // Excel import modal state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedBase64, setUploadedBase64] = useState('');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [defaultPassword, setDefaultPassword] = useState('asisten');
  const [resetExistingPasswords, setResetExistingPasswords] = useState(false);

  // Manual schedule modal state
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualDay, setManualDay] = useState<ScheduleDayKey>('mon');
  const [manualLabName, setManualLabName] = useState('LAB J322 (OFFLINE)');
  const [manualPassword, setManualPassword] = useState('asisten');
  const [manualResetPw, setManualResetPw] = useState(false);
  const [manualShifts, setManualShifts] = useState<ManualShiftDraft[]>([
    { shiftNumber: 1, expanded: true, members: [{ uid: makeUid(), name: '', role: 'PJ' }] },
  ]);
  const [savingManual, setSavingManual] = useState(false);

  const loadSchedules = useCallback(async () => {
    try {
      const res = await apiRequest<ScheduleState>('/aslab/schedules');
      setState(res.data);
      onSchedulesLoaded?.(res.data);
      const todayKey = res.data.todayDayKey;
      if (DAY_KEYS.includes(todayKey as ScheduleDayKey)) {
        setActiveDay(todayKey as ScheduleDayKey);
      }
    } catch {
      // ignore if empty
    }
  }, [onSchedulesLoaded]);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

  const buildShiftsDraftForDay = useCallback(
    (dayKey: ScheduleDayKey, currentState: ScheduleState | null): { shifts: ManualShiftDraft[]; labName: string } => {
      const daySlots = (currentState?.slots || []).filter((s) => s.dayKey === dayKey);
      if (daySlots.length === 0) {
        return {
          labName: 'LAB J322 (OFFLINE)',
          shifts: [
            {
              shiftNumber: 1,
              expanded: true,
              members: [{ uid: makeUid(), name: '', role: 'PJ' }],
            },
          ],
        };
      }

      const labName = daySlots.find((s) => s.labName)?.labName || 'LAB J322 (OFFLINE)';
      const byShift = new Map<number, StoredScheduleSlot[]>();
      for (const s of daySlots) {
        const list = byShift.get(s.shiftNumber) || [];
        list.push(s);
        byShift.set(s.shiftNumber, list);
      }

      const shiftNums = Array.from(byShift.keys()).sort((a, b) => a - b);
      const shifts: ManualShiftDraft[] = shiftNums.map((sn, idx) => ({
        shiftNumber: sn,
        expanded: idx === 0 || shiftNums.length <= 2,
        members: (byShift.get(sn) || []).map((slot) => ({
          uid: makeUid(),
          name: slot.memberName,
          role: slot.defaultRole || 'PENILAI',
        })),
      }));

      return { labName, shifts };
    },
    []
  );

  const openManualModalForDay = (dayKey: ScheduleDayKey) => {
    const built = buildShiftsDraftForDay(dayKey, state);
    setManualDay(dayKey);
    setManualLabName(built.labName);
    setManualShifts(built.shifts);
    setManualPassword('asisten');
    setManualResetPw(false);
    setManualModalOpen(true);
  };

  const handleManualDayChange = (nextDay: ScheduleDayKey) => {
    setManualDay(nextDay);
    const built = buildShiftsDraftForDay(nextDay, state);
    setManualLabName(built.labName);
    setManualShifts(built.shifts);
  };

  const handleToggleShiftExpand = (shiftNumber: number) => {
    setManualShifts((prev) =>
      prev.map((s) => (s.shiftNumber === shiftNumber ? { ...s, expanded: !s.expanded } : s))
    );
  };

  const handleAddNextShift = () => {
    setManualShifts((prev) => {
      const used = new Set(prev.map((s) => s.shiftNumber));
      const nextNum = [1, 2, 3, 4, 5].find((n) => !used.has(n));
      if (!nextNum) return prev;
      const next = [
        ...prev,
        {
          shiftNumber: nextNum,
          expanded: true,
          members: [{ uid: makeUid(), name: '', role: 'PENILAI' as ScheduleRole }],
        },
      ];
      return next.sort((a, b) => a.shiftNumber - b.shiftNumber);
    });
  };

  const handleRemoveShift = (shiftNumber: number) => {
    setManualShifts((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((s) => s.shiftNumber !== shiftNumber);
    });
  };

  const handleAddMemberRow = (shiftNumber: number) => {
    setManualShifts((prev) =>
      prev.map((s) =>
        s.shiftNumber === shiftNumber
          ? {
              ...s,
              expanded: true,
              members: [...s.members, { uid: makeUid(), name: '', role: 'PENILAI' }],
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
          return { ...s, members: [{ uid: makeUid(), name: '', role: 'PENILAI' }] };
        }
        return { ...s, members: s.members.filter((m) => m.uid !== uid) };
      })
    );
  };

  const handleUpdateMemberField = (
    shiftNumber: number,
    uid: string,
    patch: Partial<{ name: string; role: ScheduleRole }>
  ) => {
    setManualShifts((prev) =>
      prev.map((s) =>
        s.shiftNumber === shiftNumber
          ? {
              ...s,
              members: s.members.map((m) => (m.uid === uid ? { ...m, ...patch } : m)),
            }
          : s
      )
    );
  };

  const handleSaveManualSchedule = async (e: FormEvent) => {
    e.preventDefault();
    if (manualPassword.trim().length < 4) {
      pushToast({ type: 'warning', title: 'Password bawaan minimal 4 karakter' });
      return;
    }

    const shiftsPayload = manualShifts
      .map((s) => ({
        shiftNumber: s.shiftNumber,
        labName: manualLabName.trim() || 'LAB J322 (OFFLINE)',
        members: s.members
          .map((m) => ({ name: m.name.trim(), role: m.role }))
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
          labName: manualLabName.trim() || 'LAB J322 (OFFLINE)',
          defaultPassword: manualPassword.trim(),
          resetExistingPasswords: manualResetPw,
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
        message: `${res.data.totalSlotsSaved} slot disimpan · ${res.data.createdUsers.length} akun baru dibuat, ${res.data.existingUsers.length} akun lama dipakai ulang.`,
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

  const runPreview = async (fileName: string, contentBase64: string, sheetIndex?: number) => {
    setPreviewLoading(true);
    try {
      const res = await apiRequest<PreviewResponse>('/aslab/schedules/preview', {
        method: 'POST',
        body: { fileName, contentBase64, sheetIndex },
      });
      setPreview(res.data);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal membaca file jadwal',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const base64 = await readFileAsBase64(file);
      setUploadedFileName(file.name);
      setUploadedBase64(base64);
      setImportModalOpen(true);
      await runPreview(file.name, base64);
    } catch {
      pushToast({ type: 'error', title: 'Gagal membaca file' });
    }
  };

  const handleSheetSwitch = async (nextIndex: number) => {
    if (!uploadedFileName || !uploadedBase64) return;
    await runPreview(uploadedFileName, uploadedBase64, nextIndex);
  };

  const handleCommitImport = async () => {
    if (!preview || preview.slots.length === 0) return;
    if (defaultPassword.trim().length < 4) {
      pushToast({ type: 'error', title: 'Password bawaan minimal 4 karakter' });
      return;
    }
    setImporting(true);
    try {
      const res = await apiRequest<{
        createdUsers: Array<{ id: number; name: string; username: string }>;
        existingUsers: Array<{ id: number; name: string; username: string }>;
        totalSlotsSaved: number;
        scheduleState: ScheduleState;
      }>('/aslab/schedules/import', {
        method: 'POST',
        body: {
          slots: preview.slots,
          defaultPassword: defaultPassword.trim(),
          resetExistingPasswords,
          replaceExisting: true,
        },
      });
      setState(res.data.scheduleState);
      onSchedulesLoaded?.(res.data.scheduleState);
      setImportModalOpen(false);
      setPreview(null);
      pushToast({
        type: 'success',
        title: 'Jadwal OFFLINE berhasil diimpor',
        message: `${res.data.createdUsers.length} akun baru dibuat, ${res.data.existingUsers.length} akun lama dipakai ulang, ${res.data.totalSlotsSaved} slot tersimpan.`,
      });
      onImported?.();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengimpor jadwal',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteSlot = async (slotId: number) => {
    try {
      await apiRequest(`/aslab/schedules/slot/${slotId}`, { method: 'DELETE' });
      await loadSchedules();
      pushToast({ type: 'info', title: 'Slot jadwal dihapus' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus slot',
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const todayKey = (DAY_KEYS.includes(state?.todayDayKey as ScheduleDayKey)
    ? state?.todayDayKey
    : 'mon') as ScheduleDayKey;

  const todaySlotsByShift = useMemo(() => {
    const map = new Map<number, StoredScheduleSlot[]>();
    for (const sn of [1, 2, 3, 4, 5]) map.set(sn, []);
    for (const slot of state?.slots || []) {
      if (slot.dayKey === todayKey) {
        const list = map.get(slot.shiftNumber) || [];
        list.push(slot);
        map.set(slot.shiftNumber, list);
      }
    }
    return map;
  }, [state?.slots, todayKey]);

  const activeDaySlots = useMemo(
    () => (state?.slots || []).filter((s) => s.dayKey === activeDay),
    [state?.slots, activeDay]
  );

  const canAddMoreShifts = manualShifts.length < 5;

  return (
    <div className="space-y-4">
      <Card>
        <div className="space-y-4 text-left">
          {/* Header + single active-today summary */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--color-text)] flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
                Jadwal Jaga Asisten (OFFLINE)
              </h2>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                Bertugas hari ini:{' '}
                <strong className="text-[var(--color-text)]">
                  {state?.todayScheduledCount ?? 0} orang
                </strong>
              </p>
            </div>

            {/* 2 Mode Tabs: Tambah Manual / Import Excel */}
            <div
              role="tablist"
              aria-label="Mode Pengelolaan Jadwal"
              className="inline-flex items-center gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--color-bg)] border border-[var(--color-border)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'manual'}
                onClick={() => setActiveTab('manual')}
                className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                  activeTab === 'manual'
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                Tambah Manual
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'excel'}
                onClick={() => setActiveTab('excel')}
                className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                  activeTab === 'excel'
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                Import Excel
              </button>
            </div>
          </div>

          {/* TAB 1: TAMBAH MANUAL */}
          {activeTab === 'manual' && (
            <div className="space-y-4 pt-1 border-t border-[var(--color-border)]">
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex flex-wrap gap-1.5">
                  {DAY_KEYS.map((day) => {
                    const count = (state?.slots || []).filter((s) => s.dayKey === day).length;
                    const active = activeDay === day;
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setActiveDay(day)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-[var(--radius-sm)] border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                            : 'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]'
                        }`}
                      >
                        {DAY_LABELS[day]} ({count})
                      </button>
                    );
                  })}
                </div>

                <Button size="sm" onClick={() => openManualModalForDay(activeDay)}>
                  {activeDaySlots.length > 0 ? (
                    <PencilLine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  {activeDaySlots.length > 0
                    ? `Edit Jadwal ${DAY_LABELS[activeDay]}`
                    : `Tambah Jadwal ${DAY_LABELS[activeDay]}`}
                </Button>
              </div>

              {activeDaySlots.length === 0 ? (
                <p className="text-xs text-[var(--color-text-muted)] py-2">
                  Belum ada jadwal OFFLINE untuk hari {DAY_LABELS[activeDay]}. Klik tombol di atas untuk menyusun Shift 1 s/d Shift 5.
                </p>
              ) : (
                <div className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
                  {activeDaySlots.map((slot) => (
                    <div key={slot.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono font-semibold text-[var(--color-text-muted)]">
                          Shift {slot.shiftNumber}
                        </span>
                        <span className="text-sm font-medium text-[var(--color-text)]">
                          {slot.memberName}
                        </span>
                        <Badge
                          variant={roleBadgeVariant(slot.defaultRole || 'PENILAI')}
                          label={roleLabel(slot.defaultRole || 'PENILAI')}
                        />
                        {slot.labName && (
                          <span className="text-[11px] text-[var(--color-text-subtle)] truncate">
                            {slot.labName}
                          </span>
                        )}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleDeleteSlot(slot.id)}
                        aria-label={`Hapus slot ${slot.memberName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: IMPORT EXCEL */}
          {activeTab === 'excel' && (
            <div className="space-y-3 pt-3 border-t border-[var(--color-border)]">
              <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                Unggah file Excel (.xlsx) atau CSV sesuai template. Sistem otomatis membaca <strong>Sheet 2</strong> dan hanya mengambil blok <strong>OFFLINE</strong>. Nama ganda otomatis digabung menjadi 1 akun asisten.
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
                <Button
                  variant="outline"
                  size="sm"
                  loading={downloadingTemplate}
                  onClick={() => void handleDownloadTemplate()}
                >
                  <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Download Template Excel
                </Button>
                <Button size="sm" onClick={() => fileRef.current?.click()}>
                  <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Import Excel / CSV
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Container displaying who is on duty TODAY (Shift 1 s/d Shift 5) */}
      {(state?.slots.length || 0) > 0 && (
        <Card
          title={`Jadwal Jaga Hari Ini (${DAY_LABELS[todayKey]})`}
          description="Daftar asisten yang dijadwalkan aktif dari Shift 1 s/d Shift 5."
          action={
            <Button variant="outline" size="sm" onClick={() => openManualModalForDay(todayKey)}>
              <PencilLine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Edit Hari Ini
            </Button>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-left">
            {[1, 2, 3, 4, 5].map((sn) => {
              const members = todaySlotsByShift.get(sn) || [];
              return (
                <div
                  key={sn}
                  className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--color-border)]">
                    <span className="text-xs font-bold text-[var(--color-text)]">Shift {sn}</span>
                    <span className="text-[10px] font-mono text-[var(--color-text-subtle)]">
                      {SHIFT_TIMES[sn]}
                    </span>
                  </div>
                  {members.length === 0 ? (
                    <p className="text-[11px] text-[var(--color-text-subtle)] py-1">
                      Belum ada jadwal
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {members.map((slot) => (
                        <li
                          key={slot.id}
                          className="flex items-center justify-between gap-1.5 text-xs"
                        >
                          <span className="font-medium text-[var(--color-text)] truncate">
                            {slot.memberName}
                          </span>
                          <Badge
                            variant={roleBadgeVariant(slot.defaultRole || 'PENILAI')}
                            label={roleLabel(slot.defaultRole || 'PENILAI')}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* MANUAL SCHEDULE MODAL POP-UP */}
      <Modal
        open={manualModalOpen}
        mode="drawer"
        onClose={() => {
          if (!savingManual) setManualModalOpen(false);
        }}
        title={`Jadwal Manual · ${DAY_LABELS[manualDay]}`}
        description="Atur asisten per shift beserta role bawaan. Akun asisten baru akan dibuat otomatis dengan password bawaan."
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
          className="space-y-4 text-left"
        >
          <datalist id="existing-aslab-names">
            {allMembers.map((m) => (
              <option key={m.id} value={m.name} />
            ))}
          </datalist>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-[var(--color-text-muted)]">Hari</label>
              <select
                value={manualDay}
                onChange={(e) => handleManualDayChange(e.target.value as ScheduleDayKey)}
                className="h-9 px-2.5 text-xs font-medium rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)]"
              >
                {DAY_KEYS.map((day) => (
                  <option key={day} value={day}>
                    {DAY_LABELS[day]}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Nama Lab"
              value={manualLabName}
              onChange={(e) => setManualLabName(e.target.value)}
              placeholder="LAB J322 (OFFLINE)"
            />
          </div>

          <div className="space-y-2.5">
            {manualShifts.map((shift) => (
              <div
                key={shift.shiftNumber}
                className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] overflow-hidden"
              >
                {/* Shift header: Label + chevron dropdown + plus icon to add next shift */}
                <div className="px-3 py-2 flex items-center justify-between gap-2 bg-[var(--color-surface)] border-b border-[var(--color-border)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-bold text-[var(--color-text)]">
                      Shift {shift.shiftNumber}
                    </span>
                    <span className="text-[11px] font-mono text-[var(--color-text-subtle)]">
                      {SHIFT_TIMES[shift.shiftNumber]}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleToggleShiftExpand(shift.shiftNumber)}
                      aria-label={shift.expanded ? `Tutup Shift ${shift.shiftNumber}` : `Buka Shift ${shift.shiftNumber}`}
                      aria-expanded={shift.expanded}
                      className="inline-flex items-center justify-center w-6 h-6 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                    >
                      {shift.expanded ? (
                        <ChevronUp className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    {canAddMoreShifts && (
                      <button
                        type="button"
                        onClick={handleAddNextShift}
                        title="Tambah shift berikutnya"
                        aria-label="Tambah shift berikutnya"
                        className="inline-flex items-center justify-center w-6 h-6 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-[var(--color-accent-text)] hover:opacity-90 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {manualShifts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveShift(shift.shiftNumber)}
                      title={`Hapus Shift ${shift.shiftNumber}`}
                      aria-label={`Hapus Shift ${shift.shiftNumber}`}
                      className="inline-flex items-center justify-center w-6 h-6 rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:text-[var(--color-danger)] hover:bg-[var(--color-surface-muted)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Shift body: Name + Role rows with Trash + Plus icons */}
                {shift.expanded && (
                  <div className="p-3 space-y-2">
                    {shift.members.map((member, mIdx) => (
                      <div key={member.uid} className="flex items-center gap-2">
                        <input
                          type="text"
                          list="existing-aslab-names"
                          value={member.name}
                          onChange={(e) =>
                            handleUpdateMemberField(shift.shiftNumber, member.uid, {
                              name: e.target.value,
                            })
                          }
                          placeholder={`Nama asisten ${mIdx + 1}`}
                          className="flex-1 min-w-0 h-8 px-2.5 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)]"
                        />
                        <select
                          aria-label={`Role asisten ${mIdx + 1} Shift ${shift.shiftNumber}`}
                          value={member.role}
                          onChange={(e) =>
                            handleUpdateMemberField(shift.shiftNumber, member.uid, {
                              role: e.target.value as ScheduleRole,
                            })
                          }
                          className="w-24 h-8 px-2 text-xs font-medium rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[var(--color-text)]"
                        >
                          <option value="PJ">PJ</option>
                          <option value="PJL">PJL</option>
                          <option value="PENILAI">Penilai</option>
                        </select>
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
                          className="inline-flex items-center justify-center w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--color-accent)] text-[var(--color-accent-text)] hover:opacity-90 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--color-border)] space-y-2.5">
            <Input
              label="Password Bawaan (untuk akun asisten baru)"
              value={manualPassword}
              onChange={(e) => setManualPassword(e.target.value)}
              placeholder="asisten"
            />
            <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={manualResetPw}
                onChange={(e) => setManualResetPw(e.target.checked)}
              />
              Reset juga password akun asisten yang sudah ada sebelumnya
            </label>
          </div>
        </form>
      </Modal>

      {/* Preview & Confirm Import Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => {
          if (!importing) setImportModalOpen(false);
        }}
        title="Preview Import Jadwal (OFFLINE)"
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
              value={defaultPassword}
              onChange={(e) => setDefaultPassword(e.target.value)}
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
    </div>
  );
}
