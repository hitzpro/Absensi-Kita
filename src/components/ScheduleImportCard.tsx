import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { FileSpreadsheet, Plus, Trash2, Upload } from 'lucide-react';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Input } from './ui/Input';
import { Modal } from './ui/Modal';
import { useToast } from './ui/Toast';
import { apiRequest, ApiError } from '../services/api';

type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

const DAY_LABELS: Record<DayKey, string> = {
  mon: 'Senin',
  tue: 'Selasa',
  wed: 'Rabu',
  thu: 'Kamis',
  fri: 'Jumat',
  sat: 'Sabtu',
};

const DAY_KEYS: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

interface StoredScheduleSlot {
  id: number;
  memberId: number;
  memberName: string;
  username: string;
  dayKey: DayKey;
  dayLabel: string;
  shiftNumber: number;
  timeRange: string;
  labName: string;
  courseInfo: string;
  assistantName: string;
}

interface ScheduleState {
  slots: StoredScheduleSlot[];
  assistants: Array<{ memberId: number; name: string; username: string; slotCount: number; days: DayKey[] }>;
  todayDayKey: string;
  todayScheduledCount: number;
}

interface ParsedScheduleSlot {
  assistantName: string;
  normalizedKey: string;
  suggestedUsername: string;
  dayKey: DayKey;
  shiftNumber: number;
  timeRange: string;
  labName: string;
  courseInfo: string;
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
    days: DayKey[];
  }>;
  slots: ParsedScheduleSlot[];
  warnings: string[];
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
}: {
  allMembers: Array<{ id: number; name: string; code: string; isActive: boolean }>;
  onImported?: () => void;
}) {
  const { pushToast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [state, setState] = useState<ScheduleState | null>(null);
  const [activeDay, setActiveDay] = useState<DayKey>('mon');
  const [modalOpen, setModalOpen] = useState(false);

  const [uploadedFileName, setUploadedFileName] = useState('');
  const [uploadedBase64, setUploadedBase64] = useState('');
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [defaultPassword, setDefaultPassword] = useState('asisten');
  const [resetExistingPasswords, setResetExistingPasswords] = useState(false);

  // Manual slot add
  const [showAddSlot, setShowAddSlot] = useState(false);
  const [newSlotMemberId, setNewSlotMemberId] = useState('');
  const [newSlotShift, setNewSlotShift] = useState('1');
  const [newSlotLab, setNewSlotLab] = useState('LAB J322 (OFFLINE)');
  const [addingSlot, setAddingSlot] = useState(false);

  const loadSchedules = useCallback(async () => {
    try {
      const res = await apiRequest<ScheduleState>('/aslab/schedules');
      setState(res.data);
      const todayKey = res.data.todayDayKey;
      if (DAY_KEYS.includes(todayKey as DayKey)) {
        setActiveDay(todayKey as DayKey);
      }
    } catch {
      // ignore if empty
    }
  }, []);

  useEffect(() => {
    void loadSchedules();
  }, [loadSchedules]);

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
      setModalOpen(true);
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
      setModalOpen(false);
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

  const handleAddSlot = async () => {
    const mid = Number(newSlotMemberId);
    const sn = Number(newSlotShift);
    if (!mid || !sn) return;
    setAddingSlot(true);
    try {
      await apiRequest('/aslab/schedules/slot', {
        method: 'POST',
        body: {
          memberId: mid,
          dayKey: activeDay,
          shiftNumber: sn,
          labName: newSlotLab.trim() || 'LAB J322 (OFFLINE)',
        },
      });
      setShowAddSlot(false);
      setNewSlotMemberId('');
      await loadSchedules();
      pushToast({ type: 'success', title: 'Slot jadwal ditambahkan' });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menambah slot',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setAddingSlot(false);
    }
  };

  const daySlots = (state?.slots || []).filter((s) => s.dayKey === activeDay);

  return (
    <Card>
      <div className="space-y-4 text-left">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--color-text)] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[var(--color-accent)]" aria-hidden="true" />
              Jadwal Jaga Asisten (OFFLINE)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
              Import dari file Excel (otomatis memilih Sheet 2 & blok OFFLINE) atau CSV. Nama ganda otomatis digabung jadi 1 akun asisten.
            </p>
          </div>
          <div className="flex items-center gap-2">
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
              onClick={() => setShowAddSlot((v) => !v)}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Tambah Slot
            </Button>
            <Button size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Import Excel / CSV
            </Button>
          </div>
        </div>

        {/* Summary strip */}
        {state && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--color-text-muted)]">
            <span>
              Total asisten unik:{' '}
              <strong className="text-[var(--color-text)]">{state.assistants.length}</strong>
            </span>
            <span>·</span>
            <span>
              Total slot mingguan:{' '}
              <strong className="text-[var(--color-text)]">{state.slots.length}</strong>
            </span>
            <span>·</span>
            <span>
              Bertugas hari ini:{' '}
              <strong className="text-[var(--color-text)]">{state.todayScheduledCount} orang</strong>
            </span>
          </div>
        )}

        {/* Day selector */}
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

        {showAddSlot && (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--color-border)]">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-[var(--color-text-muted)]">Asisten</label>
              <select
                value={newSlotMemberId}
                onChange={(e) => setNewSlotMemberId(e.target.value)}
                className="h-9 px-2.5 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]"
              >
                <option value="">Pilih asisten...</option>
                {allMembers.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-[var(--color-text-muted)]">Shift</label>
              <select
                value={newSlotShift}
                onChange={(e) => setNewSlotShift(e.target.value)}
                className="h-9 px-2.5 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)]"
              >
                {[1, 2, 3, 4, 5].map((s) => (
                  <option key={s} value={String(s)}>
                    Shift {s}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Lab"
              value={newSlotLab}
              onChange={(e) => setNewSlotLab(e.target.value)}
              placeholder="LAB J322 (OFFLINE)"
            />
            <div className="flex items-end">
              <Button size="sm" loading={addingSlot} onClick={() => void handleAddSlot()}>
                Simpan Slot
              </Button>
            </div>
          </div>
        )}

        {/* Day slots list */}
        {daySlots.length === 0 ? (
          <p className="text-xs text-[var(--color-text-muted)] py-3">
            Belum ada jadwal OFFLINE untuk hari {DAY_LABELS[activeDay]}.
          </p>
        ) : (
          <div className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
            {daySlots.map((slot) => (
              <div key={slot.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--color-text)]">
                    Shift {slot.shiftNumber}{' '}
                    <span className="text-xs font-normal text-[var(--color-text-muted)]">
                      ({slot.timeRange})
                    </span>{' '}
                    — {slot.memberName}
                  </p>
                  <p className="text-xs text-[var(--color-text-muted)] truncate">
                    {slot.labName}
                    {slot.courseInfo ? ` · ${slot.courseInfo}` : ''}
                  </p>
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

      {/* Preview & Confirm Import Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!importing) setModalOpen(false);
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
            {/* Sheet picker for multi-sheet Excel */}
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

            {/* Block detection summary */}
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
              <Button variant="outline" size="sm" disabled={importing} onClick={() => setModalOpen(false)}>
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
    </Card>
  );
}
