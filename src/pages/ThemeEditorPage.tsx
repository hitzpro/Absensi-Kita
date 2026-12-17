import { useEffect, useState } from 'react';
import { Check, Copy, Monitor, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/ui/Toast';
import { useTheme } from '../theme/ThemeContext';
import type { SavedThemeVersion } from '../theme/themeConfig';

export function ThemeEditorPage() {
  const { pushToast } = useToast();
  const {
    versions,
    activeVersionId,
    isSaving,
    openEditorForVersion,
    openEditorForNew,
    activateSavedVersion,
    duplicateSavedVersion,
    deleteSavedVersion,
  } = useTheme();

  const [deleteTarget, setDeleteTarget] = useState<SavedThemeVersion | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const handleActivate = async (ver: SavedThemeVersion) => {
    try {
      await activateSavedVersion(ver.id);
      pushToast({ type: 'success', title: `"${ver.name}" diaktifkan` });
    } catch {
      pushToast({ type: 'error', title: 'Gagal mengaktifkan versi' });
    }
  };

  const handleDuplicate = async (ver: SavedThemeVersion) => {
    try {
      await duplicateSavedVersion(ver.id);
      pushToast({ type: 'success', title: 'Versi diduplikasi' });
    } catch {
      pushToast({ type: 'error', title: 'Gagal menduplikasi versi' });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteSavedVersion(deleteTarget.id);
      pushToast({ type: 'info', title: `"${deleteTarget.name}" dihapus` });
      setDeleteTarget(null);
    } catch {
      pushToast({ type: 'error', title: 'Gagal menghapus versi' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Editor Tampilan</h1>

        <Button
          size="sm"
          disabled={isMobile}
          title={isMobile ? 'Pembuatan tema baru hanya tersedia di desktop' : undefined}
          onClick={() => {
            if (!isMobile) openEditorForNew();
          }}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Buat Baru
        </Button>
      </div>

      {isMobile && (
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-xs text-[var(--color-text-muted)] text-left">
          <Monitor className="w-4 h-4 shrink-0 text-[var(--color-text-subtle)]" aria-hidden="true" />
          <span>Mode editor tersedia di layar desktop. Di perangkat mobile Anda tetap dapat memilih tema tersimpan.</span>
        </div>
      )}

      <Card title={`Daftar Versi Tersimpan (${versions.length})`}>
        <div className="divide-y divide-[var(--color-border)] border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-bg)]">
          {versions.map((ver) => {
            const isActive = ver.id === activeVersionId;
            const timeFormatted = new Date(ver.updatedAt).toLocaleString('id-ID', {
              day: '2-digit',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={ver.id}
                className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[var(--color-surface)] transition-colors"
              >
                <div className="min-w-0 space-y-1 text-left">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-semibold text-[var(--color-text)]">
                      {ver.name}
                    </span>
                    {isActive && <Badge variant="success" label="Aktif" />}
                  </div>

                  <p className="text-xs text-[var(--color-text-subtle)] tabular-nums">
                    Terakhir diupdate {timeFormatted}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!isActive && (
                    <Button
                      variant="primary"
                      size="sm"
                      loading={isSaving}
                      onClick={() => void handleActivate(ver)}
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      Pakai
                    </Button>
                  )}
                  {!isMobile && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openEditorForVersion(ver.id)}
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isSaving}
                        onClick={() => void handleDuplicate(ver)}
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        Duplikat
                      </Button>
                      {!isActive && versions.length > 1 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setDeleteTarget(ver)}
                          aria-label={`Hapus ${ver.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[var(--color-danger)]" aria-hidden="true" />
                          Hapus
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Modal
        open={deleteTarget !== null}
        variant="warning"
        onClose={() => setDeleteTarget(null)}
        title="Hapus Versi Tampilan?"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              Batal
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={isSaving}
              onClick={() => void confirmDelete()}
            >
              Ya, Hapus
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Hapus versi <strong className="text-[var(--color-text)]">{deleteTarget?.name}</strong>?
        </p>
      </Modal>
    </div>
  );
}
