import { Eye, Save } from 'lucide-react';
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
  onOpenPreview: () => void;
}

export function UserPortalConfigPage({
  config,
  saving,
  onChange,
  onSave,
  onOpenPreview,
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight">Konfigurasi Portal User</h1>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" size="md" onClick={onOpenPreview}>
            <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
            Pratinjau Panel User
          </Button>
          <Button
            variant="primary"
            size="md"
            loading={saving}
            onClick={() => void handleSaveClick()}
          >
            <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
            Simpan Konfigurasi
          </Button>
        </div>
      </div>

      {/* Profile Selector */}
      <Card title="Tipe Profil Pengguna">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(['employee', 'student', 'university'] as UserProfileType[]).map((type) => {
            const active = config.profileType === type;
            return (
              <button
                key={type}
                type="button"
                onClick={() => onChange({ ...config, profileType: type })}
                className={`px-4 py-3 text-left border rounded-[var(--radius-md)] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)] font-semibold'
                    : 'bg-[var(--color-bg)] text-[var(--color-text)] border-[var(--color-border)] hover:bg-[var(--color-surface)]'
                }`}
              >
                <span className="text-sm block">{PORTAL_PROFILE_LABELS[type]}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Feature Checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card
          title="Fitur Umum (Semua Profil)"
          action={
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => applyPreset(false)}>
                Centang Semua
              </Button>
              <Button variant="ghost" size="sm" onClick={() => applyPreset(true)}>
                Wajib Saja
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-left">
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
        </Card>

        <Card title={`Fitur Khusus ${PORTAL_PROFILE_LABELS[config.profileType]}`}>
          <div className="space-y-3 text-left">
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
        </Card>
      </div>
    </div>
  );
}
