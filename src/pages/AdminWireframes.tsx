import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  CalendarOff,
  CheckCircle2,
  CreditCard,
  Download,
  Flag,
  History,
  KeyRound,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Table2,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { LiveClock } from '../components/ui/LiveClock';
import { Modal, type ModalVariant } from '../components/ui/Modal';
import { Pagination } from '../components/ui/Pagination';
import { PinPad } from '../components/ui/PinPad';
import { Table } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import {
  getCurrentWeekdayKey,
  summarizeActiveDays,
  type ScheduleSopConfig,
} from '../config/scheduleSopConfig';
import { PORTAL_PROFILE_LABELS, type UserProfileType } from '../config/userPortalConfig';
import { apiDownload, apiRequest, ApiError } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import type { DataViewMode } from '../theme/themeConfig';
import type { ErrorCodeType } from './ErrorPages';

interface AttendanceRow {
  id: number;
  memberId: number;
  memberName: string;
  memberCode: string;
  date: string;
  dayDateLabel: string;
  checkInTime: string;
  checkOutTime: string;
  status: 'on_time' | 'late';
  source?: string;
  note?: string | null;
}

interface MemberRow {
  id: number;
  name: string;
  code: string;
  rfidUid: string;
  isActive: boolean;
  hasPin: boolean;
  createdAt: string;
}

interface MemberPortalAccountInfo {
  memberId: number;
  username: string;
  leaveQuota: number;
  classOrDept: string;
  advisorOrSupervisor: string;
  boundDeviceId: string;
  boundDeviceLabel: string;
  boundAt: string | null;
}

interface MemberOption {
  id: number;
  name: string;
  code: string;
  isActive: boolean;
}

interface DashboardSnapshot {
  todayDate: string;
  todayLabel: string;
  presentToday: number;
  notYetPresent: number;
  lateToday: number;
  totalActiveMembers: number;
  latestAttendanceId: number;
  latestMemberId: number;
  recent: AttendanceRow[];
}

interface OperationalSettings {
  organizationName: string;
  workStartTime: string;
  workEndTime: string;
  lateToleranceMinutes: number;
  allowMultipleShifts: boolean;
  enforceTimeWindow: boolean;
  checkInCutoffTime: string;
}

interface ReportMemberRow {
  memberId: number;
  name: string;
  code: string;
  isActive: boolean;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  manualCount: number;
  workMinutes: number;
  lastCheckIn: string;
  lastCheckOut: string;
  lastStatus: 'on_time' | 'late' | 'absent';
}

interface ReportSummary {
  period: 'daily' | 'monthly';
  targetKey: string;
  periodLabel: string;
  totals: {
    totalMembers: number;
    activeMembers: number;
    totalPresent: number;
    totalOnTime: number;
    totalLate: number;
    totalManual: number;
    totalWorkMinutes: number;
  };
  items: ReportMemberRow[];
}

interface AuditLogRow {
  id: number;
  admin_id: number | null;
  action: string;
  target: string;
  created_at: string;
}

interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function toTimeInputValue(timeLabel: string): string {
  const normalized = timeLabel.trim().replace('.', ':');
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(normalized) ? normalized : '';
}

function formatWorkDuration(totalMinutes: number): string {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return '—';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}j`;
  return `${hours}j ${mins}m`;
}

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ViewModeSwitch({
  value,
  onChange,
}: {
  value: DataViewMode;
  onChange: (next: DataViewMode) => void;
}) {
  return (
    <div
      className="inline-flex items-center gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]"
      role="group"
      aria-label="Mode tampilan data"
    >
      {(
        [
          ['table', 'Tabel', Table2],
          ['cards', 'Card', LayoutGrid],
          ['list', 'List', List],
        ] as const
      ).map(([mode, label, Icon]) => (
        <button
          key={mode}
          type="button"
          onClick={() => onChange(mode)}
          className={`inline-flex flex-row items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer whitespace-nowrap ${
            value === mode
              ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
              : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
          }`}
        >
          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}

export function DashboardWireframe() {
  const { draftTheme } = useTheme();
  const { pushToast } = useToast();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await apiRequest<DashboardSnapshot>('/dashboard');
        setSnapshot(res.data);
      } catch (err) {
        if (!silent) {
          pushToast({
            type: 'error',
            title: 'Gagal memuat dashboard',
            message: err instanceof ApiError ? err.message : undefined,
          });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    void loadDashboard(false);
    const timer = window.setInterval(() => {
      void loadDashboard(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadDashboard]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Ringkasan Hari Ini</h1>
          {snapshot?.todayLabel && (
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{snapshot.todayLabel}</p>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadDashboard(false)}>
          <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Segarkan
        </Button>
      </div>

      {draftTheme.showDashboardKpi && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <p className="text-xs text-[var(--color-text-muted)]">Hadir</p>
            <p className="mt-2 text-3xl font-bold font-mono tabular-nums">
              {snapshot ? snapshot.presentToday : '—'}
            </p>
          </Card>
          <Card>
            <p className="text-xs text-[var(--color-text-muted)]">Belum Hadir</p>
            <p className="mt-2 text-3xl font-bold font-mono tabular-nums">
              {snapshot ? snapshot.notYetPresent : '—'}
            </p>
          </Card>
          <Card>
            <p className="text-xs text-[var(--color-text-muted)]">Terlambat</p>
            <p className="mt-2 text-3xl font-bold font-mono tabular-nums">
              {snapshot ? snapshot.lateToday : '—'}
            </p>
          </Card>
        </div>
      )}

      <Card title="Absensi Terbaru">
        <Table
          rows={snapshot?.recent || []}
          rowKey={(r) => r.id}
          emptyText={loading ? 'Memuat data absensi...' : 'Belum ada data absensi.'}
          columns={[
            {
              key: 'name',
              header: 'Nama Anggota',
              render: (r) => <span className="font-medium">{r.memberName}</span>,
            },
            {
              key: 'code',
              header: 'Kode',
              render: (r) => <span className="font-mono text-xs">{r.memberCode}</span>,
            },
            { key: 'date', header: 'Hari & Tanggal', render: (r) => r.dayDateLabel },
            { key: 'in', header: 'Jam Masuk', align: 'right', render: (r) => r.checkInTime },
            { key: 'out', header: 'Jam Pulang', align: 'right', render: (r) => r.checkOutTime },
            {
              key: 'status',
              header: 'Status',
              render: (r) =>
                r.status === 'on_time' ? (
                  <Badge variant="success" label="Tepat waktu" />
                ) : (
                  <Badge variant="warning" label="Terlambat" />
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}

function formatAttendanceSource(source?: string): string {
  if (source === 'manual') return 'Manual';
  if (source === 'rfid') return 'Tap RFID';
  if (source === 'qr') return 'Scan QR';
  return 'Kiosk PIN';
}

export function MembersWireframe({
  portalProfileType = 'employee',
}: {
  portalProfileType?: UserProfileType;
}) {
  const { pushToast } = useToast();
  const { draftTheme, updateActiveDataView } = useTheme();

  const [rows, setRows] = useState<MemberRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newRfidUid, setNewRfidUid] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [pinTarget, setPinTarget] = useState<MemberRow | null>(null);
  const [resetPinValue, setResetPinValue] = useState('');
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Merged 2-tab Edit Modal state: Tab 1 = Data Diri, Tab 2 = Data [Karyawan/Siswa/Mahasiswa]
  const [editTarget, setEditTarget] = useState<MemberRow | null>(null);
  const [editTab, setEditTab] = useState<'profile' | 'context'>('profile');
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editPin, setEditPin] = useState('');
  const [editRfidUid, setEditRfidUid] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editLeaveQuota, setEditLeaveQuota] = useState('12');
  const [editClassDept, setEditClassDept] = useState('');
  const [editAdvisor, setEditAdvisor] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [resettingDevice, setResettingDevice] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<MemberRow | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const [accountMap, setAccountMap] = useState<Record<number, MemberPortalAccountInfo>>({});

  const viewMode = draftTheme.dataViews.members;
  const contextLabel = PORTAL_PROFILE_LABELS[portalProfileType];

  const loadMembers = useCallback(
    async (targetPage: number, query: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
        });
        if (query.trim()) params.set('search', query.trim());
        const [res, accountsRes] = await Promise.all([
          apiRequest<PaginatedResponse<MemberRow>>(`/members?${params.toString()}`),
          apiRequest<{ accounts: Record<number, MemberPortalAccountInfo> }>('/members/accounts'),
        ]);
        setRows(res.data.items);
        setTotal(res.data.total);
        setPage(res.data.page);
        setAccountMap(accountsRes.data.accounts || {});
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal memuat anggota',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadMembers(page, search);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadMembers, page, search]);

  const handleCreateMember = async () => {
    setAddError(null);
    if (newName.trim().length < 2 || newCode.trim().length < 2 || !/^\d{4}$/.test(newPin.trim())) {
      setAddError('Nama (min. 2 huruf), kode/nomor induk, dan PIN 4 digit angka wajib diisi.');
      return;
    }

    setAddSubmitting(true);
    try {
      await apiRequest('/members', {
        method: 'POST',
        body: {
          name: newName.trim(),
          code: newCode.trim(),
          pin: newPin.trim(),
          rfidUid: newRfidUid.trim() || undefined,
        },
      });
      pushToast({
        type: 'success',
        title: 'Anggota ditambahkan',
        message: `${newName.trim()} (${newCode.trim()}) siap absen menggunakan PIN / RFID.`,
      });
      setAddModalOpen(false);
      setNewName('');
      setNewCode('');
      setNewPin('');
      setNewRfidUid('');
      setPage(1);
      await loadMembers(1, search);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menambah anggota.';
      setAddError(msg);
      pushToast({ type: 'error', title: 'Gagal menyimpan anggota', message: msg });
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleResetPin = async () => {
    if (!pinTarget) return;
    setPinError(null);
    if (!/^\d{4}$/.test(resetPinValue.trim())) {
      setPinError('PIN baru harus 4 digit angka.');
      return;
    }

    setPinSubmitting(true);
    try {
      await apiRequest(`/members/${pinTarget.id}/pin`, {
        method: 'PATCH',
        body: { pin: resetPinValue.trim() },
      });
      pushToast({
        type: 'success',
        title: 'PIN diperbarui',
        message: `PIN baru untuk ${pinTarget.name} sudah aktif.`,
      });
      setPinTarget(null);
      setResetPinValue('');
      await loadMembers(page, search);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengatur ulang PIN.';
      setPinError(msg);
      pushToast({ type: 'error', title: 'Gagal memperbarui PIN', message: msg });
    } finally {
      setPinSubmitting(false);
    }
  };

  const handleToggleStatus = async (member: MemberRow) => {
    try {
      await apiRequest(`/members/${member.id}/status`, {
        method: 'PATCH',
        body: { isActive: !member.isActive },
      });
      pushToast({
        type: 'success',
        title: member.isActive ? `${member.name} dinonaktifkan` : `${member.name} diaktifkan`,
      });
      await loadMembers(page, search);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengubah status',
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const openEditModal = (m: MemberRow) => {
    const existing = accountMap[m.id];
    setEditTarget(m);
    setEditTab('profile');
    setEditName(m.name);
    setEditCode(m.code);
    setEditPin('');
    setEditRfidUid(m.rfidUid || '');
    setEditUsername(existing?.username || m.code.toLowerCase().replace(/[^a-z0-9._-]/g, ''));
    setEditPassword('');
    setEditLeaveQuota(String(existing?.leaveQuota ?? 12));
    setEditClassDept(existing?.classOrDept || '');
    setEditAdvisor(existing?.advisorOrSupervisor || '');
    setEditError(null);
  };

  const handleSaveEditModal = async () => {
    if (!editTarget) return;
    setEditError(null);

    if (editTab === 'profile') {
      if (editName.trim().length < 2 || editCode.trim().length < 2) {
        setEditError('Nama (min. 2 huruf) dan kode/nomor induk wajib diisi.');
        return;
      }
      if (editPin.trim() && !/^\d{4}$/.test(editPin.trim())) {
        setEditError('PIN baru harus 4 digit angka.');
        return;
      }

      setEditSubmitting(true);
      try {
        await apiRequest(`/members/${editTarget.id}`, {
          method: 'PATCH',
          body: {
            name: editName.trim(),
            code: editCode.trim(),
            pin: editPin.trim() || undefined,
            rfidUid: editRfidUid.trim(),
          },
        });
        pushToast({
          type: 'success',
          title: 'Data diri diperbarui',
          message: `${editName.trim()} (${editCode.trim()}) berhasil disimpan.`,
        });
        setEditTarget(null);
        await loadMembers(page, search);
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Gagal memperbarui data diri.';
        setEditError(msg);
        pushToast({ type: 'error', title: 'Gagal menyimpan data', message: msg });
      } finally {
        setEditSubmitting(false);
      }
      return;
    }

    // Tab 2: Data [Karyawan / Siswa / Mahasiswa]
    const hasExistingAccount = Boolean(accountMap[editTarget.id]);
    if (!/^[a-zA-Z0-9._-]{3,48}$/.test(editUsername.trim())) {
      setEditError('Username portal harus 3–48 karakter (huruf, angka, titik, strip).');
      return;
    }
    if (!hasExistingAccount && editPassword.length < 6) {
      setEditError('Password awal minimal 6 karakter wajib diisi untuk akun baru.');
      return;
    }
    if (editPassword && editPassword.length < 6) {
      setEditError('Password baru minimal 6 karakter.');
      return;
    }

    setEditSubmitting(true);
    try {
      await apiRequest(`/members/${editTarget.id}/account`, {
        method: 'PUT',
        body: {
          username: editUsername.trim(),
          password: editPassword || undefined,
          leaveQuota: Number(editLeaveQuota) || 12,
          classOrDept: editClassDept.trim(),
          advisorOrSupervisor: editAdvisor.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: `Data ${contextLabel} disimpan`,
        message: `${editTarget.name} kini terhubung dengan akun "${editUsername.trim()}".`,
      });
      setEditTarget(null);
      await loadMembers(page, search);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : `Gagal menyimpan data ${contextLabel}.`;
      setEditError(msg);
      pushToast({ type: 'error', title: 'Gagal menyimpan data', message: msg });
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleResetDeviceLock = async () => {
    if (!editTarget) return;
    setResettingDevice(true);
    try {
      await apiRequest(`/members/${editTarget.id}/reset-device`, { method: 'POST' });
      pushToast({
        type: 'success',
        title: 'Kunci perangkat direset',
        message: `${editTarget.name} dapat login dari perangkat baru sekarang.`,
      });
      await loadMembers(page, search);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mereset perangkat',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setResettingDevice(false);
    }
  };

  const handleDeleteMember = async () => {
    if (!deleteTarget) return;
    setDeleteSubmitting(true);
    try {
      await apiRequest(`/members/${deleteTarget.id}`, { method: 'DELETE' });
      pushToast({
        type: 'success',
        title: 'Anggota dihapus',
        message: `${deleteTarget.name} (${deleteTarget.code}) telah dihapus.`,
      });
      setDeleteTarget(null);
      await loadMembers(page, search);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus anggota',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeleteSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Anggota</h1>
        <Button
          onClick={() => {
            setAddError(null);
            setAddModalOpen(true);
          }}
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          Tambah Anggota
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
          <div className="w-full sm:max-w-xs">
            <Input
              label="Cari Anggota"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Nama atau kode..."
            />
          </div>
          <ViewModeSwitch
            value={viewMode}
            onChange={(m) => updateActiveDataView('members', m)}
          />
        </div>

        {viewMode === 'table' && (
          <Table
            rows={rows}
            rowKey={(r) => r.id}
            emptyText={loading ? 'Memuat daftar anggota...' : 'Tidak ada anggota ditemukan.'}
            columns={[
              { key: 'name', header: 'Nama', render: (r) => <span className="font-medium">{r.name}</span> },
              {
                key: 'code',
                header: 'Nomor Induk',
                render: (r) => <span className="font-mono text-xs">{r.code}</span>,
              },
              {
                key: 'method',
                header: 'Kredensial',
                render: (r) => {
                  const acc = accountMap[r.id];
                  return (
                    <div className="text-xs space-y-0.5">
                      <span>
                        {r.hasPin ? 'PIN 4 Digit' : 'Belum diatur'}
                        {r.rfidUid ? ` · RFID ${r.rfidUid}` : ''}
                      </span>
                      {acc && (
                        <span className="block font-mono text-[var(--color-text-subtle)]">
                          Portal: {acc.username}
                          {acc.boundDeviceId ? ' · Terkunci' : ''}
                        </span>
                      )}
                    </div>
                  );
                },
              },
              {
                key: 'active',
                header: 'Status',
                render: (r) =>
                  r.isActive ? (
                    <Badge variant="success" label="Aktif" />
                  ) : (
                    <Badge variant="neutral" label="Nonaktif" />
                  ),
              },
              {
                key: 'actions',
                header: 'Aksi',
                align: 'right',
                render: (r) => (
                  <div className="inline-flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openEditModal(r)}>
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setPinTarget(r);
                        setResetPinValue('');
                        setPinError(null);
                      }}
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      PIN
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void handleToggleStatus(r)}
                    >
                      {r.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus ${r.name}`}
                      onClick={() => setDeleteTarget(r)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}

        {viewMode === 'cards' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-left">
            {rows.map((m) => (
              <div
                key={m.id}
                className="p-4 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{m.name}</p>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)]">{m.code}</p>
                  </div>
                  {m.isActive ? (
                    <Badge variant="success" label="Aktif" />
                  ) : (
                    <Badge variant="neutral" label="Nonaktif" />
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--color-border)] text-xs">
                  <span className="text-[var(--color-text-muted)]">
                    {m.hasPin ? 'PIN' : 'Tanpa PIN'}
                    {m.rfidUid ? ` · ${m.rfidUid}` : ''}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openEditModal(m)}>
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setPinTarget(m);
                        setResetPinValue('');
                        setPinError(null);
                      }}
                    >
                      PIN
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void handleToggleStatus(m)}
                    >
                      {m.isActive ? 'Nonaktif' : 'Aktif'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus ${m.name}`}
                      onClick={() => setDeleteTarget(m)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)]" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] text-left">
            {rows.map((m) => (
              <div
                key={m.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--color-surface)]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-sm font-medium">{m.name}</span>
                  <span className="text-xs font-mono text-[var(--color-text-subtle)]">
                    · {m.code} {m.rfidUid ? `· ${m.rfidUid}` : ''}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {m.isActive ? (
                    <Badge variant="success" label="Aktif" />
                  ) : (
                    <Badge variant="neutral" label="Nonaktif" />
                  )}
                  <Button variant="ghost" size="sm" onClick={() => openEditModal(m)}>
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setPinTarget(m);
                      setResetPinValue('');
                      setPinError(null);
                    }}
                  >
                    Atur PIN
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleToggleStatus(m)}
                  >
                    {m.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Hapus ${m.name}`}
                    onClick={() => setDeleteTarget(m)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)]" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
      </Card>

      {/* Add Member Modal */}
      <Modal
        open={addModalOpen}
        variant="info"
        onClose={() => setAddModalOpen(false)}
        title="Tambah Anggota"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setAddModalOpen(false)}>
              Batal
            </Button>
            <Button size="sm" loading={addSubmitting} onClick={() => void handleCreateMember()}>
              Simpan
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nama Lengkap"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Budi Santoso"
          />
          <Input
            label="Nomor Induk / Kode"
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            placeholder="EMP-015"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="PIN Awal (4 Digit)"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="4 digit angka"
              maxLength={4}
            />
            <Input
              label="UID Kartu RFID (Opsional)"
              value={newRfidUid}
              onChange={(e) => setNewRfidUid(e.target.value.toUpperCase())}
              placeholder="Contoh: RFID-015"
              error={addError || undefined}
            />
          </div>
        </div>
      </Modal>

      {/* Merged 2-Tab Edit Member Modal */}
      <Modal
        open={editTarget !== null}
        variant="info"
        onClose={() => setEditTarget(null)}
        title={`Edit Anggota · ${editTarget?.name || ''}`}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditTarget(null)}>
              Batal
            </Button>
            <Button size="sm" loading={editSubmitting} onClick={() => void handleSaveEditModal()}>
              {editTab === 'profile' ? 'Simpan Data Diri' : `Simpan Data ${contextLabel}`}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-left">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
            <button
              type="button"
              onClick={() => {
                setEditTab('profile');
                setEditError(null);
              }}
              className={`py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                editTab === 'profile'
                  ? 'bg-[var(--color-bg)] text-[var(--color-text)] font-semibold shadow-sm'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              Data Diri
            </button>
            <button
              type="button"
              onClick={() => {
                setEditTab('context');
                setEditError(null);
              }}
              className={`py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                editTab === 'context'
                  ? 'bg-[var(--color-bg)] text-[var(--color-text)] font-semibold shadow-sm'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              Data {contextLabel}
            </button>
          </div>

          {editTab === 'profile' ? (
            <div className="space-y-3">
              <Input
                label="Nama Lengkap"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
              <Input
                label="Nomor Induk / Kode"
                value={editCode}
                onChange={(e) => setEditCode(e.target.value)}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="PIN Baru (Opsional)"
                  value={editPin}
                  onChange={(e) => setEditPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Kosongkan jika tetap"
                  maxLength={4}
                />
                <Input
                  label="UID Kartu RFID"
                  value={editRfidUid}
                  onChange={(e) => setEditRfidUid(e.target.value.toUpperCase())}
                  placeholder="Contoh: RFID-001"
                  error={editError || undefined}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <Input
                label="Username Portal"
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                placeholder="Contoh: user1 atau emp-001"
              />
              <Input
                label={
                  editTarget && accountMap[editTarget.id]
                    ? 'Password Baru (Opsional, min. 6 karakter)'
                    : 'Password Awal (Min. 6 karakter)'
                }
                type="password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="••••••"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={portalProfileType === 'employee' ? 'Sisa Jatah Cuti (Hari)' : 'Kuota Izin (Hari)'}
                  type="number"
                  min={0}
                  max={60}
                  value={editLeaveQuota}
                  onChange={(e) => setEditLeaveQuota(e.target.value)}
                />
                <Input
                  label={
                    portalProfileType === 'student'
                      ? 'Kelas'
                      : portalProfileType === 'university'
                        ? 'Program Studi'
                        : 'Divisi / Departemen'
                  }
                  value={editClassDept}
                  onChange={(e) => setEditClassDept(e.target.value)}
                  placeholder="Contoh: Operasional / XII IPA 2"
                />
              </div>
              <Input
                label={
                  portalProfileType === 'student'
                    ? 'Wali Kelas'
                    : portalProfileType === 'university'
                      ? 'Dosen Pembimbing Akademik'
                      : 'Atasan Langsung'
                }
                value={editAdvisor}
                onChange={(e) => setEditAdvisor(e.target.value)}
                placeholder="Nama penanggung jawab"
                error={editError || undefined}
              />

              {editTarget && (
                <div className="p-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Smartphone className="w-4 h-4 text-[var(--color-text-muted)] shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-medium text-[var(--color-text)]">
                        {accountMap[editTarget.id]?.boundDeviceId
                          ? `Terkunci: ${accountMap[editTarget.id].boundDeviceLabel || 'Perangkat Terdaftar'}`
                          : 'Belum terkunci di perangkat mana pun'}
                      </p>
                      {accountMap[editTarget.id]?.boundDeviceId && (
                        <p className="font-mono text-[11px] text-[var(--color-text-subtle)]">
                          ID: {accountMap[editTarget.id].boundDeviceId.slice(0, 14)}...
                        </p>
                      )}
                    </div>
                  </div>
                  {accountMap[editTarget.id]?.boundDeviceId && (
                    <Button
                      variant="outline"
                      size="sm"
                      loading={resettingDevice}
                      onClick={() => void handleResetDeviceLock()}
                    >
                      Reset Kunci Perangkat
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Reset PIN Modal */}
      <Modal
        open={pinTarget !== null}
        variant="info"
        onClose={() => setPinTarget(null)}
        title={`Atur PIN · ${pinTarget?.name || ''}`}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setPinTarget(null)}>
              Batal
            </Button>
            <Button size="sm" loading={pinSubmitting} onClick={() => void handleResetPin()}>
              Simpan PIN
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="PIN Baru (4 Digit)"
            value={resetPinValue}
            onChange={(e) => setResetPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="Contoh: 5678"
            maxLength={4}
            error={pinError || undefined}
          />
        </div>
      </Modal>

      {/* Delete Member Confirmation Modal */}
      <Modal
        open={deleteTarget !== null}
        variant="warning"
        onClose={() => setDeleteTarget(null)}
        title="Hapus Anggota"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteSubmitting}
              onClick={() => void handleDeleteMember()}
            >
              Ya, Hapus
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Hapus <strong className="text-[var(--color-text)]">{deleteTarget?.name}</strong> (
          <span className="font-mono">{deleteTarget?.code}</span>)? Seluruh riwayat absensi, kartu RFID,
          dan PIN anggota ini juga akan ikut terhapus.
        </p>
      </Modal>
    </div>
  );
}

export function LogsWireframe() {
  const { pushToast } = useToast();
  const { draftTheme, updateActiveDataView } = useTheme();
  const [statusFilter, setStatusFilter] = useState<'all' | 'on_time' | 'late'>('all');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Manual attendance creation modal
  const [manualOpen, setManualOpen] = useState(false);
  const [memberOptions, setMemberOptions] = useState<MemberOption[]>([]);
  const [manualMemberId, setManualMemberId] = useState('');
  const [manualDate, setManualDate] = useState(() => getTodayIsoLocal());
  const [manualCheckIn, setManualCheckIn] = useState('08:00');
  const [manualCheckOut, setManualCheckOut] = useState('');
  const [manualStatus, setManualStatus] = useState<'on_time' | 'late'>('on_time');
  const [manualNote, setManualNote] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSubmitting, setManualSubmitting] = useState(false);

  // Row correction modal
  const [editRow, setEditRow] = useState<AttendanceRow | null>(null);
  const [corrCheckIn, setCorrCheckIn] = useState('08:00');
  const [corrCheckOut, setCorrCheckOut] = useState('');
  const [corrStatus, setCorrStatus] = useState<'on_time' | 'late'>('on_time');
  const [corrNote, setCorrNote] = useState('');
  const [corrError, setCorrError] = useState<string | null>(null);
  const [corrSubmitting, setCorrSubmitting] = useState(false);

  // Delete attendance modal
  const [deleteRow, setDeleteRow] = useState<AttendanceRow | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const viewMode = draftTheme.dataViews.logs;

  const loadLogs = useCallback(
    async (targetPage: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
          status: statusFilter,
        });
        if (search.trim()) params.set('search', search.trim());
        if (dateFilter) params.set('date', dateFilter);

        const res = await apiRequest<PaginatedResponse<AttendanceRow>>(
          `/attendances?${params.toString()}`
        );
        setRows(res.data.items);
        setTotal(res.data.total);
        setPage(res.data.page);
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal memuat riwayat',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setLoading(false);
      }
    },
    [dateFilter, pushToast, search, statusFilter]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogs(page);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadLogs, page]);

  const openManualCreate = async () => {
    setManualError(null);
    setManualDate(getTodayIsoLocal());
    setManualCheckIn('08:00');
    setManualCheckOut('');
    setManualStatus('on_time');
    setManualNote('');
    setManualOpen(true);

    try {
      const res = await apiRequest<{ items: MemberOption[] }>('/members/options');
      setMemberOptions(res.data.items);
      if (!manualMemberId && res.data.items.length > 0) {
        setManualMemberId(String(res.data.items[0].id));
      }
    } catch {
      // Keep existing options if failed
    }
  };

  const handleCreateManual = async () => {
    setManualError(null);
    if (!manualMemberId || !manualDate || !manualCheckIn || manualNote.trim().length < 3) {
      setManualError('Anggota, tanggal, jam masuk, dan alasan koreksi (min. 3 huruf) wajib diisi.');
      return;
    }

    setManualSubmitting(true);
    try {
      await apiRequest('/attendances/manual', {
        method: 'POST',
        body: {
          memberId: Number(manualMemberId),
          date: manualDate,
          checkInTime: manualCheckIn,
          checkOutTime: manualCheckOut || undefined,
          status: manualStatus,
          note: manualNote.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: 'Absensi manual dicatat',
      });
      setManualOpen(false);
      setPage(1);
      await loadLogs(1);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mencatat absensi manual.';
      setManualError(msg);
      pushToast({ type: 'error', title: 'Gagal menyimpan koreksi', message: msg });
    } finally {
      setManualSubmitting(false);
    }
  };

  const openRowCorrection = (row: AttendanceRow) => {
    setEditRow(row);
    setCorrCheckIn(toTimeInputValue(row.checkInTime) || '08:00');
    setCorrCheckOut(toTimeInputValue(row.checkOutTime));
    setCorrStatus(row.status);
    setCorrNote(row.note || '');
    setCorrError(null);
  };

  const handleSaveCorrection = async () => {
    if (!editRow) return;
    setCorrError(null);
    if (!corrCheckIn || corrNote.trim().length < 3) {
      setCorrError('Jam masuk dan alasan koreksi (min. 3 huruf) wajib diisi.');
      return;
    }

    setCorrSubmitting(true);
    try {
      await apiRequest(`/attendances/${editRow.id}`, {
        method: 'PATCH',
        body: {
          checkInTime: corrCheckIn,
          checkOutTime: corrCheckOut || undefined,
          status: corrStatus,
          note: corrNote.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: 'Koreksi absensi disimpan',
        message: `${editRow.memberName} · ${editRow.dayDateLabel}`,
      });
      setEditRow(null);
      await loadLogs(page);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan koreksi.';
      setCorrError(msg);
      pushToast({ type: 'error', title: 'Gagal menyimpan koreksi', message: msg });
    } finally {
      setCorrSubmitting(false);
    }
  };

  const handleDeleteAttendance = async () => {
    if (!deleteRow) return;
    setDeleteSubmitting(true);
    try {
      await apiRequest(`/attendances/${deleteRow.id}`, { method: 'DELETE' });
      pushToast({
        type: 'success',
        title: 'Catatan absensi dihapus',
        message: `${deleteRow.memberName} · ${deleteRow.dayDateLabel}`,
      });
      setDeleteRow(null);
      await loadLogs(page);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus catatan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeleteSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Riwayat Absensi</h1>

        <Button variant="primary" size="sm" onClick={() => void openManualCreate()}>
          <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
          Tambah Koreksi Manual
        </Button>
      </div>

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-4 mb-5">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-52">
              <Input
                label="Cari Anggota"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Nama / kode..."
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                Hari & Tanggal
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => {
                    setDateFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-10 px-3 text-xs bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
                />
                {dateFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDateFilter('');
                      setPage(1);
                    }}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
              {(
                [
                  ['all', 'Semua'],
                  ['on_time', 'Tepat Waktu'],
                  ['late', 'Terlambat'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(key);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === key
                      ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <ViewModeSwitch
            value={viewMode}
            onChange={(m) => updateActiveDataView('logs', m)}
          />
        </div>

        {viewMode === 'table' && (
          <Table
            rows={rows}
            rowKey={(r) => r.id}
            emptyText={loading ? 'Memuat riwayat absensi...' : 'Belum ada riwayat absensi.'}
            columns={[
              {
                key: 'name',
                header: 'Nama',
                render: (r) => (
                  <div>
                    <p className="font-medium">{r.memberName}</p>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      {r.memberCode} · {formatAttendanceSource(r.source)}
                      {r.note ? ` · ${r.note}` : ''}
                    </p>
                  </div>
                ),
              },
              { key: 'date', header: 'Hari & Tanggal', render: (r) => r.dayDateLabel },
              { key: 'in', header: 'Masuk', align: 'right', render: (r) => r.checkInTime },
              { key: 'out', header: 'Pulang', align: 'right', render: (r) => r.checkOutTime },
              {
                key: 'status',
                header: 'Status',
                render: (r) =>
                  r.status === 'on_time' ? (
                    <Badge variant="success" label="Tepat waktu" />
                  ) : (
                    <Badge variant="warning" label="Terlambat" />
                  ),
              },
              {
                key: 'actions',
                header: 'Aksi',
                align: 'right',
                render: (r) => (
                  <div className="inline-flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openRowCorrection(r)}>
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Koreksi
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Hapus riwayat ${r.memberName}`}
                      onClick={() => setDeleteRow(r)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}

        {viewMode === 'cards' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-left">
            {rows.map((r) => (
              <div
                key={r.id}
                className="p-4 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{r.memberName}</p>
                    <p className="text-xs text-[var(--color-text-subtle)]">
                      {r.memberCode} · {r.dayDateLabel} · {r.source === 'manual' ? 'Manual' : 'Kiosk'}
                    </p>
                  </div>
                  {r.status === 'on_time' ? (
                    <Badge variant="success" label="Tepat waktu" />
                  ) : (
                    <Badge variant="warning" label="Terlambat" />
                  )}
                </div>
                {r.note && (
                  <p className="text-xs text-[var(--color-text-muted)]">Catatan: {r.note}</p>
                )}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--color-border)] text-xs">
                  <div>
                    <span className="text-[var(--color-text-subtle)] block">Masuk</span>
                    <span className="font-mono font-semibold tabular-nums">{r.checkInTime}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-text-subtle)] block">Pulang</span>
                    <span className="font-mono font-semibold tabular-nums">{r.checkOutTime}</span>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1 pt-2 border-t border-[var(--color-border)]">
                  <Button variant="ghost" size="sm" onClick={() => openRowCorrection(r)}>
                    Koreksi
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Hapus riwayat ${r.memberName}`}
                    onClick={() => setDeleteRow(r)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)]" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] text-left">
            {rows.map((r) => (
              <div
                key={r.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--color-surface)]"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{r.memberName}</p>
                  <p className="text-xs font-mono tabular-nums text-[var(--color-text-subtle)]">
                    {r.dayDateLabel} · Masuk {r.checkInTime} · Pulang {r.checkOutTime} ·{' '}
                    {r.source === 'manual' ? 'Manual' : 'Kiosk'}
                  </p>
                  {r.note && (
                    <p className="text-xs text-[var(--color-text-muted)]">{r.note}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {r.status === 'on_time' ? (
                    <Badge variant="success" label="Tepat waktu" />
                  ) : (
                    <Badge variant="warning" label="Terlambat" />
                  )}
                  <Button variant="ghost" size="sm" onClick={() => openRowCorrection(r)}>
                    Koreksi
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Hapus riwayat ${r.memberName}`}
                    onClick={() => setDeleteRow(r)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)]" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
      </Card>

      {/* Create Manual Attendance Modal */}
      <Modal
        open={manualOpen}
        variant="info"
        onClose={() => setManualOpen(false)}
        title="Tambah Absensi Manual"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setManualOpen(false)}>
              Batal
            </Button>
            <Button size="sm" loading={manualSubmitting} onClick={() => void handleCreateManual()}>
              Simpan Absensi
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-left">
          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
              Anggota
            </label>
            <select
              value={manualMemberId}
              onChange={(e) => setManualMemberId(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
            >
              {memberOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name} ({opt.code}){opt.isActive ? '' : ' — Nonaktif'}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Tanggal"
              type="date"
              value={manualDate}
              onChange={(e) => setManualDate(e.target.value)}
            />
            <div>
              <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                Status
              </label>
              <select
                value={manualStatus}
                onChange={(e) => setManualStatus(e.target.value as 'on_time' | 'late')}
                className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
              >
                <option value="on_time">Tepat Waktu</option>
                <option value="late">Terlambat</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Jam Masuk"
              type="time"
              value={manualCheckIn}
              onChange={(e) => setManualCheckIn(e.target.value)}
            />
            <Input
              label="Jam Pulang (Opsional)"
              type="time"
              value={manualCheckOut}
              onChange={(e) => setManualCheckOut(e.target.value)}
            />
          </div>
          <Input
            label="Catatan Koreksi"
            value={manualNote}
            onChange={(e) => setManualNote(e.target.value)}
            placeholder="Contoh: Lupa tap PIN pagi, dikonfirmasi atasan"
            error={manualError || undefined}
          />
        </div>
      </Modal>

      {/* Edit Attendance Correction Modal */}
      <Modal
        open={editRow !== null}
        variant="info"
        onClose={() => setEditRow(null)}
        title={`Koreksi Absensi · ${editRow?.memberName || ''}`}
        description={editRow ? `${editRow.memberCode} · ${editRow.dayDateLabel}` : undefined}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditRow(null)}>
              Batal
            </Button>
            <Button size="sm" loading={corrSubmitting} onClick={() => void handleSaveCorrection()}>
              Simpan Koreksi
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-left">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Jam Masuk"
              type="time"
              value={corrCheckIn}
              onChange={(e) => setCorrCheckIn(e.target.value)}
            />
            <Input
              label="Jam Pulang"
              type="time"
              value={corrCheckOut}
              onChange={(e) => setCorrCheckOut(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
              Status Kehadiran
            </label>
            <select
              value={corrStatus}
              onChange={(e) => setCorrStatus(e.target.value as 'on_time' | 'late')}
              className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
            >
              <option value="on_time">Tepat Waktu</option>
              <option value="late">Terlambat</option>
            </select>
          </div>
          <Input
            label="Alasan Koreksi"
            value={corrNote}
            onChange={(e) => setCorrNote(e.target.value)}
            placeholder="Contoh: Lupa absen pulang"
            error={corrError || undefined}
          />
        </div>
      </Modal>

      {/* Delete Attendance Confirmation Modal */}
      <Modal
        open={deleteRow !== null}
        variant="warning"
        onClose={() => setDeleteRow(null)}
        title="Hapus Catatan Absensi"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteRow(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteSubmitting}
              onClick={() => void handleDeleteAttendance()}
            >
              Ya, Hapus
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Hapus catatan absensi <strong className="text-[var(--color-text)]">{deleteRow?.memberName}</strong> pada{' '}
          {deleteRow?.dayDateLabel}? Tindakan ini dicatat dalam log audit.
        </p>
      </Modal>
    </div>
  );
}

export function ReportsWireframe() {
  const { pushToast } = useToast();
  const { draftTheme, updateActiveDataView } = useTheme();
  const [period, setPeriod] = useState<'daily' | 'monthly'>('daily');
  const [dateFilter, setDateFilter] = useState(() => getTodayIsoLocal());
  const [monthFilter, setMonthFilter] = useState(() => getTodayIsoLocal().slice(0, 7));
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [exportingFormat, setExportingFormat] = useState<'csv' | 'xlsx' | null>(null);

  const viewMode = draftTheme.dataViews.reports;

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ period });
      if (period === 'daily') params.set('date', dateFilter);
      else params.set('month', monthFilter);
      const res = await apiRequest<ReportSummary>(`/reports?${params.toString()}`);
      setReport(res.data);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memuat rekap',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  }, [dateFilter, monthFilter, period, pushToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleDownloadExport = async (format: 'csv' | 'xlsx') => {
    setExportingFormat(format);
    try {
      const params = new URLSearchParams({ format, period });
      if (period === 'daily') params.set('date', dateFilter);
      else params.set('month', monthFilter);
      const key = period === 'daily' ? dateFilter : monthFilter;
      const filename = await apiDownload(
        `/reports/export?${params.toString()}`,
        `rekap-absensi-${period}-${key}.${format}`,
        'admin'
      );
      pushToast({
        type: 'success',
        title: `Ekspor ${format.toUpperCase()} selesai`,
        message: filename,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: `Gagal mengekspor ${format.toUpperCase()}`,
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const rows = report?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Rekap & Ekspor</h1>
          {report && (
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{report.periodLabel}</p>
          )}
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={exportingFormat === 'csv'}
            onClick={() => void handleDownloadExport('csv')}
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            loading={exportingFormat === 'xlsx'}
            onClick={() => void handleDownloadExport('xlsx')}
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            XLSX
          </Button>
          <Button variant="primary" size="sm" onClick={handlePrintPdf}>
            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
            Cetak / PDF
          </Button>
        </div>
      </div>

      {report && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <Card>
            <p className="text-xs font-medium text-[var(--color-text-muted)]">Anggota Aktif</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums">
              {report.totals.activeMembers}
            </p>
          </Card>
          <Card>
            <p className="text-xs font-medium text-[var(--color-text-muted)]">Total Hadir</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--color-success)]">
              {report.totals.totalPresent}
            </p>
          </Card>
          <Card>
            <p className="text-xs font-medium text-[var(--color-text-muted)]">Tepat Waktu</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums">
              {report.totals.totalOnTime}
            </p>
          </Card>
          <Card>
            <p className="text-xs font-medium text-[var(--color-text-muted)]">Terlambat</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-[var(--color-warning)]">
              {report.totals.totalLate}
            </p>
          </Card>
          <Card>
            <p className="text-xs font-medium text-[var(--color-text-muted)]">Durasi Kerja</p>
            <p className="mt-2 text-2xl font-bold font-mono tabular-nums">
              {formatWorkDuration(report.totals.totalWorkMinutes)}
            </p>
          </Card>
        </div>
      )}

      <Card>
        <div className="no-print flex flex-wrap items-center justify-between gap-4 mb-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
              <button
                type="button"
                onClick={() => setPeriod('daily')}
                className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] cursor-pointer ${
                  period === 'daily'
                    ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                Harian
              </button>
              <button
                type="button"
                onClick={() => setPeriod('monthly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] cursor-pointer ${
                  period === 'monthly'
                    ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                Bulanan
              </button>
            </div>

            {period === 'daily' ? (
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter tanggal rekap"
                className="h-9 px-3 text-xs bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
              />
            ) : (
              <input
                type="month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                aria-label="Filter bulan rekap"
                className="h-9 px-3 text-xs bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
              />
            )}
          </div>

          <ViewModeSwitch
            value={viewMode}
            onChange={(m) => updateActiveDataView('reports', m)}
          />
        </div>

        {viewMode === 'table' && (
          <Table
            rows={rows}
            rowKey={(r) => r.memberId}
            emptyText={loading ? 'Memuat rekap absensi...' : 'Belum ada data anggota.'}
            columns={[
              {
                key: 'name',
                header: 'Anggota',
                render: (r) => (
                  <div>
                    <p className="font-medium">{r.name}</p>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)]">{r.code}</p>
                  </div>
                ),
              },
              ...(period === 'daily'
                ? [
                    {
                      key: 'in',
                      header: 'Masuk',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => r.lastCheckIn,
                    },
                    {
                      key: 'out',
                      header: 'Pulang',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => r.lastCheckOut,
                    },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (r: ReportMemberRow) =>
                        r.lastStatus === 'on_time' ? (
                          <Badge variant="success" label="Tepat waktu" />
                        ) : r.lastStatus === 'late' ? (
                          <Badge variant="warning" label="Terlambat" />
                        ) : (
                          <Badge variant="neutral" label="Belum hadir" />
                        ),
                    },
                  ]
                : [
                    {
                      key: 'hadir',
                      header: 'Hadir (Hari)',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => String(r.presentDays),
                    },
                    {
                      key: 'on_time',
                      header: 'Tepat Waktu',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => String(r.onTimeDays),
                    },
                    {
                      key: 'telat',
                      header: 'Terlambat',
                      align: 'right' as const,
                      render: (r: ReportMemberRow) => String(r.lateDays),
                    },
                  ]),
              {
                key: 'duration',
                header: 'Durasi Kerja',
                align: 'right',
                render: (r) => formatWorkDuration(r.workMinutes),
              },
            ]}
          />
        )}

        {viewMode === 'cards' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-left">
            {rows.map((r) => (
              <div
                key={r.memberId}
                className="p-4 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{r.name}</p>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)]">{r.code}</p>
                  </div>
                  {period === 'daily' && (
                    <Badge
                      variant={
                        r.lastStatus === 'on_time'
                          ? 'success'
                          : r.lastStatus === 'late'
                            ? 'warning'
                            : 'neutral'
                      }
                      label={
                        r.lastStatus === 'on_time'
                          ? 'Tepat waktu'
                          : r.lastStatus === 'late'
                            ? 'Terlambat'
                            : 'Belum hadir'
                      }
                    />
                  )}
                </div>
                <p className="text-xs text-[var(--color-text-muted)] font-mono tabular-nums">
                  {period === 'daily'
                    ? `Masuk ${r.lastCheckIn} · Pulang ${r.lastCheckOut}`
                    : `Hadir ${r.presentDays} · Telat ${r.lateDays} · ${formatWorkDuration(r.workMinutes)}`}
                </p>
              </div>
            ))}
          </div>
        )}

        {viewMode === 'list' && (
          <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)] text-left">
            {rows.map((r) => (
              <div key={r.memberId} className="px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="text-sm font-medium">{r.name}</span>
                  <span className="ml-2 text-xs font-mono text-[var(--color-text-subtle)]">
                    {r.code}
                  </span>
                </div>
                <span className="text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                  {period === 'daily'
                    ? `Masuk ${r.lastCheckIn} · Pulang ${r.lastCheckOut} · ${formatWorkDuration(r.workMinutes)}`
                    : `Hadir ${r.presentDays} · Tepat ${r.onTimeDays} · Telat ${r.lateDays} · ${formatWorkDuration(r.workMinutes)}`}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function SettingsWireframe({
  onPreviewError,
  onTriggerCrash,
  onSettingsUpdated,
}: {
  onPreviewError: (code: ErrorCodeType) => void;
  onTriggerCrash: () => void;
  onSettingsUpdated?: (settings: OperationalSettings) => void;
}) {
  const { pushToast } = useToast();
  const [modalState, setModalState] = useState<ModalVariant | null>(null);

  const [orgName, setOrgName] = useState('Open Attendance');
  const [workStartTime, setWorkStartTime] = useState('08:00');
  const [workEndTime, setWorkEndTime] = useState('17:00');
  const [lateTolerance, setLateTolerance] = useState('15');
  const [cutoffTime, setCutoffTime] = useState('12:00');
  const [allowMultipleShifts, setAllowMultipleShifts] = useState(false);
  const [enforceTimeWindow, setEnforceTimeWindow] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(true);

  const loadSettingsAndAudit = useCallback(async () => {
    setLoadingSettings(true);
    setLoadingAudit(true);
    try {
      const [settingsRes, auditRes] = await Promise.all([
        apiRequest<{ settings: OperationalSettings }>('/settings'),
        apiRequest<{ logs: AuditLogRow[] }>('/system/audit-logs'),
      ]);
      const s = settingsRes.data.settings;
      setOrgName(s.organizationName);
      setWorkStartTime(s.workStartTime);
      setWorkEndTime(s.workEndTime);
      setLateTolerance(String(s.lateToleranceMinutes));
      setCutoffTime(s.checkInCutoffTime);
      setAllowMultipleShifts(s.allowMultipleShifts);
      setEnforceTimeWindow(s.enforceTimeWindow);
      setAuditLogs(auditRes.data.logs);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memuat pengaturan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoadingSettings(false);
      setLoadingAudit(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSettingsAndAudit();
  }, [loadSettingsAndAudit]);

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: OperationalSettings }>('/settings', {
        method: 'PUT',
        body: {
          organizationName: orgName.trim(),
          workStartTime,
          workEndTime,
          lateToleranceMinutes: Math.max(0, Math.min(240, Number(lateTolerance) || 0)),
          allowMultipleShifts,
          enforceTimeWindow,
          checkInCutoffTime: cutoffTime,
        },
      });
      pushToast({
        type: 'success',
        title: 'Pengaturan disimpan',
        message: 'Jam kerja dan aturan Kiosk langsung diperbarui.',
      });
      onSettingsUpdated?.(res.data.settings);
      const auditRes = await apiRequest<{ logs: AuditLogRow[] }>('/system/audit-logs');
      setAuditLogs(auditRes.data.logs);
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

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold tracking-tight">Pengaturan</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card title="Jam Kerja & Shift">
          <div className="space-y-4 text-left">
            <Input
              label="Nama Organisasi"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              disabled={loadingSettings}
            />
            <div className="grid grid-cols-2 gap-4">
              <Input
                label="Jam Masuk"
                type="time"
                value={workStartTime}
                onChange={(e) => setWorkStartTime(e.target.value)}
                disabled={loadingSettings}
              />
              <Input
                label="Jam Pulang"
                type="time"
                value={workEndTime}
                onChange={(e) => setWorkEndTime(e.target.value)}
                disabled={loadingSettings}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Input
                label="Toleransi Terlambat (menit)"
                type="number"
                min={0}
                max={240}
                value={lateTolerance}
                onChange={(e) => setLateTolerance(e.target.value)}
                disabled={loadingSettings}
              />
              <Input
                label="Batas Jam Masuk"
                type="time"
                value={cutoffTime}
                onChange={(e) => setCutoffTime(e.target.value)}
                disabled={loadingSettings}
              />
            </div>
            <div className="space-y-2.5 pt-2 text-sm">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span>Izinkan shift ganda</span>
                <input
                  type="checkbox"
                  checked={allowMultipleShifts}
                  onChange={(e) => setAllowMultipleShifts(e.target.checked)}
                  className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span>Batasi jam absen masuk</span>
                <input
                  type="checkbox"
                  checked={enforceTimeWindow}
                  onChange={(e) => setEnforceTimeWindow(e.target.checked)}
                  className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
                />
              </label>
            </div>
            <Button
              loading={savingSettings}
              disabled={loadingSettings}
              onClick={() => void handleSaveSettings()}
            >
              <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
              Simpan Pengaturan
            </Button>
          </div>
        </Card>

        <Card title="Uji Modal & Halaman Error">
          <div className="space-y-5 text-left">
            <div>
              <p className="text-xs font-medium text-[var(--color-text-muted)] mb-2.5">
                State Modal
              </p>
              <div className="flex flex-wrap gap-2">
                {(['success', 'error', 'warning', 'info'] as const).map((v) => (
                  <Button key={v} variant="outline" size="sm" onClick={() => setModalState(v)}>
                    {v}
                  </Button>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--color-border)]">
              <p className="text-xs font-medium text-[var(--color-text-muted)] mb-2.5">
                Halaman Error
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => onPreviewError(403)}>
                  403
                </Button>
                <Button variant="outline" size="sm" onClick={() => onPreviewError(404)}>
                  404
                </Button>
                <Button variant="outline" size="sm" onClick={() => onPreviewError(429)}>
                  429
                </Button>
                <Button variant="outline" size="sm" onClick={() => onPreviewError(503)}>
                  503
                </Button>
                <Button variant="danger" size="sm" onClick={onTriggerCrash}>
                  Crash UI
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <Card
        title="Log Aktivitas Admin"
        action={
          <Button variant="outline" size="sm" onClick={() => void loadSettingsAndAudit()}>
            <History className="w-4 h-4 shrink-0" aria-hidden="true" />
            Segarkan
          </Button>
        }
      >
        <Table
          rows={auditLogs}
          rowKey={(r) => r.id}
          emptyText={loadingAudit ? 'Memuat log aktivitas...' : 'Belum ada catatan aktivitas.'}
          columns={[
            {
              key: 'action',
              header: 'Aktivitas',
              render: (r) => <span className="font-mono text-xs font-semibold">{r.action}</span>,
            },
            {
              key: 'target',
              header: 'Detail',
              render: (r) => <span className="text-xs text-[var(--color-text-muted)]">{r.target}</span>,
            },
            {
              key: 'time',
              header: 'Waktu',
              align: 'right',
              render: (r) => (
                <span className="font-mono text-xs tabular-nums">
                  {new Date(r.created_at).toLocaleString('id-ID', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={modalState !== null}
        variant={modalState || 'default'}
        onClose={() => setModalState(null)}
        title={`State Modal: ${modalState || 'default'}`}
        footer={
          <Button size="sm" onClick={() => setModalState(null)}>
            Tutup
          </Button>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Contoh tampilan dialog untuk status {modalState || 'default'}.
        </p>
      </Modal>
    </div>
  );
}

interface KioskAttendResponse {
  action: 'check_in' | 'check_out';
  attendanceId: number;
  member: { id: number; name: string; code: string };
  timeLabel: string;
  dateLabel: string;
  status: 'on_time' | 'late';
  source?: 'kiosk' | 'rfid' | 'qr';
}

export function KioskWireframe({
  onBackToAdmin,
  scheduleConfig,
  initialSimulateClosed = false,
}: {
  onBackToAdmin?: () => void;
  scheduleConfig?: ScheduleSopConfig;
  initialSimulateClosed?: boolean;
}) {
  const { draftTheme } = useTheme();
  const { pushToast } = useToast();
  const [kioskMode, setKioskMode] = useState<'pin' | 'rfid' | 'qr'>('rfid');
  const [pin, setPin] = useState('');
  const [rfidUid, setRfidUid] = useState('');
  const [rfidFailCount, setRfidFailCount] = useState(0);
  const [lastFailedUid, setLastFailedUid] = useState('');
  const [showRfidReport, setShowRfidReport] = useState(false);
  const [reportMemberCode, setReportMemberCode] = useState('');
  const [reportNote, setReportNote] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const [qrToken, setQrToken] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(60);
  const [qrLoading, setQrLoading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<KioskAttendResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [simulateClosed, setSimulateClosed] = useState(initialSimulateClosed);

  const rfidInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = getCurrentWeekdayKey();
  const schedule = scheduleConfig?.schedule;
  const isScheduleLocked = Boolean(
    schedule?.enforceClosedState &&
      (schedule.isHolidayOverride || !schedule.activeDays[todayKey])
  );
  const isClosed = isScheduleLocked || simulateClosed;

  useEffect(() => {
    if (!feedback && !errorMessage) return;
    const timer = window.setTimeout(() => {
      setFeedback(null);
      setErrorMessage(null);
      setPin('');
      if (kioskMode === 'rfid') {
        rfidInputRef.current?.focus();
      }
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [errorMessage, feedback, kioskMode]);

  useEffect(() => {
    if (kioskMode === 'rfid' && !isClosed && !feedback && !showRfidReport) {
      const t = window.setTimeout(() => rfidInputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [feedback, isClosed, kioskMode, showRfidReport]);

  const fetchQrToken = useCallback(async () => {
    setQrLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        secondsRemaining: number;
      }>('/kiosk/qr-token', { authScope: 'none' });
      setQrToken(res.data.token);
      setQrSecondsLeft(res.data.secondsRemaining);
      const url = await QRCode.toDataURL(res.data.token, {
        width: 240,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrDataUrl(url);
    } catch {
      // keep previous QR if transient failure
    } finally {
      setQrLoading(false);
    }
  }, []);

  useEffect(() => {
    if (kioskMode !== 'qr' || isClosed) return undefined;
    void fetchQrToken();
    const tick = window.setInterval(() => {
      setQrSecondsLeft((prev) => {
        if (prev <= 1) {
          void fetchQrToken();
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(tick);
  }, [fetchQrToken, isClosed, kioskMode]);

  const handlePinSubmit = async (submittedPin: string) => {
    if (submitting || isClosed) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await apiRequest<KioskAttendResponse>('/kiosk/attend', {
        method: 'POST',
        body: { pin: submittedPin },
      });
      setFeedback(res.data);
      setPin('');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Gagal mencatat absensi. Silakan coba lagi.';
      setPin('');
      setErrorMessage(msg);
      pushToast({
        type: err instanceof ApiError && err.status === 429 ? 'warning' : 'error',
        title: 'Absensi gagal',
        message: msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRfidSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const cleanUid = rfidUid.trim().toUpperCase();
    if (!cleanUid || submitting || isClosed) return;

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiRequest<KioskAttendResponse>('/kiosk/rfid', {
        method: 'POST',
        body: { uid: cleanUid },
      });
      setFeedback(res.data);
      setRfidUid('');
      setRfidFailCount(0);
      setLastFailedUid('');
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Kartu RFID tidak dikenali. Silakan coba lagi.';
      const nextFails = rfidFailCount + 1;
      setRfidFailCount(nextFails);
      setLastFailedUid(cleanUid);
      setRfidUid('');
      setErrorMessage(msg);
      pushToast({
        type: nextFails > 3 ? 'warning' : 'error',
        title: nextFails > 3 ? 'Kartu gagal > 3 kali' : 'Tap RFID gagal',
        message:
          nextFails > 3
            ? 'Gunakan PIN 4 digit untuk absen dan segera laporkan kartu bermasalah.'
            : msg,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReportRfidIssue = async (e: FormEvent) => {
    e.preventDefault();
    if (reportMemberCode.trim().length < 2) {
      pushToast({
        type: 'warning',
        title: 'Nomor Induk wajib diisi',
        message: 'Masukkan Nomor Induk (contoh: EMP-001) agar admin tahu kartu siapa yang bermasalah.',
      });
      return;
    }
    setReportSubmitting(true);
    try {
      await apiRequest('/kiosk/rfid-report', {
        method: 'POST',
        authScope: 'none',
        body: {
          memberCode: reportMemberCode.trim(),
          lastUid: lastFailedUid,
          note: reportNote.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: 'Laporan kartu terkirim',
        message: 'Admin telah menerima laporan kartu RFID Anda. Gunakan PIN untuk absen sekarang.',
      });
      setShowRfidReport(false);
      setReportMemberCode('');
      setReportNote('');
      setKioskMode('pin');
      setRfidFailCount(0);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengirim laporan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setReportSubmitting(false);
    }
  };

  return (
    <div className="min-h-[75vh] flex flex-col justify-between">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-3">
          {draftTheme.showOrgLogo && (
            <div className="w-10 h-10 flex items-center justify-center border border-[var(--color-border-strong)] rounded-[var(--radius-md)] bg-[var(--color-bg)] font-mono text-xs font-bold">
              OA
            </div>
          )}
          <h1 className="text-lg font-bold tracking-tight">{draftTheme.orgTitle}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onBackToAdmin && (
            <>
              <Button
                variant={simulateClosed ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setSimulateClosed((prev) => !prev)}
              >
                <CalendarOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {simulateClosed ? 'Mode Normal' : 'Uji Mode Libur'}
              </Button>
              <Button variant="outline" size="sm" onClick={onBackToAdmin}>
                Kembali ke Panel
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="my-auto py-8 flex flex-col items-center justify-center gap-6">
        <LiveClock />

        {!isClosed && (
          <div
            role="tablist"
            aria-label="Metode Absensi Kiosk"
            className="inline-flex items-center gap-1 p-1 rounded-[var(--radius-md)] bg-[var(--color-bg)] border border-[var(--color-border)]"
          >
            {(
              [
                ['rfid', 'Tap RFID', CreditCard],
                ['pin', 'PIN 4 Digit', KeyRound],
                ['qr', 'QR Dinamis 60s', QrCode],
              ] as const
            ).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={kioskMode === mode}
                onClick={() => {
                  setKioskMode(mode);
                  setErrorMessage(null);
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                  kioskMode === mode
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {isClosed ? (
          <Card className="w-full max-w-md text-center" layoutPreset="centered">
            <div className="flex flex-col items-center gap-3 py-4">
              <CalendarOff className="w-10 h-10 text-[var(--color-warning)]" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-xl font-bold">Di Luar Jam Operasional</h2>
                <p className="text-sm text-[var(--color-text-muted)]">
                  {schedule?.holidayNote || 'Hari Libur / Absensi Kiosk sedang ditutup.'}
                </p>
              </div>
              {schedule && (
                <p className="text-xs font-mono tabular-nums text-[var(--color-text-subtle)] pt-1">
                  Jadwal Aktif: {summarizeActiveDays(schedule.activeDays)} · {schedule.openTime} –{' '}
                  {schedule.closeTime}
                </p>
              )}
              <Badge variant="warning" label="Kiosk Tutup" />
            </div>
          </Card>
        ) : feedback ? (
          <Card className="w-full max-w-sm text-center" layoutPreset="centered">
            <div className="flex flex-col items-center gap-3 py-4">
              <CheckCircle2 className="w-10 h-10 text-[var(--color-success)]" aria-hidden="true" />
              <div>
                <h2 className="text-xl font-bold">{feedback.member.name}</h2>
                <p className="text-xs font-mono text-[var(--color-text-subtle)]">
                  {feedback.member.code} · {formatAttendanceSource(feedback.source)}
                </p>
                <p className="mt-1 text-sm font-mono tabular-nums text-[var(--color-text-muted)]">
                  {feedback.action === 'check_in' ? 'ABSEN MASUK' : 'ABSEN PULANG'} ·{' '}
                  {feedback.timeLabel}
                </p>
                <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
                  {feedback.dateLabel}
                </p>
              </div>
              <Badge
                variant={feedback.status === 'on_time' ? 'success' : 'warning'}
                label={feedback.status === 'on_time' ? 'Tepat waktu' : 'Terlambat'}
              />
            </div>
          </Card>
        ) : kioskMode === 'rfid' ? (
          <div className="w-full max-w-md space-y-4">
            <Card className="w-full text-center" layoutPreset="centered">
              <form onSubmit={(e) => void handleRfidSubmit(e)} className="space-y-4">
                <div className="flex flex-col items-center gap-2">
                  <CreditCard className="w-8 h-8 text-[var(--color-accent)]" aria-hidden="true" />
                  <h2 className="text-base font-bold">Tempelkan Kartu RFID</h2>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    Reader otomatis membaca UID kartu dan langsung mengirim absensi.
                  </p>
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="px-4 py-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-bg)] text-xs text-[var(--color-danger)] flex items-center justify-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                <input
                  ref={rfidInputRef}
                  type="text"
                  value={rfidUid}
                  disabled={submitting}
                  onChange={(e) => setRfidUid(e.target.value)}
                  placeholder="Tap kartu RFID atau ketik UID (misal: RFID-001) + Enter"
                  aria-label="UID Kartu RFID"
                  autoFocus
                  className="w-full h-11 px-4 text-center font-mono text-sm tracking-wider bg-[var(--color-surface)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)] focus:outline-none focus:border-[var(--color-accent)]"
                />

                <div className="flex items-center justify-center gap-2">
                  <Button type="submit" loading={submitting} className="w-full">
                    <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Deteksi & Kirim Absensi
                  </Button>
                </div>
              </form>
            </Card>

            {rfidFailCount > 3 && (
              <div className="p-4 rounded-[var(--radius-md)] border border-[var(--color-warning)] bg-[var(--color-warning-bg)] space-y-3 text-left">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-[var(--color-warning)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-[var(--color-text)]">
                      Tap RFID gagal {rfidFailCount}x berturut-turut
                    </p>
                    <p className="text-[var(--color-text-muted)]">
                      Segera absen menggunakan <strong>PIN 4 digit</strong> dan laporkan kartu
                      bermasalah ke Admin agar dapat dicek.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => setKioskMode('pin')}>
                    <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Gunakan PIN 4 Digit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowRfidReport(true)}
                  >
                    <Flag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Laporkan Kartu Bermasalah
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : kioskMode === 'qr' ? (
          <Card className="w-full max-w-sm text-center" layoutPreset="centered">
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="flex items-center justify-between w-full text-xs text-[var(--color-text-muted)]">
                <span className="font-semibold">QR Absensi Dinamis</span>
                <Badge
                  variant={qrSecondsLeft <= 10 ? 'warning' : 'neutral'}
                  label={`Perbarui ${qrSecondsLeft}d`}
                />
              </div>

              {qrDataUrl ? (
                <div className="p-3 bg-white border border-[var(--color-border)] rounded-[var(--radius-md)]">
                  <img
                    src={qrDataUrl}
                    alt="QR Code Absensi Dinamis 60 Detik"
                    className="w-52 h-52 block"
                  />
                </div>
              ) : (
                <div className="w-56 h-56 flex items-center justify-center border border-[var(--color-border)] rounded-[var(--radius-md)] text-xs text-[var(--color-text-muted)]">
                  Membuat QR...
                </div>
              )}

              <p className="text-xs text-[var(--color-text-muted)]">
                Scan menggunakan menu <strong>Scan QR Absensi</strong> di Portal User dari perangkat
                yang terdaftar.
              </p>

              <div className="w-full pt-2 border-t border-[var(--color-border)] flex items-center justify-between gap-2">
                <code className="text-[10px] font-mono text-[var(--color-text-subtle)] truncate max-w-[190px]">
                  {qrToken || '—'}
                </code>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={qrLoading}
                  onClick={() => void fetchQrToken()}
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </Card>
        ) : (
          <div className="w-full flex flex-col items-center gap-4">
            <p className="text-sm text-[var(--color-text-muted)] flex items-center gap-2">
              <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              {submitting ? 'Memverifikasi PIN...' : 'Masukkan 4 digit PIN'}
            </p>
            {errorMessage && (
              <div
                role="alert"
                className="w-full max-w-xs px-4 py-2.5 rounded-[var(--radius-md)] border border-[var(--color-danger)] bg-[var(--color-danger-bg)] text-xs text-[var(--color-danger)] flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}
            <PinPad
              value={pin}
              disabled={submitting}
              onChange={setPin}
              onSubmit={(val) => void handlePinSubmit(val)}
            />
          </div>
        )}
      </div>

      {/* Report Broken RFID Card Modal */}
      <Modal
        open={showRfidReport}
        variant="warning"
        onClose={() => setShowRfidReport(false)}
        title="Laporkan Kartu RFID Bermasalah"
        description="Laporan akan masuk ke kotak pengajuan Admin agar kartu dapat diperiksa atau diganti."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setShowRfidReport(false)}>
              Batal
            </Button>
            <Button
              size="sm"
              loading={reportSubmitting}
              onClick={(e) => void handleReportRfidIssue(e)}
            >
              Kirim Laporan
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleReportRfidIssue(e)} className="space-y-3 text-left">
          <Input
            label="Nomor Induk / Kode Anggota"
            value={reportMemberCode}
            onChange={(e) => setReportMemberCode(e.target.value)}
            placeholder="Contoh: EMP-001"
            required
          />
          <Input
            label="Catatan Kerusakan (Opsional)"
            value={reportNote}
            onChange={(e) => setReportNote(e.target.value)}
            placeholder="Contoh: Kartu tidak terbaca di mesin tap"
          />
          {lastFailedUid && (
            <p className="text-xs font-mono text-[var(--color-text-subtle)]">
              UID terbaca terakhir: {lastFailedUid}
            </p>
          )}
        </form>
      </Modal>
    </div>
  );
}
