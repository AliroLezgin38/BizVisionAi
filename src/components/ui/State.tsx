import { useEffect, useId, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, X } from "lucide-react";
import { cx } from "../../lib/utils";

export function Loading({ label = "Yüklənir..." }: { label?: string }) {
  return (
    <div role="status" className="panel p-5 sm:p-6">
      <div className="animate-pulse space-y-3" aria-hidden="true">
        <div className="h-5 w-1/3 rounded bg-surface" />
        <div className="h-4 w-full rounded bg-surface" />
        <div className="h-4 w-5/6 rounded bg-surface" />
        <div className="h-4 w-2/3 rounded bg-surface" />
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-5 py-10 sm:py-14 text-center">
      <div className="text-base font-medium">{title}</div>
      {text && <div className="max-w-md text-sm text-muted">{text}</div>}
      {action}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-bad-line bg-bad-soft px-4 py-3 text-sm text-bad">
      <AlertCircle size={18} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "success" }) {
  const tones = {
    info: "border-accent-line bg-accent-soft text-accent",
    warn: "border-warn-line bg-warn-soft text-warn",
    success: "border-ok-line bg-ok-soft text-ok",
  };
  return <div className={cx("rounded-lg border px-4 py-3 text-sm leading-relaxed", tones[tone])}>{children}</div>;
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The page behind must not scroll; nested dialogs restore what they found.
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);

  // Portal: a dialog opened from a transformed parent (the sidebar) must still cover the screen.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-start sm:overflow-y-auto sm:p-8"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx(
          "sheet-in max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border border-line-strong bg-card shadow-2xl sm:max-h-none sm:overflow-visible sm:rounded-xl",
          wide ? "sm:max-w-3xl" : "sm:max-w-lg",
        )}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 rounded-t-2xl border-b border-line bg-card px-4 py-3 sm:static sm:px-6 sm:py-4">
          <h3 id={titleId} className="min-w-0 text-[17px] font-medium tracking-tight">{title}</h3>
          <button type="button" onClick={onClose} className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-md text-muted hover:bg-surface hover:text-ink" aria-label="Bağla">
            <X size={20} />
          </button>
        </div>
        <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Input({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  required,
  hint,
  min,
  step,
  list,
  autoComplete,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
  hint?: string;
  min?: number;
  step?: string;
  /** id of a <datalist> with suggestions. */
  list?: string;
  autoComplete?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-muted">{label}</span>
      <input
        type={type}
        value={value}
        required={required}
        min={min}
        step={step}
        list={list}
        autoComplete={autoComplete}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-lg border border-line bg-surface px-3.5 text-sm outline-none focus:border-accent"
      />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-muted">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-lg border border-line bg-surface px-3.5 text-sm outline-none focus:border-accent"
      >
        {options.length === 0 && (
          <option value="" disabled>
            Yüklənir…
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TextArea({
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm text-muted">{label}</span>
      <textarea
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-lg border border-line bg-surface px-3.5 py-3 text-sm outline-none focus:border-accent"
      />
    </label>
  );
}
