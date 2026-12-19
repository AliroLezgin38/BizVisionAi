import type { ReactNode } from "react";
import { cx } from "../../lib/utils";

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("panel p-4 sm:p-6", className)}>{children}</div>;
}
