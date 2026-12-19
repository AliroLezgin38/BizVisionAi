import { useId, useState } from "react";
import { cx } from "../../lib/utils";

type Props = {
  series: number[];
  min: number;
  max: number;
  ticks: string[]; // yuxarıdan aşağı
  labels: string[]; // hər nöqtəyə bir ad
  className?: string;
  format?: (value: number) => string;
};

const plain = (value: number) => `₼ ${value.toLocaleString("en-US")}`;

/** Single-series trend. Hover, touch or the arrow keys read out a point. */
export function LineArea({ series, min, max, ticks, labels, className, format = plain }: Props) {
  const gradient = useId();
  const [active, setActive] = useState<number | null>(null);
  const last = series.length - 1;
  const x = (index: number) => (index / Math.max(last, 1)) * 100;
  const y = (value: number) => 100 - ((value - min) / (max - min)) * 100;
  const line = "M" + series.map((value, index) => `${x(index)},${y(value)}`).join("L");
  const shown = active ?? last;

  function pick(event: React.PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    setActive(Math.max(0, Math.min(last, Math.round(share * last))));
  }

  return (
    <div className={className}>
      <div className="flex gap-3">
        <div className="flex h-[200px] w-9 shrink-0 flex-col justify-between text-right text-xs tabular-nums text-muted sm:h-[240px]">
          {ticks.map((tick, index) => <span key={index} className="leading-none">{tick}</span>)}
        </div>
        <div className="min-w-0 flex-1 pr-2">
          <div
            role="img"
            tabIndex={0}
            aria-label={series.map((value, index) => `${labels[index] ?? ""}: ${format(value)}`).join(", ")}
            className="relative h-[200px] touch-pan-y rounded outline-offset-8 sm:h-[240px]"
            onPointerMove={pick}
            onPointerDown={pick}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") setActive(Math.max(0, shown - 1));
              if (event.key === "ArrowRight") setActive(Math.min(last, shown + 1));
            }}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible text-accent" aria-hidden="true">
              <defs>
                <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".28" />
                  <stop offset="1" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>
              </defs>
              {ticks.map((_, index) => {
                const top = (index / (ticks.length - 1)) * 100;
                return <line key={index} x1="0" x2="100" y1={top} y2={top} className="stroke-line" vectorEffect="non-scaling-stroke" />;
              })}
              <path d={`${line}L100,100L0,100Z`} fill={`url(#${gradient})`} />
              <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            {active !== null && <div className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${x(active)}%` }} />}
            <div
              className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-ink"
              style={{ left: `${x(shown)}%`, top: `${y(series[shown])}%` }}
            />
            {active !== null && (
              <div
                className={cx(
                  "pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-xs shadow-xl",
                  x(active) > 50 ? "-translate-x-[calc(100%+12px)]" : "translate-x-3",
                )}
                style={{ left: `${x(active)}%`, top: `${Math.min(y(series[active]), 72)}%` }}
              >
                <div className="text-muted">{labels[active]}</div>
                <div className="mt-0.5 text-sm font-medium tabular-nums">{format(series[active])}</div>
              </div>
            )}
          </div>
          <div className="relative mt-3 h-4 text-xs text-muted">
            {labels.map((label, index) => (
              <span
                key={index}
                className={cx(
                  "absolute",
                  index === 0 ? "" : index === last ? "-translate-x-full" : "-translate-x-1/2",
                  // Long ranges: thin the labels out, more on phones.
                  last > 6 && index % 2 === 1 && "hidden sm:inline",
                  last > 13 && index % 3 !== 0 && "!hidden",
                )}
                style={{ left: `${x(index)}%` }}
              >
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
