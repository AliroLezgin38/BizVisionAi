import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

interface ApiState<T> {
  data: T | null;
  error: string | null;
  /** True only while there is nothing to show yet. */
  loading: boolean;
  reload: () => void;
}

const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();
let generation = 0;

/** Forgets everything: called on sign-in, sign-out and company switch. */
export function clearApiCache(): void {
  generation += 1;
  cache.clear();
  inflight.clear();
}

function load<T>(path: string): Promise<T> {
  const pending = inflight.get(path);
  if (pending) return pending as Promise<T>;
  const startedIn = generation;
  const promise = api
    .get<T>(path)
    .then((data) => {
      // A response that outlived a company switch belongs to the previous company.
      if (startedIn === generation) cache.set(path, data);
      return data;
    })
    .finally(() => {
      if (inflight.get(path) === promise) inflight.delete(path);
    });
  inflight.set(path, promise);
  return promise;
}

/**
 * Reads an endpoint with stale-while-revalidate: a page visited before appears
 * instantly from memory and is refreshed in the background. Components asking
 * for the same path at the same time share one request.
 */
export function useApi<T>(path: string, options: { fresh?: boolean } = {}): ApiState<T> {
  const { fresh = true } = options;
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ path: string; data: T | null; error: string | null; settled: boolean }>(() => ({
    path,
    data: (cache.get(path) as T) ?? null,
    error: null,
    settled: false,
  }));

  useEffect(() => {
    let active = true;
    if (!fresh && tick === 0 && cache.has(path)) return;
    // A manual reload must not be answered by a request sent before the change.
    if (tick > 0) inflight.delete(path);
    load<T>(path)
      .then((data) => active && setState({ path, data, error: null, settled: true }))
      .catch(
        (error: Error) =>
          active && setState((previous) => ({ path, data: previous.path === path ? previous.data : null, error: error.message, settled: true })),
      );
    return () => {
      active = false;
    };
  }, [path, tick, fresh]);

  const reload = useCallback(() => setTick((value) => value + 1), []);
  // While a new path loads, show its cached copy, or keep the previous data on screen.
  const data = state.path === path ? state.data : ((cache.get(path) as T) ?? state.data);
  return { data, error: state.path === path ? state.error : null, loading: data === null && !(state.path === path && state.settled), reload };
}
