import type { ReactNode } from "react";

export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1">
      <table className="w-full min-w-[620px] text-left text-sm">
        <thead>
          <tr className="bg-surface text-[11px] font-medium uppercase tracking-wide text-muted">
            {head.map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-3 font-medium first:rounded-l-xl last:rounded-r-xl sm:px-4 sm:py-3.5">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:px-3 [&_td]:py-3.5 sm:[&_td]:px-4 sm:[&_td]:py-5 [&_tr]:border-b [&_tr]:border-line/70 last:[&_tr]:border-0">{children}</tbody>
      </table>
    </div>
  );
}
