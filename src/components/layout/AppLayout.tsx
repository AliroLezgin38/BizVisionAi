import { Suspense, useCallback, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ErrorBoundary } from "../ErrorBoundary";
import { Loading } from "../ui/State";
import { BottomNav } from "./BottomNav";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { navItems } from "./navItems";

export default function AppLayout() {
  const [open, setOpen] = useState(false);
  const openMenu = useCallback(() => setOpen(true), []);
  const closeMenu = useCallback(() => setOpen(false), []);
  const { pathname } = useLocation();
  // "/sirket-adi/sales" → "/sales"
  const page = pathname.replace(/^\/[^/]+/, "").replace(/\/+$/, "");
  const current = navItems.find((n) => n.to === page) ?? navItems[0];

  return (
    <div className="min-h-screen bg-canvas">
      <Sidebar open={open} onClose={closeMenu} />
      <div className="lg:pl-[256px]">
        <Topbar title={current.title} onMenu={openMenu} />
        <main className="mx-auto max-w-[1400px] space-y-4 px-4 pb-28 pt-6 sm:space-y-6 sm:px-6 sm:pt-8 md:pb-16 lg:px-8">
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<Loading />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <BottomNav onMenu={openMenu} />
    </div>
  );
}
