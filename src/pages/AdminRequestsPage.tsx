import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  FileCheck2,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Pagination } from '../components/ui/Pagination';
import { Table } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { apiRequest, ApiError } from '../services/api';

type RequestStatus = 'pending' | 'approved' | 'rejected';

interface AdminRequestRow {
  id: number;
  memberId: number;
  memberName?: string;
  memberCode?: string;
  category: string;
  title: string;
  targetDate: string;
  dayDateLabel: string;
  requestedTime: string;
  courseName: string;
  reason: string;
  attachmentName: string;
  status: RequestStatus;
  adminNote: string;
  reviewedAt: string | null;
  createdAt: string;
}

interface AnnouncementRow {
  id: number;
  title: string;
  body: string;
  isActive: boolean;
  createdAt: string;
}

interface AdminMessageRow {
  id: number;
  memberId: number;
  memberName?: string;
  memberCode?: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

interface MemberOption {
  id: number;
  name: string;
  code: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  leave: 'Izin',
  sick: 'Sakit',
  annual_leave: 'Cuti',
  correction: 'Koreksi Absen',
  overtime: 'Lembur',
  session_leave: 'Izin Sesi Kuliah',
  rfid_issue: 'Kartu RFID Bermasalah',
};

export function AdminRequestsPage({
  onPendingCountChange,
}: {
  onPendingCountChange?: (count: number) => void;
}) {
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = useState<'requests' | 'announcements' | 'messages'>('requests');
  const [tabMenuOpen, setTabMenuOpen] = useState(false);
  const tabMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!tabMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (tabMenuRef.current && !tabMenuRef.current.contains(event.target as Node)) {
        setTabMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [tabMenuOpen]);

  // Requests state
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 8;
  const [requests, setRequests] = useState<AdminRequestRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [loadingReq, setLoadingReq] = useState(true);

  // Review / Edit modal state
  const [reviewTarget, setReviewTarget] = useState<AdminRequestRow | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approved' | 'rejected'>('approved');
  const [reviewEditingStatus, setReviewEditingStatus] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [applyToAttendance, setApplyToAttendance] = useState(true);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Announcements state
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [loadingAnn, setLoadingAnn] = useState(true);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annSubmitting, setAnnSubmitting] = useState(false);
  const [deleteAnnTarget, setDeleteAnnTarget] = useState<AnnouncementRow | null>(null);
  const [deleteAnnSubmitting, setDeleteAnnSubmitting] = useState(false);

  // Direct Messages state
  const [memberOptions, setMemberOptions] = useState<MemberOption[]>([]);
  const [messages, setMessages] = useState<AdminMessageRow[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [msgTarget, setMsgTarget] = useState<'all' | string>('all');
  const [msgTitle, setMsgTitle] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgSubmitting, setMsgSubmitting] = useState(false);

  const loadRequests = useCallback(
    async (targetPage: number, status: 'all' | 'pending' | 'approved' | 'rejected') => {
      setLoadingReq(true);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          pageSize: String(pageSize),
          status,
        });
        const res = await apiRequest<{
          items: AdminRequestRow[];
          total: number;
          pendingCount: number;
          page: number;
        }>(`/requests?${params.toString()}`);
        setRequests(res.data.items);
        setTotal(res.data.total);
        setPendingCount(res.data.pendingCount);
        onPendingCountChange?.(res.data.pendingCount);
        setPage(res.data.page);
      } catch (err) {
        pushToast({
          type: 'error',
          title: 'Gagal memuat pengajuan',
          message: err instanceof ApiError ? err.message : undefined,
        });
      } finally {
        setLoadingReq(false);
      }
    },
    [onPendingCountChange, pushToast]
  );

  const loadAnnouncements = useCallback(async () => {
    setLoadingAnn(true);
    try {
      const res = await apiRequest<{ items: AnnouncementRow[] }>('/announcements');
      setAnnouncements(res.data.items);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memuat pengumuman',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoadingAnn(false);
    }
  }, [pushToast]);

  const loadMessagesAndOptions = useCallback(async () => {
    setLoadingMessages(true);
    try {
      const [msgRes, optRes] = await Promise.all([
        apiRequest<{ items: AdminMessageRow[] }>('/messages'),
        apiRequest<{ items: MemberOption[] }>('/members/options'),
      ]);
      setMessages(msgRes.data.items);
      setMemberOptions(optRes.data.items);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memuat pesan admin',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setLoadingMessages(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadRequests(page, statusFilter);
  }, [loadRequests, page, statusFilter]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  useEffect(() => {
    if (activeTab === 'messages') {
      void loadMessagesAndOptions();
    }
  }, [activeTab, loadMessagesAndOptions]);

  const openReviewModal = (
    row: AdminRequestRow,
    decision: 'approved' | 'rejected',
    isEdit = false
  ) => {
    setReviewTarget(row);
    setReviewDecision(decision);
    setReviewEditingStatus(isEdit);
    setAdminNote(row.adminNote || '');
    setApplyToAttendance(row.category === 'correction');
  };

  const handleSubmitReview = async () => {
    if (!reviewTarget) return;
    setReviewSubmitting(true);
    try {
      await apiRequest(`/requests/${reviewTarget.id}/review`, {
        method: 'PATCH',
        body: {
          status: reviewDecision,
          adminNote: adminNote.trim(),
          applyToAttendance,
        },
      });
      pushToast({
        type: 'success',
        title: reviewEditingStatus
          ? 'Status pengajuan diperbarui'
          : reviewDecision === 'approved'
            ? 'Pengajuan disetujui'
            : 'Pengajuan ditolak',
        message: `${reviewTarget.memberName || 'Anggota'} · ${reviewTarget.dayDateLabel}`,
      });
      setReviewTarget(null);
      await loadRequests(page, statusFilter);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memproses pengajuan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleCreateAnnouncement = async () => {
    if (annTitle.trim().length < 3 || annBody.trim().length < 3) {
      pushToast({
        type: 'warning',
        title: 'Lengkapi pengumuman',
        message: 'Judul dan isi pengumuman minimal 3 karakter.',
      });
      return;
    }
    setAnnSubmitting(true);
    try {
      await apiRequest('/announcements', {
        method: 'POST',
        body: {
          title: annTitle.trim(),
          body: annBody.trim(),
        },
      });
      setAnnTitle('');
      setAnnBody('');
      pushToast({ type: 'success', title: 'Pengumuman diterbitkan' });
      await loadAnnouncements();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menerbitkan pengumuman',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setAnnSubmitting(false);
    }
  };

  const handleToggleAnnouncement = async (item: AnnouncementRow) => {
    try {
      await apiRequest(`/announcements/${item.id}`, {
        method: 'PATCH',
        body: { isActive: !item.isActive },
      });
      pushToast({
        type: 'success',
        title: item.isActive ? 'Pengumuman disembunyikan' : 'Pengumuman diaktifkan',
      });
      await loadAnnouncements();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengubah status pengumuman',
        message: err instanceof ApiError ? err.message : undefined,
      });
    }
  };

  const handleDeleteAnnouncement = async () => {
    if (!deleteAnnTarget) return;
    setDeleteAnnSubmitting(true);
    try {
      const res = await apiRequest<{ deleted: boolean; undoToken?: string | null }>(
        `/announcements/${deleteAnnTarget.id}`,
        { method: 'DELETE' }
      );
      const undoToken = res.data?.undoToken || null;
      pushToast(
        {
          type: 'success',
          title: 'Pengumuman dihapus',
          action: undoToken
            ? {
                label: 'Urungkan',
                onClick: () => {
                  void (async () => {
                    try {
                      await apiRequest(`/undo/${encodeURIComponent(undoToken)}`, { method: 'POST' });
                      pushToast({ type: 'success', title: 'Pengumuman dikembalikan' });
                      await loadAnnouncements();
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
      setDeleteAnnTarget(null);
      await loadAnnouncements();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus pengumuman',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeleteAnnSubmitting(false);
    }
  };

  const handleSendMessage = async () => {
    if (msgTitle.trim().length < 2 || msgBody.trim().length < 3) {
      pushToast({
        type: 'warning',
        title: 'Lengkapi pesan',
        message: 'Judul (min. 2 karakter) dan isi pesan (min. 3 karakter) wajib diisi.',
      });
      return;
    }
    setMsgSubmitting(true);
    try {
      const targetPayload = msgTarget === 'all' ? 'all' : Number(msgTarget);
      const res = await apiRequest<{ sentCount: number; targetName: string }>('/messages', {
        method: 'POST',
        body: {
          target: targetPayload,
          title: msgTitle.trim(),
          body: msgBody.trim(),
        },
      });
      pushToast({
        type: 'success',
        title: 'Pesan terkirim ke notifikasi user',
        message: `${res.data.targetName} (${res.data.sentCount} penerima)`,
      });
      setMsgTitle('');
      setMsgBody('');
      await loadMessagesAndOptions();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal mengirim pesan',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setMsgSubmitting(false);
    }
  };

  const tabItems = [
    { id: 'requests' as const, label: 'Pengajuan Masuk', Icon: FileCheck2, hasDot: pendingCount > 0 },
    { id: 'announcements' as const, label: 'Pengumuman', Icon: Megaphone, hasDot: false },
    { id: 'messages' as const, label: 'Kirim Pesan', Icon: MessageSquare, hasDot: false },
  ];
  const currentTabMeta = tabItems.find((t) => t.id === activeTab) || tabItems[0];
  const CurrentTabIcon = currentTabMeta.Icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Pengajuan & Izin</h1>

        <div className="relative" ref={tabMenuRef}>
          <button
            type="button"
            onClick={() => setTabMenuOpen((v) => !v)}
            aria-expanded={tabMenuOpen}
            aria-haspopup="listbox"
            className="h-9 min-w-[190px] px-3 inline-flex items-center justify-between gap-2.5 text-xs font-medium bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <CurrentTabIcon className="w-3.5 h-3.5 shrink-0 text-[var(--color-text-muted)]" aria-hidden="true" />
              <span className="truncate">{currentTabMeta.label}</span>
              {currentTabMeta.hasDot && (
                <span
                  aria-label={`${pendingCount} menunggu tinjauan`}
                  className="w-2 h-2 rounded-full bg-[var(--color-danger)] shrink-0"
                />
              )}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-[var(--color-text-muted)] transition-transform duration-150 ${
                tabMenuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {tabMenuOpen && (
            <div
              role="listbox"
              className="absolute right-0 top-full mt-1.5 z-30 w-52 py-1.5 rounded-[var(--radius-md)] bg-[var(--color-bg)] border-[1.5px] border-[var(--color-border-strong)] shadow-xl text-left"
            >
              {tabItems.map(({ id, label, Icon, hasDot }) => {
                const selected = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveTab(id);
                      setTabMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2 text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--color-surface-muted)] text-[var(--color-text)] font-semibold'
                        : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      {hasDot && (
                        <span className="w-2 h-2 rounded-full bg-[var(--color-danger)]" />
                      )}
                      {selected && <Check className="w-3.5 h-3.5 text-[var(--color-accent)]" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {activeTab === 'requests' && (
        <Card>
          <div className="flex items-center justify-between gap-3 mb-5">
            {/* Mobile: Status Dropdown */}
            <div className="sm:hidden flex-1 min-w-0">
              <select
                value={statusFilter}
                aria-label="Filter status pengajuan"
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | 'pending' | 'approved' | 'rejected');
                  setPage(1);
                }}
                className="w-full h-9 px-3 text-xs font-medium bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
              >
                <option value="all">Semua</option>
                <option value="pending">
                  Menunggu{pendingCount > 0 ? ` (${pendingCount})` : ''}
                </option>
                <option value="approved">Disetujui</option>
                <option value="rejected">Ditolak</option>
              </select>
            </div>

            {/* Desktop: Segmented Tabs */}
            <div className="hidden sm:flex flex-wrap items-center gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
              {(
                [
                  ['all', 'Semua'],
                  ['pending', 'Menunggu'],
                  ['approved', 'Disetujui'],
                  ['rejected', 'Ditolak'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setStatusFilter(key);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors whitespace-nowrap cursor-pointer ${
                    statusFilter === key
                      ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  <span>{label}</span>
                  {key === 'pending' && pendingCount > 0 && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-danger)] shrink-0" />
                  )}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void loadRequests(page, statusFilter)}
              aria-label="Segarkan daftar pengajuan"
              title="Segarkan"
              className="w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
            >
              <RefreshCw
                className={`w-4 h-4 ${loadingReq ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <Table
            rows={requests}
            rowKey={(r) => r.id}
            emptyText={loadingReq ? 'Memuat pengajuan...' : 'Belum ada pengajuan masuk.'}
            columns={[
              {
                key: 'member',
                header: 'Anggota',
                render: (r) => (
                  <div>
                    <p className="font-medium">{r.memberName || `Anggota #${r.memberId}`}</p>
                    <p className="text-xs font-mono text-[var(--color-text-subtle)]">
                      {r.memberCode || '—'}
                    </p>
                  </div>
                ),
              },
              {
                key: 'category',
                header: 'Jenis',
                render: (r) => (
                  <span className="text-sm font-medium whitespace-nowrap">
                    {CATEGORY_LABELS[r.category] || r.title || r.category}
                  </span>
                ),
              },
              {
                key: 'detail',
                header: 'Detail',
                render: (r) => {
                  const categoryLabel = CATEGORY_LABELS[r.category];
                  const hasDistinctTitle =
                    r.title &&
                    (!categoryLabel ||
                      r.title.trim().toLowerCase() !== categoryLabel.toLowerCase());
                  const summaryText = hasDistinctTitle ? r.title : r.reason || r.title || '—';
                  return (
                    <span className="text-xs text-[var(--color-text)] max-w-xs block truncate">
                      {summaryText}
                    </span>
                  );
                },
              },
              {
                key: 'date',
                header: 'Hari & Tanggal',
                render: (r) => <span className="text-xs">{r.dayDateLabel}</span>,
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) =>
                  r.status === 'approved' ? (
                    <Badge variant="success" label="Disetujui" />
                  ) : r.status === 'rejected' ? (
                    <Badge variant="danger" label="Ditolak" />
                  ) : (
                    <Badge variant="warning" label="Menunggu" />
                  ),
              },
              {
                key: 'actions',
                header: 'Aksi',
                align: 'right',
                render: (r) =>
                  r.status === 'pending' ? (
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openReviewModal(r, 'approved', false)}
                      >
                        <Check className="w-3.5 h-3.5 text-[var(--color-success)] shrink-0" aria-hidden="true" />
                        Setujui
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openReviewModal(r, 'rejected', false)}
                      >
                        <X className="w-3.5 h-3.5 text-[var(--color-danger)] shrink-0" aria-hidden="true" />
                        Tolak
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        openReviewModal(
                          r,
                          r.status === 'rejected' ? 'rejected' : 'approved',
                          true
                        )
                      }
                    >
                      <Pencil className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Edit
                    </Button>
                  ),
              },
            ]}
          />

          <Pagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />
        </Card>
      )}

      {activeTab === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card title="Buat Pengumuman Baru">
            <div className="space-y-4 text-left">
              <Input
                label="Judul Pengumuman"
                labelClassName="block text-xs font-medium text-[var(--color-text-muted)]"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder="Masukkan judul pengumuman"
              />
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                  Isi Pengumuman
                </label>
                <textarea
                  rows={4}
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Tulis isi pengumuman..."
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
                />
              </div>
              <Button
                loading={annSubmitting}
                onClick={() => void handleCreateAnnouncement()}
                className="w-full"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                Terbitkan Pengumuman
              </Button>
            </div>
          </Card>

          <Card title="Daftar Pengumuman" className="lg:col-span-2">
            {loadingAnn ? (
              <p className="text-sm text-[var(--color-text-muted)]">Memuat pengumuman...</p>
            ) : announcements.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">Belum ada pengumuman.</p>
            ) : (
              <div className="divide-y divide-[var(--color-border)] text-left">
                {announcements.map((item) => (
                  <div
                    key={item.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 max-w-lg">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold">{item.title}</p>
                        {item.isActive ? (
                          <Badge variant="success" label="Aktif" />
                        ) : (
                          <Badge variant="neutral" label="Nonaktif" />
                        )}
                      </div>
                      <p className="text-xs text-[var(--color-text-muted)]">{item.body}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleToggleAnnouncement(item)}
                      >
                        {item.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Hapus pengumuman ${item.title}`}
                        onClick={() => setDeleteAnnTarget(item)}
                      >
                        <Trash2
                          className="w-3.5 h-3.5 text-[var(--color-danger)] shrink-0"
                          aria-hidden="true"
                        />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'messages' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card title="Kirim Pesan Langsung ke User">
            <div className="space-y-4 text-left">
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                  Penerima Pesan
                </label>
                <select
                  value={msgTarget}
                  onChange={(e) => setMsgTarget(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
                >
                  <option value="all">Semua Anggota Aktif</option>
                  {memberOptions.map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      {m.name} ({m.code})
                    </option>
                  ))}
                </select>
              </div>
              <Input
                label="Judul Pesan"
                labelClassName="block text-xs font-medium text-[var(--color-text-muted)]"
                value={msgTitle}
                onChange={(e) => setMsgTitle(e.target.value)}
                placeholder="Masukkan judul pesan"
              />
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                  Isi Pesan
                </label>
                <textarea
                  rows={4}
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  placeholder="Tulis isi pesan..."
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
                />
              </div>
              <Button
                loading={msgSubmitting}
                onClick={() => void handleSendMessage()}
                className="w-full"
              >
                <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                Kirim Pesan
              </Button>
            </div>
          </Card>

          <Card
            title="Riwayat Pesan Terkirim"
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadMessagesAndOptions()}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 shrink-0 ${loadingMessages ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Segarkan
              </Button>
            }
            className="lg:col-span-2"
          >
            {loadingMessages ? (
              <p className="text-sm text-[var(--color-text-muted)]">Memuat riwayat pesan...</p>
            ) : messages.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">
                Belum ada pesan langsung yang dikirim ke user.
              </p>
            ) : (
              <div className="divide-y divide-[var(--color-border)] text-left">
                {messages.map((item) => (
                  <div
                    key={item.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-3"
                  >
                    <div className="space-y-1 max-w-lg">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold">{item.title}</p>
                        <Badge
                          variant={item.isRead ? 'success' : 'neutral'}
                          label={item.isRead ? 'Dibaca' : 'Belum dibaca'}
                        />
                      </div>
                      <p className="text-xs text-[var(--color-text-muted)]">{item.body}</p>
                      <p className="text-[11px] font-mono text-[var(--color-text-subtle)]">
                        Kepada: {item.memberName || `#${item.memberId}`} ({item.memberCode || '—'})
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-[var(--color-text-subtle)] shrink-0">
                      {item.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Review / Edit Status Modal */}
      <Modal
        open={reviewTarget !== null}
        mode="drawer"
        variant={reviewDecision === 'approved' ? 'success' : 'warning'}
        onClose={() => setReviewTarget(null)}
        title={`${
          reviewEditingStatus
            ? 'Edit Status Pengajuan'
            : reviewDecision === 'approved'
              ? 'Setujui Pengajuan'
              : 'Tolak Pengajuan'
        } · ${reviewTarget?.memberName || ''}`}
        description={
          reviewTarget
            ? `${reviewTarget.title} · ${reviewTarget.dayDateLabel}`
            : undefined
        }
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setReviewTarget(null)}>
              Batal
            </Button>
            <Button
              variant={reviewDecision === 'approved' ? 'primary' : 'danger'}
              size="sm"
              loading={reviewSubmitting}
              onClick={() => void handleSubmitReview()}
            >
              {reviewEditingStatus
                ? 'Simpan Perubahan'
                : reviewDecision === 'approved'
                  ? 'Ya, Setujui'
                  : 'Ya, Tolak'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-left">
          <div className="p-3 rounded-[var(--radius-sm)] bg-[var(--color-surface)] border border-[var(--color-border)] text-xs space-y-1">
            <p className="text-[var(--color-text-muted)]">Alasan / Keterangan:</p>
            <p className="text-[var(--color-text)] font-medium">{reviewTarget?.reason}</p>
            {reviewTarget?.requestedTime && (
              <p className="text-[var(--color-text-muted)] font-mono">
                Jam diajukan: {reviewTarget.requestedTime}
              </p>
            )}
          </div>

          {reviewEditingStatus && (
            <div>
              <p className="text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
                Ubah Status Pengajuan
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setReviewDecision('approved')}
                  className={`flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
                    reviewDecision === 'approved'
                      ? 'bg-[var(--color-success)] text-white border-[var(--color-success)]'
                      : 'bg-[var(--color-bg)] border-[var(--color-border)] text-[var(--color-text-muted)]'
                  }`}
                >
                  <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Disetujui
                </button>
                <button
                  type="button"
                  onClick={() => setReviewDecision('rejected')}
                  className={`flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
                    reviewDecision === 'rejected'
                      ? 'bg-[var(--color-danger)] text-white border-[var(--color-danger)]'
                      : 'bg-[var(--color-bg)] border-[var(--color-border)] text-[var(--color-text-muted)]'
                  }`}
                >
                  <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Ditolak
                </button>
              </div>
            </div>
          )}

          <Input
            label="Catatan Admin (Opsional)"
            labelClassName="block text-xs font-medium text-[var(--color-text-muted)]"
            value={adminNote}
            onChange={(e) => setAdminNote(e.target.value)}
            placeholder="Tambahkan catatan (opsional)"
          />

          {reviewDecision === 'approved' && reviewTarget?.category === 'correction' && (
            <label className="flex items-center justify-between gap-3 pt-1 text-xs cursor-pointer">
              <span className="text-[var(--color-text-muted)]">
                Terapkan jam koreksi otomatis ke catatan absensi
              </span>
              <input
                type="checkbox"
                checked={applyToAttendance}
                onChange={(e) => setApplyToAttendance(e.target.checked)}
                className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
              />
            </label>
          )}
        </div>
      </Modal>

      {/* Delete Announcement Modal */}
      <Modal
        open={deleteAnnTarget !== null}
        variant="warning"
        onClose={() => setDeleteAnnTarget(null)}
        title="Hapus Pengumuman"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteAnnTarget(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleteAnnSubmitting}
              onClick={() => void handleDeleteAnnouncement()}
            >
              Ya, Hapus
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Hapus pengumuman{' '}
          <strong className="text-[var(--color-text)]">{deleteAnnTarget?.title}</strong>?
        </p>
      </Modal>
    </div>
  );
}
