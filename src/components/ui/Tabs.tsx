import { useState } from "react";
import { cx } from "../../lib/utils";

export function Tabs({ items, initial = 0, onChange }: { items: string[]; initial?: number; onChange?: (i: number) => void }) {
  const [active, setActive] = useState(initial);
  return (
    <div className="flex w-full gap-1 overflow-x-auto rounded-lg border border-line bg-canvas p-1 sm:w-fit">
      {items.map((item, index) => (
        <button
          key={item}
          type="button"
          aria-pressed={index === active}
          onClick={() => {
            setActive(index);
            onChange?.(index);
          }}
          className={cx(
            "h-9 flex-1 whitespace-nowrap rounded-md border px-4 text-sm font-medium sm:flex-none",
            index === active ? "pill-active" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {item}
        </button>
      ))}
    </div>
  );
}
