import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Eye, EyeOff, PencilLine, Search, Trash2, Users } from 'lucide-react';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { apiRequest, ApiError } from '../services/api';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Modal } from './ui/Modal';
import { Pagination } from './ui/Pagination';
import { Table } from './ui/Table';
import { useToast } from './ui/Toast';

const PAGE_SIZE = 10;

interface MemberRow {
  id: number;
  name: string;
  code: string;
  isActive: boolean;
}

interface MemberAccountInfo {
  memberId: number;
  username: string;
  leaveQuota: number;
  classOrDept: string;
  advisorOrSupervisor: string;
}

interface AssistantItem {
  id: number;
  name: string;
  code: string;
  username: string;
  leaveQuota: number;
  classOrDept: string;
  advisorOrSupervisor: string;
  isActive: boolean;
}

type SortKey = 'name' | 'password';

export function AssistantsListTab({
  allMembers,
  onChanged,
}: {
  allMembers: MemberRow[];
  onChanged?: () => void;
}) {
  const { pushToast } = useToast();

  const [members, setMembers] = useState<MemberRow[]>(allMembers);
  const [accountMap, setAccountMap] = useState<Record<number, MemberAccountInfo>>({});
  const [loading, setLoading] = useState(false);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 400);
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  // Edit Name / Username modal
  const [editTarget, setEditTarget] = useState<AssistantItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [savingIdentity, setSavingIdentity] = useState(false);

  // Edit Password modal
  const [passwordTarget, setPasswordTarget] = useState<AssistantItem | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<AssistantItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setMembers(allMembers);
  }, [allMembers]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [accountsRes, membersRes] = await Promise.all([
        apiRequest<{ accounts: Record<number, MemberAccountInfo> }>('/members/accounts'),
        apiRequest<{ items?: MemberRow[] }>('/members?page=1&pageSize=200').catch(() => null),
      ]);
      setAccountMap(accountsRes.data.accounts || {});
      if (membersRes?.data?.items && Array.isArray(membersRes.data.items)) {
        setMembers(membersRes.data.items);
      }
    } catch {
      // Keep prop-supplied members if accounts request transiently fails
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const items = useMemo<AssistantItem[]>(() => {
    return members
      .map((m) => {
        const acc = accountMap[m.id];
        return {
          id: m.id,
          name: m.name,
          code: m.code,
          username: acc?.username || '',
          leaveQuota: acc?.leaveQuota ?? 12,
          classOrDept: acc?.classOrDept || '',
          advisorOrSupervisor: acc?.advisorOrSupervisor || '',
          isActive: m.isActive,
        };
      })
      .filter((item) => item.username.toLowerCase() !== 'admin');
  }, [members, accountMap]);

  const filteredSorted = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const filtered = q
      ? items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.username.toLowerCase().includes(q) ||
            item.code.toLowerCase().includes(q)
        )
      : items;

    const mult = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === 'password') {
        // Group accounts with usernames first/last consistently
        const ap = a.username ? 1 : 0;
        const bp = b.username ? 1 : 0;
        if (ap !== bp) return (ap - bp) * mult;
      }
      return a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }) * mult;
    });
  }, [debouncedSearch, items, sortDir, sortKey]);

  const totalPages = Math.max(1, Math.ceil(filteredSorted.length / PAGE_SIZE));

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pageRows = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredSorted.slice(start, start + PAGE_SIZE);
  }, [filteredSorted, page]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const openEditIdentity = (item: AssistantItem) => {
    setEditTarget(item);
    setEditName(item.name);
    setEditUsername(item.username);
  };

  const handleSaveIdentity = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;

    const cleanName = editName.trim().replace(/\s+/g, ' ');
    const cleanUsername = editUsername.trim();

    if (cleanName.length < 2) {
      pushToast({ type: 'warning', title: 'Nama minimal 2 karakter' });
      return;
    }
    if (cleanUsername && !/^[a-zA-Z0-9._-]{3,48}$/.test(cleanUsername)) {
      pushToast({
        type: 'warning',
        title: 'Username tidak valid',
        message: 'Gunakan 3–48 karakter (huruf, angka, titik, garis bawah/strip).',
      });
      return;
    }

    setSavingIdentity(true);
    try {
      if (cleanName !== editTarget.name) {
        await apiRequest(`/aslab/assistants/${editTarget.id}/name`, {
          method: 'PUT',
          body: { name: cleanName },
        });
      }
      if (cleanUsername && cleanUsername !== editTarget.username) {
        await apiRequest(`/members/${editTarget.id}/account`, {
          method: 'PUT',
          body: {
            username: cleanUsername,
            leaveQuota: editTarget.leaveQuota,
            classOrDept: editTarget.classOrDept,
            advisorOrSupervisor: editTarget.advisorOrSupervisor,
          },
        });
      }
      setMembers((prev) =>
        prev.map((m) => (m.id === editTarget.id ? { ...m, name: cleanName } : m))
      );
      if (cleanUsername) {
        setAccountMap((prev) => ({
          ...prev,
          [editTarget.id]: {
            memberId: editTarget.id,
            username: cleanUsername,
            leaveQuota: editTarget.leaveQuota,
            classOrDept: editTarget.classOrDept,
            advisorOrSupervisor: editTarget.advisorOrSupervisor,
          },
        }));
      }
      setEditTarget(null);
      pushToast({
        type: 'success',
        title: 'Data asisten diperbarui',
        message: `${cleanName}${cleanUsername ? ` (@${cleanUsername})` : ''} berhasil disimpan.`,
      });
      onChanged?.();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memperbarui data asisten',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingIdentity(false);
    }
  };

  const handleSavePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    if (newPassword.length < 4) {
      pushToast({ type: 'warning', title: 'Password baru minimal 4 karakter' });
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiRequest<{ pushSentCount?: number }>(
        `/aslab/assistants/${passwordTarget.id}/password`,
        {
          method: 'PUT',
          body: { password: newPassword },
        }
      );
      const pushCount = res.data?.pushSentCount ?? 0;
      pushToast({
        type: 'success',
        title: 'Password diperbarui',
        message:
          pushCount > 0
            ? `Password untuk ${passwordTarget.name} diubah & push notifikasi terkirim ke ${pushCount} perangkat.`
            : `Password untuk ${passwordTarget.name} diubah & notifikasi masuk ke kotak masuk asisten.`,
      });
      setPasswordTarget(null);
      setNewPassword('');
      setShowPassword(false);
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal memperbarui password',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await apiRequest<{ deleted: boolean; undoToken?: string | null }>(
        `/members/${deleteTarget.id}`,
        { method: 'DELETE' }
      );
      const undoToken = res.data?.undoToken || null;
      const deletedName = deleteTarget.name;
      setMembers((prev) => prev.filter((m) => m.id !== deleteTarget.id));
      setAccountMap((prev) => {
        const next = { ...prev };
        delete next[deleteTarget.id];
        return next;
      });
      pushToast(
        {
          type: 'success',
          title: 'Akun asisten dihapus',
          message: `${deletedName} berhasil dihapus dari daftar.`,
          action: undoToken
            ? {
                label: 'Urungkan',
                onClick: () => {
                  void (async () => {
                    try {
                      await apiRequest(`/undo/${encodeURIComponent(undoToken)}`, { method: 'POST' });
                      pushToast({
                        type: 'success',
                        title: 'Data dikembalikan',
                        message: `${deletedName} berhasil dipulihkan kembali.`,
                      });
                      await loadData();
                      onChanged?.();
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
      setDeleteTarget(null);
      onChanged?.();
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal menghapus asisten',
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div key="sched-assistants" className="oa-tab-panel space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
          <Users className="w-4 h-4 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
          <span>
            Total <strong className="font-semibold text-[var(--color-text)]">{filteredSorted.length}</strong> asisten
            terdaftar
          </span>
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="w-3.5 h-3.5 text-[var(--color-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari nama / username..."
            aria-label="Cari asisten"
            className="h-9 w-full pl-8 pr-3 text-xs bg-[var(--color-bg)] text-[var(--color-text)] border-[1.5px] border-[var(--color-border-strong)] rounded-[var(--radius-md)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-[var(--color-accent)]"
          />
        </div>
      </div>

      <Table<AssistantItem>
        rows={pageRows}
        rowKey={(row) => row.id}
        emptyText={loading ? 'Memuat daftar asisten...' : 'Tidak ada akun asisten yang sesuai.'}
        columns={[
          {
            key: 'name',
            header: 'Nama / Username',
            sortable: true,
            sortDirection: sortKey === 'name' ? sortDir : null,
            onSort: () => handleSort('name'),
            render: (row) => (
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium text-[var(--color-text)] truncate min-w-0">{row.name}</p>
                <button
                  type="button"
                  onClick={() => openEditIdentity(row)}
                  title={`Edit nama / username ${row.name}`}
                  aria-label={`Edit nama atau username ${row.name}`}
                  className="oa-press w-7 h-7 rounded-[var(--radius-sm)] border border-[var(--color-border)] inline-flex items-center justify-center text-[var(--color-text-muted)] hover:text-[var(--color-accent)] hover:border-[var(--color-accent)]/40 hover:bg-[var(--color-accent)]/10 transition-colors cursor-pointer shrink-0"
                >
                  <PencilLine className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ),
          },
          {
            key: 'password',
            header: 'Password',
            sortable: true,
            sortDirection: sortKey === 'password' ? sortDir : null,
            onSort: () => handleSort('password'),
            render: (row) => (
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs tracking-widest text-[var(--color-text-muted)] select-none">
                  ••••••••
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPasswordTarget(row);
                    setNewPassword('');
                    setShowPassword(false);
                  }}
                  title={`Edit password ${row.name}`}
                  aria-label={`Edit password ${row.name}`}
                  className="oa-press w-7 h-7 rounded-[var(--radius-sm)] border border-[var(--color-border)] inline-flex items-center justify-center text-[var(--color-text-muted)] hover:text-[var(--color-accent)] hover:border-[var(--color-accent)]/40 hover:bg-[var(--color-accent)]/10 transition-colors cursor-pointer shrink-0"
                >
                  <PencilLine className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ),
          },
          {
            key: 'actions',
            header: 'Aksi',
            align: 'right',
            render: (row) => (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeleteTarget(row)}
                aria-label={`Hapus akun ${row.name}`}
                className="text-[var(--color-danger)] border-[var(--color-danger-border)] hover:bg-[var(--color-danger-soft)] !h-8 !px-2.5"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Hapus</span>
              </Button>
            ),
          },
        ]}
      />

      <Pagination
        page={page}
        pageSize={PAGE_SIZE}
        total={filteredSorted.length}
        onPageChange={setPage}
      />

      {/* Modal: Edit Nama & Username */}
      <Modal
        open={Boolean(editTarget)}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!savingIdentity) setEditTarget(null);
        }}
        title="Edit Nama / Nama Pengguna"
        description={editTarget ? `Perbarui identitas akun ${editTarget.name}.` : undefined}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingIdentity}
              onClick={() => setEditTarget(null)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              loading={savingIdentity}
              onClick={(e) => void handleSaveIdentity(e as unknown as FormEvent)}
            >
              Simpan Perubahan
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSaveIdentity(e)} className="space-y-3 text-left">
          <Input
            label="Nama Asisten"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Contoh: Marsel Pratama"
            required
          />
          <Input
            label="Nama Pengguna"
            value={editUsername}
            onChange={(e) => setEditUsername(e.target.value)}
            placeholder="Contoh: marsel"
            hint="Kosongkan jika belum ingin mengubah nama pengguna."
          />
        </form>
      </Modal>

      {/* Modal: Edit Password */}
      <Modal
        open={Boolean(passwordTarget)}
        variant="info"
        mode="dialog"
        onClose={() => {
          if (!savingPassword) setPasswordTarget(null);
        }}
        title="Edit Kata Sandi Asisten"
        description={
          passwordTarget ? `Atur kata sandi baru untuk ${passwordTarget.name}.` : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={savingPassword}
              onClick={() => setPasswordTarget(null)}
            >
              Batal
            </Button>
            <Button
              size="sm"
              loading={savingPassword}
              onClick={(e) => void handleSavePassword(e as unknown as FormEvent)}
            >
              Simpan Password
            </Button>
          </>
        }
      >
        <form onSubmit={(e) => void handleSavePassword(e)} className="space-y-3 text-left">
          <div className="relative">
            <Input
              label="Password Baru"
              type={showPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimal 4 karakter"
              className="pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
              className="absolute right-2.5 top-[34px] text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer p-1"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Konfirmasi Hapus Asisten */}
      <Modal
        open={Boolean(deleteTarget)}
        variant="error"
        mode="dialog"
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Hapus Akun Asisten?"
        description={
          deleteTarget
            ? `Akun ${deleteTarget.name} beserta jadwal dan riwayat terkait akan dihapus permanen.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Ya, Hapus Akun
            </Button>
          </>
        }
      >
        <p className="text-xs text-[var(--color-text-muted)] leading-relaxed text-left">
          Tindakan ini tidak dapat dibatalkan. Pastikan asisten{' '}
          <strong className="text-[var(--color-text)]">{deleteTarget?.name}</strong> memang sudah
          tidak aktif.
        </p>
      </Modal>
    </div>
  );
}
