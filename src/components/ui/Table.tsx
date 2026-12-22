import type { ReactNode } from 'react';
import { useTheme } from '../../theme/ThemeContext';
import type { TableStylePreset } from '../../theme/themeConfig';
import { StoryIllustration } from './StoryIllustration';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => ReactNode;
}

export interface TableProps<T> {
  columns: Array<TableColumn<T>>;
  rows: T[];
  rowKey: (row: T) => string | number;
  emptyText?: string;
  stylePreset?: TableStylePreset;
  /** Changing this key replays the sequential row stagger animation (e.g. active filter id). */
  animateKey?: string | number;
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  emptyText = 'Belum ada data untuk ditampilkan.',
  stylePreset,
  animateKey,
}: TableProps<T>) {
  const { draftTheme } = useTheme();
  const activeStyle = stylePreset || draftTheme.tableStyle;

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
            {columns.map((col) => (
              <th
                key={col.key}
                className={`${cellPadding} font-semibold whitespace-nowrap ${
                  col.align === 'right' ? 'text-right' : 'text-left'
                } ${isBordered ? 'border-r last:border-r-0 border-[var(--color-border)]' : ''}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody key={animateKey} className="divide-y divide-[var(--color-border)] bg-[var(--color-bg)]">
          {rows.length === 0 ? (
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
            rows.map((row, idx) => (
              <tr
                key={rowKey(row)}
                style={{ animationDelay: `${Math.min(idx * 25, 250)}ms` }}
                className={`oa-row-stagger transition-colors hover:bg-[var(--color-surface-muted)] ${
                  isStriped && idx % 2 === 1 ? 'bg-[var(--color-surface)]' : ''
                }`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`${cellPadding} ${
                      col.align === 'right' ? 'text-right tabular-nums font-mono' : 'text-left'
                    } ${isBordered ? 'border-r last:border-r-0 border-[var(--color-border)]' : ''}`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
