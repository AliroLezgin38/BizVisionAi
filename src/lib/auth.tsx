import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  phone: string;
  role: string;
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
}

interface MeResponse {
  user: AuthUser | null;
  org: { id: string; name: string } | null;
  profile: BusinessProfile | null;
  role: string;
  subscription: { plan: string; status: string } | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  org: { id: string; name: string } | null;
  profile: BusinessProfile | null;
  role: string;
  subscription: { plan: string; status: string } | null;
  loading: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
}

export interface RegisterInput {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  companyName: string;
  voen: string;
  taxMode: "vat" | "simplified" | "simplified_catering" | "profit";
  sector: string;
  consent: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "include",
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(String(data.error ?? "Xəta baş verdi"));
  }
  return data as T;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await call<MeResponse>("/auth/me");
      setState(me);
    } catch {
      setState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => void refresh());
    const handler = () => setState(null);
    window.addEventListener("bv:unauthorized", handler);
    return () => window.removeEventListener("bv:unauthorized", handler);
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      await call("/auth/login", { email, password });
      await refresh();
    },
    [refresh],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      await call("/auth/register", input);
      await refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    await call("/auth/logout", {});
    setState(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: state?.user ?? null,
      org: state?.org ?? null,
      profile: state?.profile ?? null,
      role: state?.role ?? "viewer",
      subscription: state?.subscription ?? null,
      loading,
      refresh,
      login,
      register,
      logout,
    }),
    [state, loading, refresh, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/* eslint-disable react-refresh/only-export-components */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth AuthProvider daxilində istifadə olunmalıdır");
  return context;
}
