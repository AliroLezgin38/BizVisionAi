import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import AppLayout from "./components/layout/AppLayout";
import { useAuth } from "./lib/auth";
import { orgSlug, useOrgPath } from "./lib/orgPath";
import { ErrorNote, Loading } from "./components/ui/State";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Toaster } from "./components/Toaster";
import OrgSetup from "./pages/OrgSetup";

// Every page is its own chunk, so the first screen does not download all of them.
const Landing = lazy(() => import("./pages/Landing"));
const Login = lazy(() => import("./pages/Login"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const BusinessProfile = lazy(() => import("./pages/BusinessProfile"));
const SalesImport = lazy(() => import("./pages/SalesImport"));
const Contracts = lazy(() => import("./pages/Contracts"));
const Invoices = lazy(() => import("./pages/Invoices"));
const Counterparties = lazy(() => import("./pages/Counterparties"));
const TaxCalendar = lazy(() => import("./pages/TaxCalendar"));
const TaxMonths = lazy(() => import("./pages/TaxMonths"));
const Inventory = lazy(() => import("./pages/Inventory"));
const FinancialAnalytics = lazy(() => import("./pages/FinancialAnalytics"));
const AITrendSignals = lazy(() => import("./pages/AITrendSignals"));
const StockPricing = lazy(() => import("./pages/StockPricing"));
const AICopilot = lazy(() => import("./pages/AICopilot"));
const Reports = lazy(() => import("./pages/Reports"));
const Team = lazy(() => import("./pages/Team"));
const Billing = lazy(() => import("./pages/Billing"));
const Integrations = lazy(() => import("./pages/Integrations"));
const Admin = lazy(() => import("./pages/Admin"));
const Notifications = lazy(() => import("./pages/Notifications"));
const Settings = lazy(() => import("./pages/Settings"));

function Screen({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-xl p-8">{children}</div>;
}

/** Waits for the session check; a server outage is reported instead of looking like a sign-out. */
function useSessionGate(): ReactNode {
  const { user, loading, error } = useAuth();
  if (loading) return <Screen><Loading /></Screen>;
  if (error && !user) return <Screen><ErrorNote message={error} /></Screen>;
  return null;
}

/** The public site is black: while it loads, show nothing rather than a white card. */
function PublicSite() {
  return <Suspense fallback={null}><Landing /></Suspense>;
}

const PUBLIC_PATHS = ["/", "/imkanlar", "/nece-isleyir", "/suallar", "/qiymetler"];

function Protected({ children }: { children: ReactNode }) {
  const { user, org, signedOut } = useAuth();
  const location = useLocation();
  const gate = useSessionGate();
  if (gate) return gate;
  if (!user) return <Navigate to="/login" replace state={signedOut ? null : { from: `${location.pathname}${location.search}` }} />;
  if (!org) return <OrgSetup />;
  return children;
}

/**
 * Keeps the address and the open company in step: opening another of the
 * person's companies by its address switches to it, while a company changed
 * from inside the app (created, left, renamed) updates the address.
 */
function OrgGate() {
  const { org, orgs, switchOrg } = useAuth();
  const { slug = "" } = useParams();
  const { pathname, search } = useLocation();
  const [settled, setSettled] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const orgId = org?.id ?? null;
  const current = org ? orgSlug(org, orgs) : "";
  const matches = slug === current;
  if (matches && settled !== orgId) setSettled(orgId);

  const addressChanged = settled === null || settled === orgId;
  const target = !matches && addressChanged && failed !== slug ? (orgs.find((item) => orgSlug(item, orgs) === slug)?.id ?? null) : null;

  useEffect(() => {
    if (target) switchOrg(target).catch(() => setFailed(slug));
  }, [target, slug, switchOrg]);

  if (matches) return <AppLayout key={orgId} />; // a fresh screen for every company
  if (target) return <Screen><Loading /></Screen>;
  return <Navigate to={`/${current}${pathname.replace(/^\/[^/]+/, "")}${search}`} replace />;
}

/** Addresses without a company ("/sales", links in old e-mails) open in the current one. */
function ToOrg() {
  const { pathname, search } = useLocation();
  return <Navigate to={useOrgPath()(`${pathname}${search}`)} replace />;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const orgPath = useOrgPath();
  const location = useLocation();
  const gate = useSessionGate();
  if (gate) return gate;
  if (user) return <Navigate to={(location.state as { from?: string } | null)?.from ?? orgPath("/dashboard")} replace />;
  return children;
}

const PANEL: [string, ReactNode][] = [
  ["dashboard", <Dashboard />],
  ["business-profile", <BusinessProfile />],
  ["sales", <SalesImport />],
  ["inventory", <Inventory />],
  ["contracts", <Contracts />],
  ["invoices", <Invoices />],
  ["counterparties", <Counterparties />],
  ["tax-calendar", <TaxCalendar />],
  ["tax-months", <TaxMonths />],
  ["analytics", <FinancialAnalytics />],
  ["trends", <AITrendSignals />],
  ["stock", <StockPricing />],
  ["copilot", <AICopilot />],
  ["reports", <Reports />],
  ["team", <Team />],
  ["billing", <Billing />],
  ["integrations", <Integrations />],
  ["admin", <Admin />],
  ["notifications", <Notifications />],
  ["settings", <Settings />],
];

export default function App() {
  return (
    <BrowserRouter>
      <Toaster />
      <ErrorBoundary>
      <Suspense fallback={<Screen><Loading /></Screen>}>
      <Routes>
        <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
        {PUBLIC_PATHS.map((path) => <Route key={path} path={path} element={<PublicSite />} />)}
        <Route path="/reset-password" element={<ResetPassword />} />
        {PANEL.map(([path]) => <Route key={path} path={`/${path}`} element={<Protected><ToOrg /></Protected>} />)}
        <Route path="/:slug" element={<Protected><OrgGate /></Protected>}>
          {PANEL.map(([path, page]) => <Route key={path} path={path} element={page} />)}
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="*" element={<Navigate to="../dashboard" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
