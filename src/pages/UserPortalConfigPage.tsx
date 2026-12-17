import { Save } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useToast } from '../components/ui/Toast';
import {
  buildDefaultFeaturesMap,
  PORTAL_FEATURES,
  PORTAL_PROFILE_LABELS,
  type UserPortalConfig,
  type UserProfileType,
} from '../config/userPortalConfig';

export interface UserPortalConfigPageProps {
  config: UserPortalConfig;
  saving: boolean;
  onChange: (next: UserPortalConfig) => void;
  onSave: () => Promise<void>;
}

export function UserPortalConfigPage({
  config,
  saving,
  onChange,
  onSave,
}: UserPortalConfigPageProps) {
  const { pushToast } = useToast();

  const commonFeatures = PORTAL_FEATURES.filter((f) => f.group === 'common');
  const profileFeatures = PORTAL_FEATURES.filter((f) => f.group === config.profileType);

  const toggleFeature = (key: string) => {
    if (key === 'home') return;
    onChange({
      ...config,
      features: {
        ...config.features,
        [key]: !config.features[key],
      },
    });
  };

  const applyPreset = (onlyCore: boolean) => {
    onChange({
      ...config,
      features: buildDefaultFeaturesMap(onlyCore),
    });
  };

  const handleSaveClick = async () => {
    try {
      await onSave();
      pushToast({
        type: 'success',
        title: 'Konfigurasi Portal User disimpan',
      });
    } catch {
      pushToast({
        type: 'error',
        title: 'Gagal menyimpan konfigurasi',
      });
    }
  };

  return (
    <div className="space-y-6 pb-20 sm:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Konfigurasi Portal User</h1>

        <div className="hidden sm:flex items-center gap-2.5">
          <Button
            variant="primary"
            size="sm"
            loading={saving}
            onClick={() => void handleSaveClick()}
          >
            <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
            Simpan Konfigurasi
          </Button>
        </div>
      </div>

      {/* Unified Profile Type Switch + Feature Checklists */}
      <Card>
        <div className="space-y-6 text-left">
          {/* Top Bar: Tipe Pengguna + Inline Switch Button */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[var(--color-border)]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-[var(--color-text)]">
                Tipe Pengguna
              </span>
              <div
                role="tablist"
                aria-label="Tipe Pengguna Portal"
                className="inline-flex items-center gap-1 p-1 bg-[var(--color-surface)] border border-[var(--color-border-strong)] rounded-[var(--radius-md)]"
              >
                {(['employee', 'student', 'university'] as UserProfileType[]).map((type) => {
                  const active = config.profileType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onChange({ ...config, profileType: type })}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-[var(--radius-sm)] transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] font-semibold shadow-xs'
                          : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]'
                      }`}
                    >
                      {PORTAL_PROFILE_LABELS[type]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Two Feature Columns inside the same unified section */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]">
                <h2 className="text-sm font-semibold text-[var(--color-text)]">
                  Fitur Umum (Semua Profil)
                </h2>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => applyPreset(false)}
                    className="!h-7 !px-2.5 !text-xs border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-accent)] hover:text-[var(--color-accent-text)] hover:border-[var(--color-accent)]"
                  >
                    Centang Semua
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => applyPreset(true)}
                    className="!h-7 !px-2.5 !text-xs border-[var(--color-border-strong)] bg-[var(--color-surface)] hover:bg-[var(--color-accent)] hover:text-[var(--color-accent-text)] hover:border-[var(--color-accent)]"
                  >
                    Wajib Saja
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5">
                {commonFeatures.map((feat) => {
                  const checked = Boolean(config.features[feat.key]);
                  const locked = feat.key === 'home';
                  return (
                    <label
                      key={feat.key}
                      className="flex items-center justify-between gap-3 py-1.5 cursor-pointer"
                    >
                      <span className="text-sm text-[var(--color-text)]">{feat.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={locked}
                        onChange={() => toggleFeature(feat.key)}
                        className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer disabled:opacity-50"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-4 lg:border-l lg:border-[var(--color-border)] lg:pl-8">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)] min-h-[38px]">
                <h2 className="text-sm font-semibold text-[var(--color-text)]">
                  Fitur Khusus {PORTAL_PROFILE_LABELS[config.profileType]}
                </h2>
              </div>

              <div className="space-y-2.5">
                {profileFeatures.map((feat) => {
                  const checked = Boolean(config.features[feat.key]);
                  return (
                    <label
                      key={feat.key}
                      className="flex items-center justify-between gap-3 py-1.5 cursor-pointer"
                    >
                      <span className="text-sm text-[var(--color-text)]">{feat.label}</span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFeature(feat.key)}
                        className="w-4 h-4 accent-[var(--color-accent)] cursor-pointer"
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Mobile Fixed Bottom Save Bar */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 px-4 py-3 bg-[var(--color-bg)]/95 backdrop-blur-sm border-t border-[var(--color-border)] flex justify-end shadow-lg">
        <Button
          variant="primary"
          size="sm"
          loading={saving}
          onClick={() => void handleSaveClick()}
        >
          <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
          Simpan Konfigurasi
        </Button>
      </div>
    </div>
  );
}
