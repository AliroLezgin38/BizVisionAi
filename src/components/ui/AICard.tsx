import type { ReactNode } from "react";
import { cx } from "../../lib/utils";

export function AICard({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-xl border border-ai-line bg-ai p-4 sm:p-6", className)}>{children}</div>;
}
