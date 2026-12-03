import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import AppLayout from "./components/layout/AppLayout";
import { useAuth } from "./lib/auth";
import { Loading } from "./components/ui/State";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import BusinessProfile from "./pages/BusinessProfile";
import SalesImport from "./pages/SalesImport";
import Contracts from "./pages/Contracts";
import Invoices from "./pages/Invoices";
import Counterparties from "./pages/Counterparties";
import TaxCalendar from "./pages/TaxCalendar";
import TaxMonths from "./pages/TaxMonths";
import Inventory from "./pages/Inventory";
import FinancialAnalytics from "./pages/FinancialAnalytics";
import AITrendSignals from "./pages/AITrendSignals";
import StockPricing from "./pages/StockPricing";
import AICopilot from "./pages/AICopilot";
import Reports from "./pages/Reports";
import Team from "./pages/Team";
import Billing from "./pages/Billing";
import Integrations from "./pages/Integrations";
import Admin from "./pages/Admin";
import Notifications from "./pages/Notifications";
import Settings from "./pages/Settings";

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="p-8"><Loading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8"><Loading /></div>;
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
        <Route element={<Protected><AppLayout /></Protected>}>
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
    </BrowserRouter>
  );
}
