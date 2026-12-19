import { useCallback } from "react";
import { useAuth, type Organization } from "./auth";

/** First path segments that are not companies (see vercel.json and App.tsx). */
const RESERVED = new Set(["api", "assets", "login", "reset-password", "imkanlar", "nece-isleyir", "suallar", "qiymetler"]);
const LETTERS: Record<string, string> = { ə: "e", ı: "i", ö: "o", ü: "u", ğ: "g", ş: "s", ç: "c" };

/** "Şəfəq Ticarət MMC" → "sefeq-ticaret-mmc" */
export function slugify(name: string): string {
  const slug = name
    .toLocaleLowerCase("az")
    .replace(/[əıöüğşç]/g, (letter) => LETTERS[letter])
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  if (!slug) return "sirket";
  return RESERVED.has(slug) ? `${slug}-sirket` : slug;
}

/** Address of a company; a person's companies with the same name get -2, -3 … in the order they were joined. */
export function orgSlug(org: Organization, orgs: Organization[]): string {
  const base = slugify(org.name);
  const twins = orgs.filter((item) => slugify(item.name) === base).map((item) => item.id);
  const position = twins.indexOf(org.id);
  return position > 0 ? `${base}-${position + 1}` : base;
}

/** Turns a panel path such as "/sales?tab=import" into "/sirket-adi/sales?tab=import". */
export function useOrgPath(): (path: string) => string {
  const { org, orgs } = useAuth();
  const base = org ? `/${orgSlug(org, orgs)}` : "";
  return useCallback((path: string) => `${base}${path}`, [base]);
}
