import { api } from "./api";
import { clearApiCache } from "./useApi";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  phone: string;
}

export interface Organization {
  id: string;
  name: string;
}

export interface BusinessProfile {
  org_id: string;
  legal_name: string;
  voen: string;
  legal_form: string;
  tax_mode: "vat" | "simplified" | "simplified_catering" | "profit";
  sector: string;
  address: string;
  email: string;
  phone: string;
  currency: string;
  is_vat_payer: number;
  employees_count: number;
  monthly_payroll: number;
  updated_at: string;
  email_reminders?: boolean;
}

interface MeResponse {
  user: AuthUser | null;
  org: Organization | null;
  orgs: Organization[];
  profile: BusinessProfile | null;
  role: string | null;
  subscription: { plan: string; status: string } | null;
  platformAdmin: boolean;
  unread: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  org: Organization | null;
  orgs: Organization[];
  profile: BusinessProfile | null;
  role: string;
  /** Owners and accountants may change data; viewers only read. */
  canEdit: boolean;
  platformAdmin: boolean;
  subscription: { plan: string; status: string } | null;
  unread: number;
  loading: boolean;
  /** Set when the session could not be checked (server unreachable). */
  error: string | null;
  /** True after the person chose to sign out, as opposed to a session that ran out. */
  signedOut: boolean;
  refresh: () => Promise<void>;
  switchOrg: (orgId: string) => Promise<void>;
  createOrg: (input: CompanyInput) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
}

export interface CompanyInput {
  companyName: string;
  voen: string;
  taxMode: string;
  sector: string;
}

export interface RegisterInput extends CompanyInput {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  consent: boolean;
}

const SESSION_HINT = "bv:session";

/** Remembers only that someone was signed in here; the session itself is a cookie. */
function rememberSession(signedIn: boolean): void {
  try {
    if (signedIn) localStorage.setItem(SESSION_HINT, "1");
    else localStorage.removeItem(SESSION_HINT);
  } catch {
    // Storage may be blocked; the hint is optional.
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const me = await api.get<MeResponse>("/auth/me");
      rememberSession(Boolean(me.user));
      setState(me);
      setError(null);
    } catch (err) {
      // A network failure is not a sign-out: keep whoever was signed in.
      setError(err instanceof Error ? err.message : "Server cavab vermir");
    } finally {
      setLoading(false);
    }
  }, []);

  /** Anything that changes who is looking, or at which company. */
  const enter = useCallback(
    async (action: () => Promise<unknown>) => {
      await action();
      clearApiCache();
      await refresh();
    },
    [refresh],
  );

  useEffect(() => {
    queueMicrotask(() => void refresh());
    const signedOut = () => {
      clearApiCache();
      rememberSession(false);
      setState(null);
    };
    window.addEventListener("bv:unauthorized", signedOut);
    return () => window.removeEventListener("bv:unauthorized", signedOut);
  }, [refresh]);

  const value = useMemo<AuthContextValue>(() => {
    const role = state?.role ?? "viewer";
    return {
      user: state?.user ?? null,
      org: state?.org ?? null,
      orgs: state?.orgs ?? [],
      profile: state?.profile ?? null,
      role,
      canEdit: role === "owner" || role === "accountant",
      platformAdmin: state?.platformAdmin ?? false,
      subscription: state?.subscription ?? null,
      unread: state?.unread ?? 0,
      loading,
      error,
      signedOut,
      refresh,
      login: (email, password) => enter(() => api.post("/auth/login", { email, password }).then(() => setSignedOut(false))),
      register: (input) => enter(() => api.post("/auth/register", input).then(() => setSignedOut(false))),
      logout: () => enter(() => api.post("/auth/logout").then(() => setSignedOut(true))),
      switchOrg: (orgId) => enter(() => api.post("/orgs/switch", { orgId })),
      createOrg: (input) => enter(() => api.post("/orgs", input)),
    };
  }, [state, loading, error, signedOut, refresh, enter]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/* eslint-disable react-refresh/only-export-components */
/** Whether the last visit in this browser ended signed in. */
export function hadSession(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT) === "1";
  } catch {
    return false;
  }
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth AuthProvider daxilində istifadə olunmalıdır");
  return context;
}
