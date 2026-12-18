import { useApi } from "./useApi";

export interface RefOption {
  value: string;
  label: string;
  tone?: string;
}

export interface RolePermission {
  action: string;
  owner: boolean;
  accountant: boolean;
  viewer: boolean;
}

export interface LandingHero {
  title: string;
  subtitle: string;
  series: number[];
  labels: string[];
}

type ReferenceGroups = Record<string, unknown[]>;

/** Loads the reference catalogs (statuses, roles, kinds …) stored in MongoDB. */
export function useReference() {
  return useApi<{ groups: ReferenceGroups; demo: boolean; passwordReset: boolean }>("/reference", { fresh: false });
}

export function refList<T>(groups: ReferenceGroups | null | undefined, key: string): T[] {
  const value = groups?.[key];
  return Array.isArray(value) ? (value as T[]) : [];
}

export function refOptions(groups: ReferenceGroups | null | undefined, key: string): RefOption[] {
  return refList<RefOption>(groups, key);
}

/** value → label map for badge rendering. */
export function refLabels(options: RefOption[]): Record<string, string> {
  return Object.fromEntries(options.map((option) => [option.value, option.label]));
}

/** value → tone map for badge rendering. */
export function refTones(options: RefOption[]): Record<string, string> {
  return Object.fromEntries(options.filter((option) => option.tone).map((option) => [option.value, option.tone as string]));
}
