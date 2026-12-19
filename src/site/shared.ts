import type { CSSProperties } from "react";
import { hadSession, useAuth } from "../lib/auth";
import { useOrgPath } from "../lib/orgPath";

export const REGISTER = "/login?mode=register";

/** Start delay of an entrance animation. */
export const delay = (value: string) => ({ "--d": value }) as CSSProperties;

/** Where the visitor's account is: the panel when signed in, otherwise the sign-in page. */
export function useAccountLink() {
  const { user, loading } = useAuth();
  const orgPath = useOrgPath();
  const signedIn = Boolean(user) || (loading && hadSession());
  return signedIn
    ? { signedIn, to: orgPath("/dashboard"), label: "Kabinet" }
    : { signedIn, to: "/login", label: "Daxil ol" };
}
