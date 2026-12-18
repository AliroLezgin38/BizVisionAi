import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../../lib/api";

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
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; results: Result[] } | null>(null);
  const [open, setOpen] = useState(false);
  const term = query.trim();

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
    setQuery("");
    navigate(result.to);
  }

  return (
    <div
      className="relative hidden w-[280px] md:block"
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
    >
      <label className="flex h-[46px] items-center gap-3 rounded-xl bg-surface px-4 text-sm focus-within:ring-1 focus-within:ring-brand">
        <Search size={18} className="shrink-0 text-muted" />
        <input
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
            if (event.key === "Escape") setOpen(false);
          }}
          className="min-w-0 flex-1 bg-transparent outline-none"
        />
      </label>
      {open && results && (
        <div className="absolute right-0 top-full mt-2 max-h-96 w-[340px] overflow-y-auto rounded-xl border border-line bg-white p-2 shadow-xl">
          {results.length ? (
            results.map((result) => (
              <button
                key={`${result.type}-${result.id}`}
                onClick={() => go(result)}
                className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-surface"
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
  );
}
