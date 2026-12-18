import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { lazy, Suspense, type ReactNode } from "react";
import AppLayout from "./components/layout/AppLayout";
import { hadSession, useAuth } from "./lib/auth";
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

const PUBLIC_PATHS = ["/imkanlar", "/nece-isleyir", "/suallar", "/qiymetler"];

function Protected() {
  const { user, org, loading, error } = useAuth();
  const location = useLocation();
  const gate = useSessionGate();
  // Visitors get the public page at once, without waiting for the session check.
  if (!user && location.pathname === "/" && ((!loading && !error) || !hadSession())) return <PublicSite />;
  if (gate) return gate;
  if (!user) return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  if (!org) return <OrgSetup />;
  // A different company means a fresh screen: nothing from the previous one may stay visible.
  return <AppLayout key={org.id} />;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  const gate = useSessionGate();
  if (gate) return gate;
  if (user) return <Navigate to={(location.state as { from?: string } | null)?.from ?? "/"} replace />;
  return children;
}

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
        <Route element={<Protected />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/business-profile" element={<BusinessProfile />} />
          <Route path="/sales" element={<SalesImport />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/contracts" element={<Contracts />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/counterparties" element={<Counterparties />} />
          <Route path="/tax-calendar" element={<TaxCalendar />} />
          <Route path="/tax-months" element={<TaxMonths />} />
          <Route path="/analytics" element={<FinancialAnalytics />} />
          <Route path="/trends" element={<AITrendSignals />} />
          <Route path="/stock" element={<StockPricing />} />
          <Route path="/copilot" element={<AICopilot />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/team" element={<Team />} />
          <Route path="/billing" element={<Billing />} />
          <Route path="/integrations" element={<Integrations />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
