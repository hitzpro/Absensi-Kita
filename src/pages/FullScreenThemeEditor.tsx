import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Eye,
  Moon,
  RotateCcw,
  Save,
  Sun,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { LiveClock } from '../components/ui/LiveClock';
import { Modal } from '../components/ui/Modal';
import { PinPad } from '../components/ui/PinPad';
import { Table } from '../components/ui/Table';
import { useToast } from '../components/ui/Toast';
import { useTheme } from '../theme/ThemeContext';
import {
  DEFAULT_THEME_CONFIG,
  THEME_PRESETS,
  type ThemeConfig,
} from '../theme/themeConfig';

type EditorTab = 'appearance' | 'typography' | 'content';
type PreviewStage = 'admin' | 'kiosk';

const EDITOR_PRESET_KEYS = [
  'wireframe-mono',
  'slate-corporate',
  'high-contrast',
] as const;

const DISPLAY_FONTS: ThemeConfig['displayFont'][] = [
  'Plus Jakarta Sans',
  'Outfit',
  'Bricolage Grotesque',
  'Manrope',
  'JetBrains Mono',
];

const BODY_FONTS: ThemeConfig['bodyFont'][] = [
  'DM Sans',
  'Plus Jakarta Sans',
  'Manrope',
  'Public Sans',
];

export function FullScreenThemeEditor() {
  const { pushToast } = useToast();
  const {
    editorSession,
    isEditorDirty,
    isSaving,
    updateEditorName,
    updateEditorConfig,
    closeEditorDiscard,
    saveEditorVersion,
  } = useTheme();

  const [editorTab, setEditorTab] = useState<EditorTab>('appearance');
  const [previewStage, setPreviewStage] = useState<PreviewStage>('admin');
  const [samplePin, setSamplePin] = useState('12');

  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [unsavedModalOpen, setUnsavedModalOpen] = useState(false);
  const saveMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!saveMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (saveMenuRef.current && !saveMenuRef.current.contains(e.target as Node)) {
        setSaveMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    return () => window.removeEventListener('mousedown', handleOutsideClick);
  }, [saveMenuOpen]);

  if (!editorSession) return null;

  const cfg = editorSession.draft.config;

  const applyPreset = (presetKey: (typeof EDITOR_PRESET_KEYS)[number]) => {
    const preset = THEME_PRESETS[presetKey];
    updateEditorConfig((prev) => ({
      ...prev,
      ...preset.patch,
      colors: {
        ...prev.colors,
        ...(preset.patch.colors || {}),
      },
    }));
  };

  const setColor = (key: keyof ThemeConfig['colors'], value: string) => {
    updateEditorConfig((prev) => ({
      ...prev,
      presetId: 'custom',
      colors: {
        ...prev.colors,
        [key]: value,
      },
    }));
  };

  const handleBackClick = () => {
    if (isEditorDirty) {
      setUnsavedModalOpen(true);
      return;
    }
    closeEditorDiscard();
  };

  const handleSave = async (activate: boolean) => {
    setSaveMenuOpen(false);
    try {
      await saveEditorVersion(activate);
      pushToast({
        type: 'success',
        title: activate ? 'Disimpan & digunakan' : 'Disimpan ke daftar',
      });
    } catch {
      pushToast({ type: 'error', title: 'Gagal menyimpan tampilan' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-surface)] text-[var(--color-text)]">
      {/* Dedicated Full-Screen Editor Navbar */}
      <header className="sticky top-0 z-40 h-14 bg-[var(--color-bg)] border-b border-[var(--color-border)] px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleBackClick}
            aria-label="Kembali"
            title="Kembali"
            className="w-9 h-9 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="hidden sm:flex items-center gap-2 min-w-0 pl-2 border-l border-[var(--color-border)]">
            <input
              type="text"
              value={editorSession.draft.name}
              onChange={(e) => updateEditorName(e.target.value)}
              aria-label="Nama versi tampilan"
              className="h-8 px-2.5 text-sm font-semibold bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-sm)] text-[var(--color-text)] w-52 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
            />
            {isEditorDirty && (
              <span className="text-xs text-[var(--color-warning)] font-medium whitespace-nowrap">
                Belum disimpan
              </span>
            )}
          </div>
        </div>

        {/* Split Save Button with Chevron */}
        <div className="relative flex items-center shrink-0" ref={saveMenuRef}>
          <div className="inline-flex items-stretch rounded-[var(--radius-md)] overflow-hidden border border-[var(--color-accent)]">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSave(true)}
              className="inline-flex flex-row items-center gap-2 h-9 px-3.5 text-xs font-semibold bg-[var(--color-accent)] text-[var(--color-accent-text)] hover:bg-[var(--color-accent-hover)] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              {isSaving ? 'Menyimpan...' : 'Simpan & Gunakan'}
            </button>
            <button
              type="button"
              disabled={isSaving}
              aria-label="Opsi penyimpanan"
              aria-expanded={saveMenuOpen}
              onClick={() => setSaveMenuOpen((o) => !o)}
              className="inline-flex items-center justify-center w-8 h-9 bg-[var(--color-accent)] text-[var(--color-accent-text)] border-l border-[var(--color-bg)]/20 hover:bg-[var(--color-accent-hover)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {saveMenuOpen && (
            <div className="absolute right-0 top-10 z-50 w-56 bg-[var(--color-bg)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)] shadow-lg p-1">
              <button
                type="button"
                onClick={() => void handleSave(true)}
                className="w-full text-left px-3 py-2 text-xs font-medium rounded-[var(--radius-sm)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 text-[var(--color-success)]" aria-hidden="true" />
                Simpan & Gunakan
              </button>
              <button
                type="button"
                onClick={() => void handleSave(false)}
                className="w-full text-left px-3 py-2 text-xs font-medium rounded-[var(--radius-sm)] hover:bg-[var(--color-surface-muted)] flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                Simpan Saja
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Editor Body */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5 space-y-4">
          <div className="sm:hidden">
            <Input
              label="Nama Versi"
              value={editorSession.draft.name}
              onChange={(e) => updateEditorName(e.target.value)}
            />
          </div>

          {/* 3 Clean Editor Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
            {(
              [
                ['appearance', 'Tampilan & Navigasi'],
                ['typography', 'Font & Warna'],
                ['content', 'Konten & Jam'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setEditorTab(key)}
                className={`px-2.5 py-2 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer truncate ${
                  editorTab === key
                    ? 'bg-[var(--color-bg)] text-[var(--color-text)] font-semibold shadow-sm'
                    : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* TAB 1: TAMPILAN & NAVIGASI */}
          {editorTab === 'appearance' && (
            <Card
              title="Tampilan & Navigasi"
              layoutPreset="classic"
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => updateEditorConfig(() => DEFAULT_THEME_CONFIG)}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Bawaan
                </Button>
              }
            >
              <div className="space-y-5 text-left">
                {/* Dark Mode Switch */}
                <div className="flex items-center justify-between gap-4 p-3 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-surface)]">
                  <div className="flex items-center gap-2.5">
                    {cfg.darkMode ? (
                      <Moon className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Sun className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span className="text-sm font-medium">Mode Gelap</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={cfg.darkMode}
                    onClick={() =>
                      updateEditorConfig((prev) => ({
                        ...prev,
                        presetId: 'custom',
                        darkMode: !prev.darkMode,
                      }))
                    }
                    className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] border cursor-pointer ${
                      cfg.darkMode
                        ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                        : 'bg-[var(--color-bg)] text-[var(--color-text)] border-[var(--color-border)]'
                    }`}
                  >
                    {cfg.darkMode ? 'Aktif' : 'Nonaktif'}
                  </button>
                </div>

                {/* 3 Theme Presets */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-[var(--color-text-muted)]">
                    Preset Tema
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {EDITOR_PRESET_KEYS.map((key) => {
                      const preset = THEME_PRESETS[key];
                      const active = cfg.presetId === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => applyPreset(key)}
                          className={`text-left px-3.5 py-2.5 border rounded-[var(--radius-md)] transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            active
                              ? 'border-[var(--color-border-strong)] bg-[var(--color-surface-muted)]'
                              : 'border-[var(--color-border)] bg-[var(--color-bg)] hover:bg-[var(--color-surface)]'
                          }`}
                        >
                          <span className="text-sm font-medium">{preset.name}</span>
                          {active && <Badge variant="success" label="Dipilih" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Navigation Mode: Sidebar vs Bottom Nav */}
                <div className="pt-4 border-t border-[var(--color-border)] space-y-2">
                  <label className="block text-xs font-semibold text-[var(--color-text-muted)]">
                    Mode Navigasi
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateEditorConfig((p) => ({
                          ...p,
                          navMode: 'sidebar',
                        }))
                      }
                      className={`px-3 py-2.5 text-xs font-medium border rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                        cfg.navMode === 'sidebar'
                          ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                          : 'bg-[var(--color-bg)] text-[var(--color-text)] border-[var(--color-border)] hover:bg-[var(--color-surface)]'
                      }`}
                    >
                      Sidebar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateEditorConfig((p) => ({
                          ...p,
                          navMode: 'capsule',
                          capsulePosition: 'bottom',
                        }))
                      }
                      className={`px-3 py-2.5 text-xs font-medium border rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                        cfg.navMode === 'capsule'
                          ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)]'
                          : 'bg-[var(--color-bg)] text-[var(--color-text)] border-[var(--color-border)] hover:bg-[var(--color-surface)]'
                      }`}
                    >
                      Bottom Nav
                    </button>
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* TAB 2: FONT & WARNA */}
          {editorTab === 'typography' && (
            <Card title="Font & Warna" layoutPreset="classic">
              <div className="space-y-4 text-left">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--color-text-muted)] mb-1.5">
                      Huruf Judul
                    </label>
                    <select
                      value={cfg.displayFont}
                      onChange={(e) =>
                        updateEditorConfig((p) => ({
                          ...p,
                          displayFont: e.target.value as ThemeConfig['displayFont'],
                        }))
                      }
                      className="w-full h-9 px-2.5 text-xs bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-sm)]"
                    >
                      {DISPLAY_FONTS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[var(--color-text-muted)] mb-1.5">
                      Huruf Isi
                    </label>
                    <select
                      value={cfg.bodyFont}
                      onChange={(e) =>
                        updateEditorConfig((p) => ({
                          ...p,
                          bodyFont: e.target.value as ThemeConfig['bodyFont'],
                        }))
                      }
                      className="w-full h-9 px-2.5 text-xs bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-sm)]"
                    >
                      {BODY_FONTS.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pt-2 border-t border-[var(--color-border)] grid grid-cols-3 gap-2.5">
                  {(
                    [
                      ['accent', 'Aksen'],
                      ['bg', 'Latar Card'],
                      ['surface', 'Halaman'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block space-y-1">
                      <span className="text-[11px] text-[var(--color-text-muted)]">{label}</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={cfg.colors[key]}
                          onChange={(e) => setColor(key, e.target.value)}
                          className="w-8 h-8 p-0 border border-[var(--color-border)] rounded cursor-pointer"
                        />
                        <span className="text-[11px] font-mono uppercase">{cfg.colors[key]}</span>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="pt-2 border-t border-[var(--color-border)] grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(
                    [
                      ['headingPrimary', 'Judul Utama'],
                      ['headingSection', 'Judul Kartu'],
                      ['headingSub', 'Subjudul'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="block space-y-1">
                      <span className="text-[11px] text-[var(--color-text-muted)]">{label}</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={cfg.colors[key]}
                          onChange={(e) => setColor(key, e.target.value)}
                          className="w-8 h-8 p-0 border border-[var(--color-border)] rounded cursor-pointer"
                        />
                        <span className="text-[11px] font-mono uppercase">{cfg.colors[key]}</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            </Card>
          )}

          {/* TAB 3: KONTEN & JAM */}
          {editorTab === 'content' && (
            <Card title="Konten & Jam" layoutPreset="classic">
              <div className="space-y-5 text-left">
                {/* Clock Format Only (24h / 12h) */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-[var(--color-text-muted)]">
                    Format Jam
                  </span>
                  <div className="inline-flex items-center gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
                    {(
                      [
                        ['24h', '24 Jam'],
                        ['12h', '12 Jam'],
                      ] as const
                    ).map(([fmt, label]) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() =>
                          updateEditorConfig((p) => ({
                            ...p,
                            clockFormat: fmt,
                          }))
                        }
                        className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
                          cfg.clockFormat === fmt
                            ? 'bg-[var(--color-bg)] text-[var(--color-text)] font-semibold shadow-sm'
                            : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Admin Menu Management */}
                <div className="pt-4 border-t border-[var(--color-border)] space-y-2.5">
                  <p className="text-xs font-semibold text-[var(--color-text-muted)]">
                    Menu Panel Admin
                  </p>
                  {cfg.sidebarItems.map((item, idx) => (
                    <div key={item.id} className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={item.visible}
                        disabled={item.id === 'theme'}
                        onChange={(e) =>
                          updateEditorConfig((p) => ({
                            ...p,
                            sidebarItems: p.sidebarItems.map((si, i) =>
                              i === idx ? { ...si, visible: e.target.checked } : si
                            ),
                          }))
                        }
                        className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer disabled:opacity-50"
                      />
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) =>
                          updateEditorConfig((p) => ({
                            ...p,
                            sidebarItems: p.sidebarItems.map((si, i) =>
                              i === idx ? { ...si, label: e.target.value } : si
                            ),
                          }))
                        }
                        className="flex-1 h-8 px-2.5 text-xs bg-[var(--color-bg)] border border-[var(--color-border)] rounded-[var(--radius-sm)]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          )}
        </div>

        {/* Live Preview Column (Panel Admin & Kiosk only, without orgTitle) */}
        <div className="xl:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
              <Eye className="w-4 h-4" aria-hidden="true" />
              <span>Pratinjau Live</span>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[var(--color-surface-muted)] rounded-[var(--radius-md)]">
              {(
                [
                  ['admin', 'Panel Admin'],
                  ['kiosk', 'Kiosk'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPreviewStage(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] cursor-pointer whitespace-nowrap ${
                    previewStage === key
                      ? 'bg-[var(--color-bg)] text-[var(--color-text)] shadow-sm'
                      : 'text-[var(--color-text-muted)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {previewStage === 'admin' && (
            <Card>
              <div className="space-y-5">
                <div className="flex items-center justify-end pb-3 border-b border-[var(--color-border)]">
                  <LiveClock compact />
                </div>

                <div className="grid grid-cols-3 gap-3 text-left">
                  <div className="p-3 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-surface)]">
                    <p className="text-xs text-[var(--color-text-muted)]">Hadir</p>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums">42</p>
                  </div>
                  <div className="p-3 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-surface)]">
                    <p className="text-xs text-[var(--color-text-muted)]">Belum Hadir</p>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums">8</p>
                  </div>
                  <div className="p-3 border border-[var(--color-border)] rounded-[var(--radius-md)] bg-[var(--color-surface)]">
                    <p className="text-xs text-[var(--color-text-muted)]">Terlambat</p>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums">3</p>
                  </div>
                </div>

                <Table
                  rows={[
                    { id: 1, name: 'Budi Santoso', time: '07:58', status: 'on_time' },
                    { id: 2, name: 'Andi Wijaya', time: '08:27', status: 'late' },
                  ]}
                  rowKey={(r) => r.id}
                  columns={[
                    { key: 'name', header: 'Anggota', render: (r) => r.name },
                    { key: 'time', header: 'Jam', align: 'right', render: (r) => r.time },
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

                <div className="flex flex-wrap gap-2">
                  <Button size="sm">Simpan</Button>
                  <Button size="sm" variant="outline">
                    Batal
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {previewStage === 'kiosk' && (
            <Card>
              <div className="py-4 space-y-6">
                <LiveClock />
                <PinPad
                  value={samplePin}
                  onChange={setSamplePin}
                  onSubmit={() => setSamplePin('')}
                />
              </div>
            </Card>
          )}
        </div>
      </div>

      <Modal
        open={unsavedModalOpen}
        variant="warning"
        onClose={() => setUnsavedModalOpen(false)}
        title="Perubahan Belum Disimpan"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setUnsavedModalOpen(false)}>
              Lanjut Edit
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setUnsavedModalOpen(false);
                closeEditorDiscard();
                pushToast({ type: 'info', title: 'Perubahan dibatalkan' });
              }}
            >
              Buang
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={isSaving}
              onClick={() => {
                setUnsavedModalOpen(false);
                void handleSave(true);
              }}
            >
              Simpan & Gunakan
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--color-text-muted)]">
          Simpan perubahan pada <strong className="text-[var(--color-text)]">{editorSession.draft.name}</strong> sebelum keluar?
        </p>
      </Modal>
    </div>
  );
}
