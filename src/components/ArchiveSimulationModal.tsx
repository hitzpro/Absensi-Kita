import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { useModalAnimation } from '../hooks/useModalAnimation';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { StoryIllustration } from './ui/StoryIllustration';
import { useToast } from './ui/Toast';
import {
  ASLAB_ALL_SHIFTS,
  evaluateShiftLateness,
  formatAslabCopyText,
  type AslabAttendanceEntry,
  type AslabDailyArchive,
  type AslabRole,
  type AslabShiftMember,
} from '../config/aslabConfig';

interface ArchiveSimulationModalProps {
  open: boolean;
  loading: boolean;
  error: string | null;
  archive: AslabDailyArchive | null;
  onClose: () => void;
  onDownload: (archive: AslabDailyArchive) => void;
}

interface SimulatedRow {
  memberId: number;
  name: string;
  code: string;
  checkInTime: string;
  shiftNumber: number;
  statusType: 'present' | 'late' | 'backup' | 'absent';
  statusLabel: string;
  role: AslabRole | '';
  rowLabel: string;
  isBackup: boolean;
  note: string;
  isAssigned: boolean;
}

function formatRoleLabel(role: AslabRole | '', rowLabel: string): string {
  if (role === 'PJ') return 'PJ';
  if (role === 'PJL') return 'PJL';
  if (role === 'PENILAI') {
    return rowLabel.trim() ? `Penilai · Baris ${rowLabel.trim()}` : 'Penilai';
  }
  return '—';
}

export function ArchiveSimulationModal({
  open,
  loading,
  error,
  archive,
  onClose,
  onDownload,
}: ArchiveSimulationModalProps) {
  const { pushToast } = useToast();
  const { rendered, backdropRef, panelRef } = useModalAnimation(open);
  const [selectedShift, setSelectedShift] = useState<number>(1);
  const [copied, setCopied] = useState(false);

  const savedShiftNumbers = useMemo(() => {
    if (!archive) return [];
    return Object.keys(archive.shifts || {})
      .map(Number)
      .filter((n) => Number.isFinite(n) && (archive.shifts[String(n)]?.members?.length || 0) > 0)
      .sort((a, b) => a - b);
  }, [archive]);

  useEffect(() => {
    if (!open || !archive) return;
    setCopied(false);
    if (savedShiftNumbers.length > 0) {
      setSelectedShift(savedShiftNumbers[0]);
    } else {
      setSelectedShift(1);
    }
  }, [open, archive, savedShiftNumbers]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  const currentShiftRecord = archive?.shifts?.[String(selectedShift)] || null;
  const currentShiftDef = useMemo(
    () => ASLAB_ALL_SHIFTS.find((s) => s.shiftNumber === selectedShift) || ASLAB_ALL_SHIFTS[0],
    [selectedShift]
  );

  const attendanceByMemberId = useMemo(() => {
    const map = new Map<number, AslabAttendanceEntry>();
    for (const entry of archive?.attendancesSnapshot || []) {
      map.set(entry.memberId, entry);
    }
    return map;
  }, [archive]);

  const simulatedRows = useMemo<SimulatedRow[]>(() => {
    if (!archive) return [];
    const assignedMembers: AslabShiftMember[] = currentShiftRecord?.members || [];
    const lateLimit = archive.lateLimitMinutes ?? 10;

    const rankRole = (r: AslabRole | '') => (r === 'PJ' ? 0 : r === 'PJL' ? 1 : r === 'PENILAI' ? 2 : 3);

    const rows: SimulatedRow[] = assignedMembers.map((m) => {
      const att = attendanceByMemberId.get(m.memberId);
      const checkInTime = m.checkInTime || att?.checkInTime || '';
      const evalRes = checkInTime
        ? evaluateShiftLateness(checkInTime, currentShiftDef, lateLimit)
        : { isLate: false, lateByMinutes: 0, checkedInAfterShift: false };

      let statusType: SimulatedRow['statusType'] = 'absent';
      let statusLabel = 'Belum Hadir';
      if (m.isBackup && !checkInTime) {
        statusType = 'backup';
        statusLabel = m.note?.trim() || 'Backup';
      } else if (checkInTime) {
        if (evalRes.isLate) {
          statusType = 'late';
          statusLabel = `Terlambat +${evalRes.lateByMinutes}m`;
        } else {
          statusType = 'present';
          statusLabel = 'Hadir';
        }
      }

      return {
        memberId: m.memberId,
        name: m.name,
        code: m.code || att?.code || '—',
        checkInTime,
        shiftNumber: selectedShift,
        statusType,
        statusLabel,
        role: m.role,
        rowLabel: m.rowLabel || '',
        isBackup: Boolean(m.isBackup),
        note: m.note || '',
        isAssigned: true,
      };
    });

    rows.sort((a, b) => {
      const roleDiff = rankRole(a.role) - rankRole(b.role);
      if (roleDiff !== 0) return roleDiff;
      return (a.rowLabel || '').localeCompare(b.rowLabel || '');
    });

    return rows;
  }, [archive, attendanceByMemberId, currentShiftDef, currentShiftRecord, selectedShift]);

  const roleSummary = useMemo(() => {
    const counts = { PJ: 0, PJL: 0, PENILAI: 0, BACKUP: 0 };
    for (const r of simulatedRows) {
      if (r.role === 'PJ') counts.PJ += 1;
      else if (r.role === 'PJL') counts.PJL += 1;
      else if (r.role === 'PENILAI') counts.PENILAI += 1;
      if (r.isBackup) counts.BACKUP += 1;
    }
    return counts;
  }, [simulatedRows]);

  const copyText = useMemo(() => (archive ? formatAslabCopyText(archive) : ''), [archive]);

  const handleCopy = async () => {
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      pushToast({ type: 'success', title: 'Hasil assign arsip disalin' });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      pushToast({ type: 'error', title: 'Gagal menyalin teks arsip' });
    }
  };

  if (!rendered) return null;

  return (
    <div
      ref={backdropRef}
      role="dialog"
      aria-modal="true"
      aria-label="Simulasi Tabel Assign Arsip"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-2 sm:p-4"
    >
      <div
        ref={panelRef}
        style={{ transformOrigin: 'center center' }}
        onClick={(e) => e.stopPropagation()}
        className="w-[96vw] h-[92vh] max-w-[1600px] rounded-[var(--radius-lg)] border border-[var(--color-border-strong)]/40 bg-[var(--color-bg)] shadow-2xl flex flex-col overflow-hidden text-left"
      >
        {/* Top Header */}
        <header className="shrink-0 px-5 py-4 bg-[var(--color-surface)] border-b border-[var(--color-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold tracking-tight text-[var(--color-text)] truncate">
                Simulasi Tabel Assign · {archive ? archive.dayLabel : 'Arsip Backup'}
              </h2>
              <Badge variant="neutral" label="Mode Simulasi (Read-only)" />
            </div>
            {archive && (
              <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                Tanggal <span className="font-mono font-semibold text-[var(--color-text)]">{archive.date}</span> ·{' '}
                {savedShiftNumbers.length} shift tersimpan · Batas keterlambatan{' '}
                <span className="font-mono">{archive.lateLimitMinutes}m</span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {archive && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onDownload(archive)}
              >
                <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Unduh JSON
              </Button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup simulasi arsip"
              className="inline-flex items-center justify-center w-9 h-9 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="h-full min-h-[300px] flex flex-col items-center justify-center gap-2 text-center">
              <p className="text-sm text-[var(--color-text-muted)]">Memuat simulasi data arsip...</p>
            </div>
          ) : error || !archive ? (
            <div className="h-full min-h-[300px] flex flex-col items-center justify-center gap-3 text-center">
              <StoryIllustration variant="error" className="w-44" />
              <div className="space-y-1">
                <p className="text-base font-semibold text-[var(--color-text)]">
                  Gagal Memuat Data Arsip
                </p>
                <p className="text-xs text-[var(--color-text-muted)] max-w-md">
                  {error || 'Data arsip tidak ditemukan atau tidak dapat dibaca.'}
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Shift Selector + Role Summary */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Pilih shift arsip"
                  className="flex flex-wrap items-center gap-2"
                >
                  {ASLAB_ALL_SHIFTS.map((s) => {
                    const hasData = (archive.shifts[String(s.shiftNumber)]?.members?.length || 0) > 0;
                    const active = selectedShift === s.shiftNumber;
                    return (
                      <button
                        key={s.shiftNumber}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedShift(s.shiftNumber)}
                        className={`px-3.5 py-2 rounded-[var(--radius-md)] border text-xs transition-colors cursor-pointer flex items-center gap-2 ${
                          active
                            ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)] font-semibold'
                            : hasData
                              ? 'bg-[var(--color-surface)] text-[var(--color-text)] border-[var(--color-border-strong)]/40 hover:bg-[var(--color-surface-muted)]'
                              : 'bg-[var(--color-bg)] text-[var(--color-text-subtle)] border-[var(--color-border)] hover:text-[var(--color-text)]'
                        }`}
                      >
                        <span>{s.label}</span>
                        <span
                          className={`text-[10px] font-mono ${
                            active ? 'opacity-80' : 'text-[var(--color-text-subtle)]'
                          }`}
                        >
                          {s.startTime}–{s.endTime}
                        </span>
                        {hasData && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                              active
                                ? 'bg-white/20 text-[var(--color-accent-text)]'
                                : 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]'
                            }`}
                          >
                            {archive.shifts[String(s.shiftNumber)].members.length}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {simulatedRows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-muted)]">
                      Baris praktikan:{' '}
                      <strong className="font-mono text-[var(--color-text)]">
                        {currentShiftRecord?.rowsCount ?? '-'}
                      </strong>
                    </span>
                    <Badge variant="success" label={`PJ: ${roleSummary.PJ}`} />
                    <Badge variant="warning" label={`PJL: ${roleSummary.PJL}`} />
                    <Badge variant="neutral" label={`Penilai: ${roleSummary.PENILAI}`} />
                    {roleSummary.BACKUP > 0 && (
                      <Badge variant="warning" label={`Backup: ${roleSummary.BACKUP}`} />
                    )}
                  </div>
                )}
              </div>

              {/* Simulated Assign Table (2-column split on wide screens when copyText exists) */}
              <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)] gap-5 items-start">
                <section className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--color-text)]">
                      Simulasi Asisten {currentShiftDef.label} ({currentShiftDef.startTime} –{' '}
                      {currentShiftDef.endTime})
                    </h3>
                    {currentShiftRecord?.savedAt && (
                      <span className="text-[11px] font-mono text-[var(--color-text-subtle)]">
                        Disimpan:{' '}
                        {new Date(currentShiftRecord.savedAt).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                  </div>

                  {simulatedRows.length === 0 ? (
                    <div className="py-12 px-4 flex flex-col items-center text-center gap-3 bg-[var(--color-bg)]">
                      <StoryIllustration variant="empty" className="w-36" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[var(--color-text)]">
                          Tidak Ada Data Assign di {currentShiftDef.label}
                        </p>
                        <p className="text-xs text-[var(--color-text-muted)] max-w-md">
                          Shift ini tidak memiliki penugasan yang tersimpan pada arsip tanggal{' '}
                          {archive.date}. Pilih shift lain yang memiliki angka di tab atas.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-x-auto bg-[var(--color-bg)]">
                      <table className="w-full text-left text-sm border-collapse">
                        <thead className="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
                          <tr>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">Asisten</th>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">
                              Jam Masuk & Shift
                            </th>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">Status</th>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap text-right">
                              Role & Penugasan
                            </th>
                          </tr>
                        </thead>
                        <tbody key={selectedShift} className="divide-y divide-[var(--color-border)]">
                          {simulatedRows.map((row, idx) => (
                            <tr
                              key={`${selectedShift}-${row.memberId}`}
                              style={{ animationDelay: `${Math.min(idx * 25, 250)}ms` }}
                              className="oa-row-stagger hover:bg-[var(--color-surface-muted)] transition-colors"
                            >
                              <td className="py-3 px-4">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-medium text-[var(--color-text)]">
                                    {row.name}
                                  </span>
                                  {row.code !== '—' && (
                                    <span className="text-[11px] font-mono text-[var(--color-text-subtle)]">
                                      {row.code}
                                    </span>
                                  )}
                                  {row.isBackup && (
                                    <Badge
                                      variant="warning"
                                      label={row.note || 'Backup'}
                                    />
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <span className="text-xs font-mono tabular-nums text-[var(--color-text-muted)]">
                                  {row.checkInTime
                                    ? `${row.checkInTime} · ${row.shiftNumber}`
                                    : '—'}
                                </span>
                              </td>
                              <td className="py-3 px-4">
                                {row.statusType === 'present' ? (
                                  <Badge variant="success" label="Hadir" />
                                ) : row.statusType === 'late' ? (
                                  <Badge variant="danger" label={row.statusLabel} />
                                ) : row.statusType === 'backup' ? (
                                  <Badge variant="warning" label="Backup" />
                                ) : (
                                  <Badge variant="neutral" label="Belum Hadir" />
                                )}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <Badge
                                  variant={
                                    row.role === 'PJ'
                                      ? 'success'
                                      : row.role === 'PJL'
                                        ? 'warning'
                                        : 'neutral'
                                  }
                                  label={formatRoleLabel(row.role, row.rowLabel)}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Right panel: Saved Assign Text Preview */}
                <section className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--color-text)]">
                      Teks Hasil Assign ({archive.dayLabel})
                    </h3>
                    {copyText && (
                      <Button size="sm" variant="outline" onClick={() => void handleCopy()}>
                        {copied ? (
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        {copied ? 'Disalin' : 'Salin'}
                      </Button>
                    )}
                  </div>
                  <div className="p-4 bg-[var(--color-bg)]">
                    {copyText ? (
                      <pre className="p-3.5 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-mono leading-relaxed whitespace-pre-wrap text-[var(--color-text)] select-all overflow-x-auto max-h-[55vh]">
                        {copyText}
                      </pre>
                    ) : (
                      <div className="py-8 flex flex-col items-center text-center gap-2.5">
                        <StoryIllustration variant="empty" className="w-28" />
                        <p className="text-xs text-[var(--color-text-muted)]">
                          Belum ada teks hasil assign pada arsip ini.
                        </p>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>

        {/* Bottom Footer */}
        <footer className="shrink-0 px-5 py-3 bg-[var(--color-surface)] border-t border-[var(--color-border)] flex items-center justify-between gap-3">
          <p className="text-xs text-[var(--color-text-muted)]">
            Tampilan ini hanya simulasi dari backup tersimpan dan tidak mengubah tabel Assign utama.
          </p>
          <Button size="sm" variant="outline" onClick={onClose}>
            Tutup Simulasi
          </Button>
        </footer>
      </div>
    </div>
  );
}
