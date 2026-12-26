import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export interface AssistantSearchOption {
  value: string;
  label: string;
  subtitle?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export interface AssistantSearchDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: AssistantSearchOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  /** Allow typing and picking a custom name not yet in options (e.g. Jadwal Manual). */
  allowCustom?: boolean;
  debounceMs?: number;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
}

function renderHighlightedText(text: string, query: string) {
  const cleanQuery = query.trim();
  if (!cleanQuery) return text;

  const lowerText = text.toLowerCase();
  const lowerQuery = cleanQuery.toLowerCase();
  const parts: Array<{ str: string; match: boolean }> = [];
  let cursor = 0;

  while (cursor < text.length) {
    const idx = lowerText.indexOf(lowerQuery, cursor);
    if (idx === -1) {
      parts.push({ str: text.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) {
      parts.push({ str: text.slice(cursor, idx), match: false });
    }
    parts.push({ str: text.slice(idx, idx + cleanQuery.length), match: true });
    cursor = idx + cleanQuery.length;
  }

  return parts.map((part, i) =>
    part.match ? (
      <mark
        key={i}
        className="bg-[var(--color-accent)]/25 text-[var(--color-text)] font-bold rounded-[3px] px-0.5"
      >
        {part.str}
      </mark>
    ) : (
      <span key={i}>{part.str}</span>
    )
  );
}

export function AssistantSearchDropdown({
  value,
  onChange,
  options,
  placeholder = 'Pilih asisten...',
  searchPlaceholder = 'Cari nama asisten...',
  emptyText = 'Nama asisten tidak ditemukan.',
  allowCustom = false,
  debounceMs = 180,
  disabled = false,
  id,
  ariaLabel,
  className = '',
  size = 'sm',
}: AssistantSearchDropdownProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [open, setOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  // Debounce search text
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [searchInput, debounceMs]);

  // Compute portal position whenever menu opens or viewport changes
  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
      const width = Math.max(rect.width, 220);
      const maxLeft = Math.max(8, window.innerWidth - width - 8);
      const left = Math.min(Math.max(8, rect.left), maxLeft);
      setMenuStyle({
        top: openUp ? rect.top - 6 : rect.bottom + 6,
        left,
        width,
        openUp,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  // Focus search input when opened
  useEffect(() => {
    if (!open) {
      setSearchInput('');
      setDebouncedQuery('');
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subtitle && opt.subtitle.toLowerCase().includes(q))
    );
  }, [options, debouncedQuery]);

  const cleanInputTrimmed = searchInput.trim();
  const hasExactMatch = useMemo(() => {
    if (!cleanInputTrimmed) return true;
    const lower = cleanInputTrimmed.toLowerCase();
    return options.some(
      (opt) => opt.value.toLowerCase() === lower || opt.label.toLowerCase() === lower
    );
  }, [options, cleanInputTrimmed]);

  const selectedOption = useMemo(
    () =>
      options.find((opt) => opt.value.toLowerCase() === value.trim().toLowerCase()) ?? null,
    [options, value]
  );

  const displayLabel = selectedOption ? selectedOption.label : value.trim();
  const isSearchingDebounce = searchInput !== debouncedQuery;

  const heightClass = size === 'md' ? 'h-10 text-sm' : 'h-9 text-xs';

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className={`relative flex-1 min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel || placeholder}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        className={`oa-press w-full ${heightClass} pl-3 pr-9 rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-left flex items-center transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          displayLabel ? 'text-[var(--color-text)]' : 'text-[var(--color-text-subtle)]'
        } ${open ? 'ring-2 ring-[var(--color-accent)] border-[var(--color-accent)]' : ''}`}
      >
        <span className="truncate flex-1 min-w-0 font-medium">
          {displayLabel || placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`w-4 h-4 text-[var(--color-text-muted)] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        menuStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: menuStyle.top,
              left: menuStyle.left,
              width: menuStyle.width,
              transform: menuStyle.openUp ? 'translateY(-100%)' : undefined,
              zIndex: 120,
            }}
            className="oa-smart-pop rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-bg)] shadow-2xl overflow-hidden flex flex-col"
          >
            {/* Search bar */}
            <div className="p-2 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
              <div className="relative flex items-center">
                <Search
                  className="w-3.5 h-3.5 text-[var(--color-text-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const firstSelectable = filteredOptions.find((o) => !o.disabled);
                      if (firstSelectable) {
                        handleSelect(firstSelectable.value);
                      } else if (allowCustom && cleanInputTrimmed) {
                        handleSelect(cleanInputTrimmed);
                      }
                    }
                  }}
                  placeholder={searchPlaceholder}
                  className="w-full h-8 pl-8 pr-7 text-xs rounded-[var(--radius-sm)] border border-[var(--color-border-strong)]/60 bg-[var(--color-bg)] text-[var(--color-text)] placeholder:text-[var(--color-text-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="Hapus pencarian"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="p-1 absolute right-1 top-1/2 -translate-y-1/2 text-[var(--color-text-subtle)] hover:text-[var(--color-text)] cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
              {isSearchingDebounce && (
                <p className="mt-1 px-1 text-[10px] text-[var(--color-text-subtle)]">
                  Mencari...
                </p>
              )}
            </div>

            {/* Option list */}
            <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
              {filteredOptions.length === 0 ? (
                <p className="px-3 py-3 text-center text-xs text-[var(--color-text-muted)]">
                  {emptyText}
                </p>
              ) : (
                filteredOptions.map((opt) => {
                  const isSelected =
                    value.trim().toLowerCase() === opt.value.trim().toLowerCase();
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onClick={() => {
                        if (!opt.disabled) handleSelect(opt.value);
                      }}
                      className={`oa-press w-full px-2.5 py-2 rounded-[var(--radius-sm)] text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-semibold'
                          : 'text-[var(--color-text)] hover:bg-[var(--color-surface-muted)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          {renderHighlightedText(opt.label, debouncedQuery)}
                        </div>
                        {opt.subtitle && (
                          <div className="text-[10px] text-[var(--color-text-subtle)] truncate font-mono">
                            {renderHighlightedText(opt.subtitle, debouncedQuery)}
                          </div>
                        )}
                      </div>
                      {opt.disabled && opt.disabledReason ? (
                        <span className="text-[10px] text-[var(--color-text-subtle)] shrink-0">
                          {opt.disabledReason}
                        </span>
                      ) : isSelected ? (
                        <Check className="w-3.5 h-3.5 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })
              )}

              {allowCustom && cleanInputTrimmed.length >= 2 && !hasExactMatch && (
                <button
                  type="button"
                  onClick={() => handleSelect(cleanInputTrimmed)}
                  className="oa-press w-full mt-1 px-2.5 py-2 rounded-[var(--radius-sm)] border border-dashed border-[var(--color-accent)]/50 bg-[var(--color-accent)]/5 hover:bg-[var(--color-accent)]/10 text-left flex items-center gap-2 text-xs font-medium text-[var(--color-accent)] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Tambah baru: &ldquo;{cleanInputTrimmed}&rdquo;</span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
