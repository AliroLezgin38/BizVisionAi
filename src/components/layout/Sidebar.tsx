import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { LogOut, X } from "lucide-react";
import { cx } from "../../lib/utils";
import { useAuth } from "../../lib/auth";
import { Link, NavLink } from "../OrgLink";
import { FeedbackButton } from "./FeedbackButton";
import { navGroups, navItems } from "./navItems";
import { Logo } from "./Logo";

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, platformAdmin, logout } = useAuth();
  const { pathname } = useLocation();
  const initials = (user?.full_name ?? "BV")
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      <div
        className={cx("fixed inset-0 z-30 bg-black/60 backdrop-blur-sm transition-opacity duration-300 lg:hidden", open ? "opacity-100" : "pointer-events-none opacity-0")}
        onClick={onClose}
      />
      <aside
        className={cx(
          "fixed inset-y-0 left-0 z-40 flex w-[min(300px,86vw)] flex-col border-r border-line bg-canvas px-3 pb-[max(1rem,env(safe-area-inset-bottom))] transition-[transform,visibility] duration-300 lg:visible lg:w-[256px] lg:translate-x-0",
          open ? "visible translate-x-0" : "invisible -translate-x-full",
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between px-3">
          <Link to="/dashboard" aria-label="İcmal" onClick={onClose}><Logo /></Link>
          <button type="button" className="grid h-10 w-10 place-items-center rounded-md text-muted hover:text-ink lg:hidden" onClick={onClose} aria-label="Bağla">
            <X size={20} />
          </button>
        </div>

        <nav aria-label="Əsas menyu" className="mt-2 flex-1 space-y-5 overflow-y-auto overscroll-contain pb-4">
          {navGroups.map((group) => {
            const items = navItems.filter((item) => item.group === group && (!item.adminOnly || platformAdmin));
            if (!items.length) return null;
            return (
              <div key={group}>
                <div className="px-3 pb-1.5 text-xs text-[#8a8a8a]">{group}</div>
                <div className="space-y-0.5">
                  {items.map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      onClick={onClose}
                      className={({ isActive }) =>
                        cx(
                          "flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm leading-tight lg:py-2",
                          isActive ? "pill-active font-medium" : "border-transparent text-[#c4c4c4] hover:bg-surface hover:text-ink",
                        )
                      }
                    >
                      <Icon size={18} strokeWidth={1.6} className="shrink-0" />
                      {label}
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-line pt-2">
          <FeedbackButton page={pathname} />
          <div className="mt-1 flex items-center gap-3 px-3 py-2">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line-strong bg-surface text-xs font-medium">{initials}</div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{user?.full_name ?? "İstifadəçi"}</div>
              <div className="truncate text-xs text-muted">{user?.email}</div>
            </div>
            <button type="button" onClick={() => void logout()} className="grid h-10 w-10 place-items-center rounded-md text-muted hover:bg-surface hover:text-ink" aria-label="Çıxış">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
