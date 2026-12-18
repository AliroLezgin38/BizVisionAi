import { ChevronLeft, ChevronRight } from "lucide-react";

type Props = { page: number; pageSize: number; total: number; onPage: (page: number) => void };

export function Pager({ page, pageSize, total, onPage }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1) return null;
  const button = "grid h-9 w-9 place-items-center rounded-lg border border-line text-ink hover:bg-surface disabled:opacity-40";
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} / {total} qeyd
      </span>
      <div className="flex items-center gap-3">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Əvvəlki səhifə">
          <ChevronLeft size={16} />
        </button>
        <span>
          {page} / {pages}
        </span>
        <button type="button" className={button} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Növbəti səhifə">
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}
