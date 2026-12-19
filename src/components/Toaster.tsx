import { useEffect, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { ApiError } from "../lib/api";

/** Shows any failed request that the page itself did not handle. */
export function Toaster() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const onReject = (event: PromiseRejectionEvent) => {
      if (!(event.reason instanceof ApiError)) return;
      event.preventDefault();
      setMessage(event.reason.message);
    };
    window.addEventListener("unhandledrejection", onReject);
    return () => window.removeEventListener("unhandledrejection", onReject);
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [message]);

  if (!message) return null;
  return (
    <div role="alert" className="sheet-in fixed inset-x-4 bottom-[88px] md:bottom-4 z-[60] mx-auto flex max-w-md items-start gap-3 rounded-lg border border-line-strong bg-surface px-4 py-3 text-sm text-ink shadow-2xl">
      <AlertCircle size={18} className="mt-0.5 shrink-0 text-warn" />
      <span className="flex-1">{message}</span>
      <button onClick={() => setMessage(null)} aria-label="Bağla">
        <X size={16} />
      </button>
    </div>
  );
}
