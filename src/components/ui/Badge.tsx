import type { ReactNode } from "react";
import { cx } from "../../lib/utils";

const tones = {
  green: "border-ok-line bg-ok-soft text-ok",
  amber: "border-warn-line bg-warn-soft text-warn",
  blue: "border-accent-line bg-accent-soft text-accent",
  purple: "border-ai-line bg-ai text-ai-text",
  gray: "border-line-strong bg-surface text-muted",
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = "gray", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium", tones[tone], className)}>
      {children}
    </span>
  );
}
