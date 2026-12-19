import { Card } from "./Card";
import { cx } from "../../lib/utils";

type Props = { label: string; value: string; strong?: string; note?: string; tone?: string };

export function StatCard({ label, value, strong, note, tone }: Props) {
  const strongTone = tone ?? (strong?.startsWith("-") ? "text-bad" : "text-ok");
  return (
    <Card className="flex flex-col !p-3.5 sm:!p-5">
      <div className="text-[13px] text-muted sm:text-sm">{label}</div>
      <div
        className={cx(
          "mt-2.5 break-words font-medium leading-none tracking-[-0.04em] tabular-nums sm:mt-3 sm:text-[28px]",
          value.length > 13 ? "text-[17px]" : value.length > 10 ? "text-[20px]" : "text-[24px]",
        )}
      >
        {value}
      </div>
      {(strong || note) && (
        <div className="mt-auto flex flex-wrap items-center gap-x-1.5 pt-3 text-xs leading-relaxed text-muted sm:pt-4">
          {strong && <span className={cx("font-medium", strongTone)}>{strong}</span>}
          {note && <span>{note}</span>}
        </div>
      )}
    </Card>
  );
}
