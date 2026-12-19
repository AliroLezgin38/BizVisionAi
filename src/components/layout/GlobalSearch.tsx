import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { useOrgPath } from "../../lib/orgPath";
import { cx } from "../../lib/utils";

interface Result {
  id: string;
  type: string;
  title: string;
  subtitle: string;
  to: string;
}

/** Finds products, contracts, invoices and counterparties from any page. */
export function GlobalSearch() {
  const navigate = useNavigate();
  const orgPath = useOrgPath();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; results: Result[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [onPhone, setOnPhone] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const term = query.trim();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      setOnPhone(true);
      requestAnimationFrame(() => input.current?.focus());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .get<{ results: Result[] }>(`/search?q=${encodeURIComponent(term)}`, controller.signal)
        .then(({ results }) => setFound({ query: term, results }))
        .catch(() => undefined);
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term]);

  const results = term.length >= 2 && found?.query === term ? found.results : null;

  function go(result: Result) {
    setOpen(false);
    setOnPhone(false);
    setQuery("");
    navigate(orgPath(result.to));
  }

  return (
    <>
    <button
      type="button"
      aria-label="Axtarışı aç"
      className="grid h-10 w-10 shrink-0 place-items-center rounded-md hover:bg-surface md:hidden"
      onClick={() => {
        setOnPhone(true);
        requestAnimationFrame(() => input.current?.focus());
      }}
    >
      <Search size={20} strokeWidth={1.7} />
    </button>
    <div
      className={cx("md:relative md:inset-auto md:block md:w-[260px] lg:w-[300px]", onPhone ? "absolute inset-x-3 top-2.5 z-10" : "hidden")}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setOpen(false);
        setOnPhone(false);
      }}
    >
      <label className="flex h-11 items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-sm focus-within:border-accent md:h-10">
        <Search size={18} className="shrink-0 text-muted" />
        <input
          ref={input}
          type="search"
          aria-label="Axtarış"
          placeholder="Məhsul, müqavilə, qaimə..."
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && results?.[0]) go(results[0]);
            if (event.key === "Escape") event.currentTarget.blur();
          }}
          className="min-w-0 flex-1 bg-transparent outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        <kbd className="hidden shrink-0 rounded border border-line-strong px-1.5 py-0.5 font-sans text-[11px] text-muted lg:inline">Ctrl K</kbd>
        <button type="button" aria-label="Axtarışı bağla" className="grid h-8 w-8 shrink-0 place-items-center text-muted md:hidden" onClick={() => setOnPhone(false)}>
          <X size={18} />
        </button>
      </label>
      {open && results && (
        <div className="absolute right-0 top-full mt-2 max-h-96 w-full overflow-y-auto rounded-lg border border-line-strong bg-card p-1.5 shadow-2xl lg:w-[360px]">
          {results.length ? (
            results.map((result) => (
              <button
                key={`${result.type}-${result.id}`}
                onClick={() => go(result)}
                className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-surface"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{result.title}</span>
                  {result.subtitle && <span className="block truncate text-xs text-muted">{result.subtitle}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted">{result.type}</span>
              </button>
            ))
          ) : (
            <p className="px-3 py-2 text-sm text-muted">«{term}» üzrə nəticə yoxdur</p>
          )}
        </div>
      )}
    </div>
    </>
  );
}
