import { useState } from "react";
import { cx } from "../../lib/utils";

export function Toggle({ defaultOn = false, onChange, label }: { defaultOn?: boolean; onChange?: (v: boolean) => void; label: string }) {
  const [on, setOn] = useState(defaultOn);
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={on}
      onClick={() => { setOn(!on); onChange?.(!on); }}
      className={cx("relative h-7 w-[52px] shrink-0 rounded-full transition-colors", on ? "bg-brand" : "bg-line-strong")}
    >
      <span className={cx("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all", on ? "left-[28px]" : "left-1")} />
    </button>
  );
}
