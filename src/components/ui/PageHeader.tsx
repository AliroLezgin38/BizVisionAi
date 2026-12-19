import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="break-words text-[26px] font-medium leading-tight tracking-[-0.035em] sm:text-[32px]">{title}</h1>
        <p className="mt-1.5 max-w-[70ch] text-sm leading-relaxed text-muted">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 md:shrink-0 md:justify-end">{actions}</div>}
    </div>
  );
}
