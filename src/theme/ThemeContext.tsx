import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { apiRequest } from '../services/api';
import {
  applyThemeToDocument,
  DEFAULT_THEME_BUNDLE,
  DEFAULT_THEME_CONFIG,
  mergeThemeConfig,
  type SavedThemeVersion,
  type ThemeBundle,
  type ThemeConfig,
} from './themeConfig';

import { getCachedData, setCachedData } from '../services/clientCache';

interface BootstrapThemePayload {
  bundle: ThemeBundle | null;
  legacyTheme: Partial<ThemeConfig> | null;
  organizationName: string;
  organizationLogo?: string;
}

interface EditorSession {
  versionId: string;
  isNew: boolean;
  original: SavedThemeVersion;
  draft: SavedThemeVersion;
}

interface ThemeContextValue {
  versions: SavedThemeVersion[];
  activeVersionId: string;
  activeTheme: ThemeConfig;
  /** Currently rendered theme (live editor draft when editor is open, otherwise activeTheme) */
  draftTheme: ThemeConfig;
  /** Organization branding from Settings (used for splash screen & icon) */
  orgName: string;
  orgLogo: string;
  setOrgBranding: (name: string, logo: string) => void;
  /** Full-screen editor state */
  editorSession: EditorSession | null;
  isEditorDirty: boolean;
  isSaving: boolean;
  openEditorForVersion: (versionId: string) => void;
  openEditorForNew: () => void;
  updateEditorName: (name: string) => void;
  updateEditorNote: (note: string) => void;
  updateEditorConfig: (updater: (prev: ThemeConfig) => ThemeConfig) => void;
  closeEditorDiscard: () => void;
  saveEditorVersion: (activateAfterSave: boolean) => Promise<void>;
  activateSavedVersion: (versionId: string) => Promise<void>;
  duplicateSavedVersion: (versionId: string) => Promise<void>;
  deleteSavedVersion: (versionId: string) => Promise<void>;
  updateActiveDataView: (page: 'members' | 'logs' | 'reports', mode: 'table' | 'cards' | 'list') => void;
  hydrateThemePayload: (payload: BootstrapThemePayload) => void;
  refreshThemeFromServer: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const SAFE_CLIENT_LOGO_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function sanitizeLogoUrl(raw: unknown): string {
  return typeof raw === 'string' && SAFE_CLIENT_LOGO_RE.test(raw) ? raw : '';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [bundle, setBundle] = useState<ThemeBundle>(DEFAULT_THEME_BUNDLE);
  const [orgName, setOrgName] = useState<string>('Open Attendance');
  const [orgLogo, setOrgLogo] = useState<string>('');
  const [editorSession, setEditorSession] = useState<EditorSession | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const debounceRef = useRef<number | null>(null);

  const setOrgBranding = useCallback((name: string, logo: string) => {
    setOrgName(name.trim() || 'Open Attendance');
    setOrgLogo(sanitizeLogoUrl(logo));
  }, []);

  const activeVersion = useMemo(
    () => bundle.versions.find((v) => v.id === bundle.activeVersionId) || bundle.versions[0],
    [bundle]
  );

  const activeTheme = activeVersion?.config || DEFAULT_THEME_CONFIG;
  const draftTheme = editorSession ? editorSession.draft.config : activeTheme;

  const isEditorDirty = useMemo(() => {
    if (!editorSession) return false;
    return JSON.stringify(editorSession.original) !== JSON.stringify(editorSession.draft);
  }, [editorSession]);

  // Debounced live DOM application (120ms)
  useEffect(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      applyThemeToDocument(draftTheme);
    }, 120);

    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, [draftTheme]);

  // Warn browser tab close when full-screen editor has unsaved changes
  useEffect(() => {
    if (!isEditorDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isEditorDirty]);

  const persistBundle = useCallback(async (nextBundle: ThemeBundle) => {
    setIsSaving(true);
    try {
      await apiRequest('/theme', {
        method: 'PUT',
        body: nextBundle,
      });
      setBundle(nextBundle);
    } finally {
      setIsSaving(false);
    }
  }, []);

  const hydrateThemePayload = useCallback((payload: BootstrapThemePayload) => {
    setCachedData('theme_payload', payload);
    setOrgName(payload.organizationName || 'Open Attendance');
    setOrgLogo(sanitizeLogoUrl(payload.organizationLogo));

    if (payload.bundle && Array.isArray(payload.bundle.versions) && payload.bundle.versions.length > 0) {
      const normalized: ThemeBundle = {
        activeVersionId: payload.bundle.activeVersionId || payload.bundle.versions[0].id,
        versions: payload.bundle.versions.map((v) => ({
          ...v,
          config: mergeThemeConfig(v.config),
        })),
      };
      setBundle(normalized);
      const cur =
        normalized.versions.find((v) => v.id === normalized.activeVersionId) ||
        normalized.versions[0];
      applyThemeToDocument(cur.config);
      return;
    }

    const migrated = mergeThemeConfig({
      ...(payload.legacyTheme || {}),
      orgTitle: payload.organizationName || 'Open Attendance',
    });
    const initialBundle: ThemeBundle = {
      activeVersionId: 'ver-default',
      versions: [
        {
          id: 'ver-default',
          name: 'Bawaan Monokrom (Wireframe)',
          updatedAt: new Date().toISOString(),
          note: 'Tema awal hitam-putih sesuai PRD',
          config: migrated,
        },
      ],
    };
    setBundle(initialBundle);
    applyThemeToDocument(migrated);
  }, []);

  const refreshThemeFromServer = useCallback(async () => {
    try {
      const res = await apiRequest<BootstrapThemePayload>('/theme', { retries: 0 });
      hydrateThemePayload(res.data);
    } catch {
      applyThemeToDocument(DEFAULT_THEME_CONFIG);
    }
  }, [hydrateThemePayload]);

  // Hydrate immediately from session cache if available (zero flicker, no extra request on startup)
  useEffect(() => {
    const cached = getCachedData<BootstrapThemePayload>('theme_payload', 30 * 60_000);
    if (cached) {
      hydrateThemePayload(cached);
    }
  }, [hydrateThemePayload]);

  const openEditorForVersion = useCallback(
    (versionId: string) => {
      const found = bundle.versions.find((v) => v.id === versionId);
      if (!found) return;
      const cloned = structuredClone(found);
      setEditorSession({
        versionId: found.id,
        isNew: false,
        original: found,
        draft: cloned,
      });
    },
    [bundle.versions]
  );

  const openEditorForNew = useCallback(() => {
    const newId = `ver-${Date.now()}`;
    const baseConfig = structuredClone(activeTheme);
    const timeLabel = new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const newVer: SavedThemeVersion = {
      id: newId,
      name: `Editan ${timeLabel}`,
      updatedAt: new Date().toISOString(),
      note: 'Kustomisasi tampilan baru',
      config: baseConfig,
    };
    setEditorSession({
      versionId: newId,
      isNew: true,
      original: structuredClone(newVer),
      draft: newVer,
    });
  }, [activeTheme]);

  const updateEditorName = useCallback((name: string) => {
    setEditorSession((prev) =>
      prev ? { ...prev, draft: { ...prev.draft, name } } : null
    );
  }, []);

  const updateEditorNote = useCallback((note: string) => {
    setEditorSession((prev) =>
      prev ? { ...prev, draft: { ...prev.draft, note } } : null
    );
  }, []);

  const updateEditorConfig = useCallback((updater: (prev: ThemeConfig) => ThemeConfig) => {
    setEditorSession((prev) =>
      prev
        ? {
            ...prev,
            draft: {
              ...prev.draft,
              config: updater(prev.draft.config),
            },
          }
        : null
    );
  }, []);

  const closeEditorDiscard = useCallback(() => {
    setEditorSession(null);
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

  const saveEditorVersion = useCallback(
    async (activateAfterSave: boolean) => {
      if (!editorSession) return;
      const savedEntry: SavedThemeVersion = {
        ...editorSession.draft,
        name: editorSession.draft.name.trim() || 'Tema Kustom',
        updatedAt: new Date().toISOString(),
      };

      const exists = bundle.versions.some((v) => v.id === savedEntry.id);
      const nextVersions = exists
        ? bundle.versions.map((v) => (v.id === savedEntry.id ? savedEntry : v))
        : [savedEntry, ...bundle.versions];

      const nextActiveId = activateAfterSave ? savedEntry.id : bundle.activeVersionId;
      const nextBundle: ThemeBundle = {
        activeVersionId: nextActiveId,
        versions: nextVersions,
      };

      await persistBundle(nextBundle);
      setEditorSession(null);
      const applied =
        nextVersions.find((v) => v.id === nextActiveId)?.config || activeTheme;
      applyThemeToDocument(applied);
    },
    [activeTheme, bundle, editorSession, persistBundle]
  );

  const activateSavedVersion = useCallback(
    async (versionId: string) => {
      const target = bundle.versions.find((v) => v.id === versionId);
      if (!target) return;
      const nextBundle: ThemeBundle = {
        ...bundle,
        activeVersionId: versionId,
      };
      await persistBundle(nextBundle);
      applyThemeToDocument(target.config);
    },
    [bundle, persistBundle]
  );

  const duplicateSavedVersion = useCallback(
    async (versionId: string) => {
      const source = bundle.versions.find((v) => v.id === versionId);
      if (!source) return;
      const copy: SavedThemeVersion = {
        id: `ver-${Date.now()}`,
        name: `${source.name} (Salinan)`,
        updatedAt: new Date().toISOString(),
        note: source.note,
        config: structuredClone(source.config),
      };
      await persistBundle({
        ...bundle,
        versions: [copy, ...bundle.versions],
      });
    },
    [bundle, persistBundle]
  );

  const deleteSavedVersion = useCallback(
    async (versionId: string) => {
      if (bundle.versions.length <= 1 || versionId === bundle.activeVersionId) return;
      await persistBundle({
        ...bundle,
        versions: bundle.versions.filter((v) => v.id !== versionId),
      });
    },
    [bundle, persistBundle]
  );

  const updateActiveDataView = useCallback(
    (page: 'members' | 'logs' | 'reports', mode: 'table' | 'cards' | 'list') => {
      setBundle((prev) => ({
        ...prev,
        versions: prev.versions.map((v) =>
          v.id === prev.activeVersionId
            ? {
                ...v,
                config: {
                  ...v.config,
                  dataViews: {
                    ...v.config.dataViews,
                    [page]: mode,
                  },
                },
              }
            : v
        ),
      }));
    },
    []
  );

  return (
    <ThemeContext.Provider
      value={{
        versions: bundle.versions,
        activeVersionId: bundle.activeVersionId,
        activeTheme,
        draftTheme,
        orgName,
        orgLogo,
        setOrgBranding,
        editorSession,
        isEditorDirty,
        isSaving,
        openEditorForVersion,
        openEditorForNew,
        updateEditorName,
        updateEditorNote,
        updateEditorConfig,
        closeEditorDiscard,
        saveEditorVersion,
        activateSavedVersion,
        duplicateSavedVersion,
        deleteSavedVersion,
        updateActiveDataView,
        hydrateThemePayload,
        refreshThemeFromServer,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
