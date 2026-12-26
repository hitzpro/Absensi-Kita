import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useAnimatedTableRows } from '../../hooks/useTableRowFlip';
import { useTheme } from '../../theme/ThemeContext';
import type { TableStylePreset } from '../../theme/themeConfig';
import { StoryIllustration } from './StoryIllustration';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  sortDirection?: 'asc' | 'desc' | null;
  onSort?: () => void;
  render: (row: T) => ReactNode;
}

export interface TableProps<T> {
  columns: Array<TableColumn<T>>;
  rows: T[];
  rowKey: (row: T) => string | number;
  emptyText?: string;
  stylePreset?: TableStylePreset;
  /** Optional hint key when filters change (rows still FLIP smoothly instead of hard remounting). */
  animateKey?: string | number;
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  emptyText = 'Belum ada data untuk ditampilkan.',
  stylePreset,
}: TableProps<T>) {
  const { draftTheme } = useTheme();
  const activeStyle = stylePreset || draftTheme.tableStyle;
  const { tbodyRef, displayedRows } = useAnimatedTableRows(rows, rowKey);

  const isCompact = activeStyle === 'compact';
  const isBordered = activeStyle === 'bordered';
  const isStriped = activeStyle === 'striped';

  const cellPadding = isCompact ? 'py-2 px-3' : 'py-3 px-4';

  return (
    <div
      className={`overflow-x-auto rounded-[var(--radius-md)] ${
        isBordered
          ? 'border border-[var(--color-border-strong)] [border-width:var(--border-width)]'
          : 'border border-[var(--color-border)]'
      }`}
    >
      <table className="w-full text-left text-sm border-collapse">
        <thead className="bg-[var(--color-surface)] border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
          <tr>
            {columns.map((col) => {
              const isSorted = col.sortDirection === 'asc' || col.sortDirection === 'desc';
              const ariaSort = col.sortable
                ? col.sortDirection === 'asc'
                  ? 'ascending'
                  : col.sortDirection === 'desc'
                    ? 'descending'
                    : 'none'
                : undefined;

              return (
                <th
                  key={col.key}
                  aria-sort={ariaSort}
                  className={`${cellPadding} font-semibold whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  } ${isBordered ? 'border-r last:border-r-0 border-[var(--color-border)]' : ''}`}
                >
                  {col.sortable && col.onSort ? (
                    <button
                      type="button"
                      onClick={col.onSort}
                      className={`oa-press inline-flex items-center gap-1.5 cursor-pointer select-none transition-colors hover:text-[var(--color-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] rounded-[var(--radius-sm)] px-1 -mx-1 py-0.5 ${
                        col.align === 'right' ? 'flex-row-reverse ml-auto' : ''
                      } ${isSorted ? 'text-[var(--color-text)]' : ''}`}
                    >
                      <span>{col.header}</span>
                      {col.sortDirection === 'asc' ? (
                        <ArrowUp className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                      ) : col.sortDirection === 'desc' ? (
                        <ArrowDown className="w-3.5 h-3.5 text-[var(--color-accent)] shrink-0" aria-hidden="true" />
                      ) : (
                        <ArrowUpDown className="w-3.5 h-3.5 text-[var(--color-text-subtle)] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody ref={tbodyRef} className="divide-y divide-[var(--color-border)] bg-[var(--color-bg)]">
          {displayedRows.length === 0 ? (
            <tr className="oa-smart-pop">
              <td
                colSpan={columns.length}
                className="py-8 px-4 text-center"
              >
                <div className="flex flex-col items-center justify-center gap-2.5">
                  <StoryIllustration variant="empty" className="w-28" />
                  <p className="text-sm text-[var(--color-text-subtle)]">{emptyText}</p>
                </div>
              </td>
            </tr>
          ) : (
            displayedRows.map((row, idx) => {
              const keyStr = String(rowKey(row));
              const cellBg =
                isStriped && idx % 2 === 1
                  ? 'bg-[var(--color-surface)] group-hover:bg-[var(--color-surface-muted)]'
                  : 'bg-[var(--color-bg)] group-hover:bg-[var(--color-surface-muted)]';
              return (
                <tr
                  key={keyStr}
                  data-row-key={keyStr}
                  className="group relative will-change-transform"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`${cellPadding} transition-colors ${cellBg} ${
                        col.align === 'right' ? 'text-right tabular-nums font-mono' : 'text-left'
                      } ${isBordered ? 'border-r last:border-r-0 border-[var(--color-border)]' : ''}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
