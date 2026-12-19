import type { CSSProperties, ReactNode } from "react";
import { cx } from "../../lib/utils";

interface Props {
  head: string[];
  children: ReactNode;
  /** Keep the grid on phones and scroll sideways; for raw data with unknown columns. */
  grid?: boolean;
}

/** On phones every row becomes a labelled card (see .rows in index.css). */
export function Table({ head, children, grid }: Props) {
  const labels = Object.fromEntries(head.map((title, index) => [`--h${index + 1}`, JSON.stringify(title)])) as CSSProperties;
  return (
    <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1">
      <table className={cx("w-full min-w-[620px] text-left text-sm", !grid && "rows")} style={grid ? undefined : labels}>
        <thead>
          <tr className="border-b border-line text-[13px] text-muted">
            {head.map((title, index) => (
              <th key={index} scope="col" className="whitespace-nowrap px-3 pb-3 font-normal first:pl-0 last:pr-0">{title}</th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums sm:[&>tr:hover]:bg-white/[.025] [&_td]:px-3 [&_td]:py-3.5 sm:[&_td:first-child]:pl-0 sm:[&_td:last-child]:pr-0 [&_tr]:border-b [&_tr]:border-line last:[&_tr]:border-0">
          {children}
        </tbody>
      </table>
    </div>
  );
}
