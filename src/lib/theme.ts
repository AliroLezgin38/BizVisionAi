import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type Theme = "dark" | "light";

/** Also read by the inline script in index.html, which sets the theme before the first paint. */
const KEY = "bv:theme";
const listeners = new Set<() => void>();

const current = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#ffffff" : "#000000");
  listeners.forEach((listener) => listener());
}

// Other open tabs follow the choice.
window.addEventListener("storage", (event) => {
  if (event.key === KEY) apply(event.newValue === "light" ? "light" : "dark");
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function toggleTheme(): void {
  const next: Theme = current() === "light" ? "dark" : "light";
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Storage may be blocked; the choice then lasts until the page is closed.
  }
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (calm || !document.startViewTransition) apply(next);
  else document.startViewTransition(() => flushSync(() => apply(next)));
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, current);
}
