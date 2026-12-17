import { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Table } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import {
  SOP_CATEGORY_LABELS,
  WEEKDAY_OPTIONS,
  type ScheduleSopConfig,
  type SopRuleCategory,
  type SopRuleItem,
  type WeekdayKey,
} from '../config/scheduleSopConfig';

export interface ScheduleSopPageProps {
  config: ScheduleSopConfig;
  saving: boolean;
  onChange: (next: ScheduleSopConfig) => void;
  onSave: () => Promise<void>;
}

type ScheduleSopTab = 'schedule' | 'sop' | 'violations';

const DEMO_VIOLATIONS = [
  {
    id: 1,
    date: 'Jumat, 11 Des 2026',
    name: 'Andi Wijaya',
    rule: 'Terlambat Ringan (+27 mnt)',
    points: 5,
    status: 'recorded' as const,
  },
  {
    id: 2,
    date: 'Kamis, 10 Des 2026',
    name: 'Raka Pratama',
    rule: 'Alpha',
    points: 25,
    status: 'action' as const,
  },
  {
    id: 3,
    date: 'Rabu, 09 Des 2026',
    name: 'Andi Wijaya',
    rule: 'Lupa Absen Pulang',
    points: 10,
    status: 'action' as const,
  },
];

export function ScheduleSopPage({
  config,
  saving,
  onChange,
  onSave,
}: ScheduleSopPageProps) {
  const { pushToast } = useToast();
  const [activeTab, setActiveTab] = useState<ScheduleSopTab>('schedule');
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<SopRuleCategory>('custom');
  const [newThreshold, setNewThreshold] = useState('');
  const [newSanction, setNewSanction] = useState('');
  const [newPoints, setNewPoints] = useState('10');

  const updateScheduleField = <K extends keyof ScheduleSopConfig['schedule']>(
    key: K,
    value: ScheduleSopConfig['schedule'][K]
  ) => {
    onChange({
      ...config,
      schedule: {
        ...config.schedule,
        [key]: value,
      },
    });
  };

  const toggleDay = (dayKey: WeekdayKey) => {
    onChange({
      ...config,
      schedule: {
        ...config.schedule,
        activeDays: {
          ...config.schedule.activeDays,
          [dayKey]: !config.schedule.activeDays[dayKey],
        },
      },
    });
  };

  const toggleRuleActive = (ruleId: string) => {
    onChange({
      ...config,
      sopRules: config.sopRules.map((r) =>
        r.id === ruleId ? { ...r, active: !r.active } : r
      ),
    });
  };

  const deleteRule = (ruleId: string) => {
    onChange({
      ...config,
      sopRules: config.sopRules.filter((r) => r.id !== ruleId),
    });
    pushToast({ type: 'info', title: 'Aturan dihapus dari draf' });
  };

  const handleAddRule = () => {
    if (!newTitle.trim()) {
      pushToast({ type: 'warning', title: 'Nama aturan wajib diisi' });
      return;
    }
    const parsedPoints = Math.max(0, Math.min(1000, Number(newPoints) || 0));
    const nextRule: SopRuleItem = {
      id: `sop-${Date.now()}`,
      title: newTitle.trim(),
      category: newCategory,
      threshold: newThreshold.trim() || 'Sesuai aturan',
      sanction: newSanction.trim() || 'Catatan SOP',
      points: parsedPoints,
      active: true,
    };

    onChange({
      ...config,
      sopRules: [...config.sopRules, nextRule],
    });
    setNewTitle('');
    setNewCategory('custom');
    setNewThreshold('');
    setNewSanction('');
    setNewPoints('10');
    setAddModalOpen(false);
    pushToast({ type: 'success', title: 'Aturan SOP ditambahkan' });
  };

  const handleSaveClick = async () => {
    try {
      await onSave();
      pushToast({
        type: 'success',
        title: 'Jadwal & SOP disimpan',
      });
    } catch {
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan Jadwal & SOP',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header: Title Left, Tab Switch Right */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Jadwal & SOP</h1>

        <div
          role="tablist"
          aria-label="Tab Jadwal dan SOP"
          className="inline-flex items-center gap-1 p-1 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
        >
          {(
            [
              ['schedule', 'Jadwal'],
              ['sop', 'Aturan SOP'],
              ['violations', 'Pelanggaran'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === id
                  ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: JADWAL — Vertical Categories + Bottom-Right Save Button */}
      {activeTab === 'schedule' && (
        <Card>
          <div className="flex flex-col divide-y divide-[var(--color-border)] text-left">
            {/* Kategori 1: Hari Aktif */}
            <section className="pb-6 space-y-3">
              <h2 className="text-base font-semibold tracking-tight text-[var(--color-text)]">
                Hari Aktif
              </h2>
              <div className="flex flex-wrap gap-2">
                {WEEKDAY_OPTIONS.map((day) => {
                  const active = Boolean(config.schedule.activeDays[day.key]);
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => toggleDay(day.key)}
                      className={`w-12 py-2 text-xs font-medium border rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                          : 'bg-[var(--color-bg)] text-[var(--color-text-muted)] border-[var(--color-border)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)]'
                      }`}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Kategori 2: Kelola Waktu (2x2 Grid) */}
            <section className="py-6 space-y-4">
              <h2 className="text-base font-semibold tracking-tight text-[var(--color-text)]">
                Kelola Waktu
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
                <Input
                  label="Buka"
                  type="time"
                  value={config.schedule.openTime}
                  onChange={(e) => updateScheduleField('openTime', e.target.value)}
                />
                <Input
                  label="Tutup"
                  type="time"
                  value={config.schedule.closeTime}
                  onChange={(e) => updateScheduleField('closeTime', e.target.value)}
                />
                <Input
                  label="Masuk"
                  type="time"
                  value={config.schedule.workStartTime}
                  onChange={(e) => updateScheduleField('workStartTime', e.target.value)}
                />
                <Input
                  label="Toleransi Terlambat (menit)"
                  type="number"
                  min={0}
                  max={240}
                  value={String(config.schedule.lateToleranceMinutes)}
                  onChange={(e) =>
                    updateScheduleField(
                      'lateToleranceMinutes',
                      Math.max(0, Math.min(240, Number(e.target.value) || 0))
                    )
                  }
                />
              </div>
            </section>

            {/* Kategori 3: Mode Libur */}
            <section className="pt-6 space-y-4">
              <h2 className="text-base font-semibold tracking-tight text-[var(--color-text)]">
                Mode Libur
              </h2>
              <div className="space-y-4 max-w-2xl">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-sm font-medium text-[var(--color-text)]">
                    Mode Libur / Tutup
                  </span>
                  <input
                    type="checkbox"
                    checked={config.schedule.isHolidayOverride}
                    onChange={(e) => updateScheduleField('isHolidayOverride', e.target.checked)}
                    className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
                  />
                </label>

                <Input
                  label="Keterangan Libur"
                  value={config.schedule.holidayNote}
                  onChange={(e) => updateScheduleField('holidayNote', e.target.value)}
                  placeholder="Hari Libur Nasional"
                />

                <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
                  <span className="text-sm text-[var(--color-text-muted)]">
                    Kunci PIN saat libur / tutup
                  </span>
                  <input
                    type="checkbox"
                    checked={config.schedule.enforceClosedState}
                    onChange={(e) => updateScheduleField('enforceClosedState', e.target.checked)}
                    className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
                  />
                </label>
              </div>
            </section>
          </div>

          <div className="flex justify-end pt-6 mt-6 border-t border-[var(--color-border)]">
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              onClick={() => void handleSaveClick()}
            >
              <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
              Simpan
            </Button>
          </div>
        </Card>
      )}

      {/* TAB 2: ATURAN SOP */}
      {activeTab === 'sop' && (
        <Card
          title="Aturan SOP"
          action={
            <Button size="sm" onClick={() => setAddModalOpen(true)}>
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              Tambah Aturan
            </Button>
          }
        >
          <Table
            rows={config.sopRules}
            rowKey={(r) => r.id}
            emptyText="Belum ada aturan SOP."
            columns={[
              {
                key: 'active',
                header: 'Aktif',
                render: (r) => (
                  <input
                    type="checkbox"
                    aria-label={`Aktifkan ${r.title}`}
                    checked={r.active}
                    onChange={() => toggleRuleActive(r.id)}
                    className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
                  />
                ),
              },
              {
                key: 'title',
                header: 'Aturan',
                render: (r) => (
                  <span className={r.active ? 'font-medium' : 'text-[var(--color-text-subtle)]'}>
                    {r.title}
                  </span>
                ),
              },
              { key: 'threshold', header: 'Batas', render: (r) => r.threshold },
              { key: 'sanction', header: 'Sanksi', render: (r) => r.sanction },
              {
                key: 'points',
                header: 'Poin',
                align: 'right',
                render: (r) => <span className="font-mono font-semibold">+{r.points}</span>,
              },
              {
                key: 'delete',
                header: '',
                align: 'right',
                render: (r) => (
                  <Button variant="ghost" size="sm" onClick={() => deleteRule(r.id)}>
                    <Trash2 className="w-4 h-4 text-[var(--color-danger)]" aria-hidden="true" />
                  </Button>
                ),
              },
            ]}
          />
          <div className="flex justify-end pt-5 mt-5 border-t border-[var(--color-border)]">
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              onClick={() => void handleSaveClick()}
            >
              <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
              Simpan
            </Button>
          </div>
        </Card>
      )}

      {/* TAB 3: PELANGGARAN */}
      {activeTab === 'violations' && (
        <Card title="Daftar Pelanggaran">
          <Table
            rows={DEMO_VIOLATIONS}
            rowKey={(r) => r.id}
            columns={[
              { key: 'date', header: 'Hari & Tanggal', render: (r) => r.date },
              { key: 'name', header: 'Anggota', render: (r) => <span className="font-medium">{r.name}</span> },
              { key: 'rule', header: 'Pelanggaran', render: (r) => r.rule },
              {
                key: 'points',
                header: 'Poin',
                align: 'right',
                render: (r) => <span className="font-mono font-semibold">+{r.points}</span>,
              },
              {
                key: 'status',
                header: 'Status',
                render: (r) =>
                  r.status === 'recorded' ? (
                    <Badge variant="warning" label="Tercatat" />
                  ) : (
                    <Badge variant="danger" label="Tindak Lanjut" />
                  ),
              },
            ]}
          />
        </Card>
      )}

      <Modal
        open={addModalOpen}
        mode="drawer"
        variant="info"
        onClose={() => setAddModalOpen(false)}
        title="Tambah Aturan SOP"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setAddModalOpen(false)}>
              Batal
            </Button>
            <Button size="sm" onClick={handleAddRule}>
              Tambahkan
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-left">
          <Input
            label="Nama Aturan"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Terlambat Berulang"
          />
          <div>
            <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-1.5">
              Kategori
            </label>
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as SopRuleCategory)}
              className="w-full h-10 px-3 text-sm bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-md)]"
            >
              {(Object.keys(SOP_CATEGORY_LABELS) as SopRuleCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {SOP_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Batas"
              value={newThreshold}
              onChange={(e) => setNewThreshold(e.target.value)}
              placeholder="> 3x / bulan"
            />
            <Input
              label="Poin"
              type="number"
              min={0}
              max={1000}
              value={newPoints}
              onChange={(e) => setNewPoints(e.target.value)}
            />
          </div>
          <Input
            label="Sanksi"
            value={newSanction}
            onChange={(e) => setNewSanction(e.target.value)}
            placeholder="Surat Peringatan 1"
          />
        </div>
      </Modal>
    </div>
  );
}
