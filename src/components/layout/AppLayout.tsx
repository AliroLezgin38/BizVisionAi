import { Suspense, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ErrorBoundary } from "../ErrorBoundary";
import { Loading } from "../ui/State";
import { FeedbackButton } from "./FeedbackButton";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { navItems } from "./navItems";

export default function AppLayout() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const current = navItems.find((n) => n.to === pathname) ?? navItems[0];

  return (
    <div className="min-h-screen bg-surface">
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <div className="lg:pl-[264px]">
        <Topbar title={current.title} onMenu={() => setOpen(true)} />
        <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 pb-24 sm:px-8 sm:py-8 sm:pb-24">
          <ErrorBoundary key={pathname}>
            <Suspense fallback={<Loading />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <FeedbackButton page={pathname} />
    </div>
  );
}
