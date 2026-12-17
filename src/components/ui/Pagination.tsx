import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}

export function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  if (total <= pageSize) return null;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(total, safePage * pageSize);

  const pageNumbers: number[] = [];
  const startPage = Math.max(1, safePage - 1);
  const endPage = Math.min(totalPages, startPage + 2);
  for (let p = startPage; p <= endPage; p += 1) {
    pageNumbers.push(p);
  }

  return (
    <div className="flex flex-col items-center justify-center sm:flex-row sm:justify-between gap-3 pt-4 border-t border-[var(--color-border)] text-xs">
      <span className="text-[var(--color-text-muted)] font-mono tabular-nums text-center">
        {startIdx}–{endIdx} dari {total}
      </span>

      <div className="flex items-center justify-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Halaman sebelumnya"
        >
          <ChevronLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Prev
        </Button>

        {pageNumbers.map((num) => (
          <button
            key={num}
            type="button"
            onClick={() => onPageChange(num)}
            aria-current={num === safePage ? 'page' : undefined}
            className={`w-8 h-8 text-xs font-mono tabular-nums rounded-[var(--radius-sm)] border transition-colors cursor-pointer ${
              num === safePage
                ? 'bg-[var(--color-accent)] text-[var(--color-accent-text)] border-[var(--color-accent)] font-semibold'
                : 'bg-[var(--color-bg)] text-[var(--color-text-muted)] border-[var(--color-border)] hover:text-[var(--color-text)]'
            }`}
          >
            {num}
          </button>
        ))}

        <Button
          variant="outline"
          size="sm"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Halaman berikutnya"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
