import { NavLink } from "react-router-dom";
import { ArrowRight, LogOut, Sparkles, X } from "lucide-react";
import { cx } from "../../lib/utils";
import { useAuth } from "../../lib/auth";
import { navGroups, navItems } from "./navItems";
import { Logo } from "./Logo";

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, org, subscription, platformAdmin, logout } = useAuth();
  const initials = (user?.full_name ?? "BV")
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-navy/50 lg:hidden" onClick={onClose} />}
      <aside
        className={cx(
          "fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col bg-navy px-4 py-6 transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-1">
          <Logo />
          <button className="text-white lg:hidden" onClick={onClose} aria-label="Bağla">
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar-scroll mt-6 flex-1 space-y-4 overflow-y-auto pr-1">
          {navGroups.map((group) => {
            const items = navItems.filter((item) => item.group === group && (!item.adminOnly || platformAdmin));
            if (!items.length) return null;
            return (
              <div key={group}>
                <div className="px-3 pb-2 text-[10px] font-medium uppercase tracking-[0.16em] text-slate-500">{group}</div>
                <div className="space-y-0.5">
                  {items.map(({ to, label, icon: Icon }) => (
                    <NavLink
                      key={to}
                      to={to}
                      end={to === "/"}
                      onClick={onClose}
                      className={({ isActive }) =>
                        cx(
                          "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] leading-tight",
                          isActive
                            ? "bg-navy-soft font-medium text-white"
                            : "text-slate-300 hover:bg-navy-soft/60 hover:text-white",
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

        <div className="mt-4 rounded-2xl bg-navy-soft p-4">
          <div className="flex items-center gap-2 text-sm text-slate-200">
            <Sparkles size={16} className="text-indigo-300" />
            <span className="truncate">{org?.name ?? "BizVision"}</span>
          </div>
          <div className="mt-1 font-semibold text-white">
            {subscription ? `BizVision ${subscription.plan.charAt(0).toUpperCase()}${subscription.plan.slice(1)}` : "BizVision"}
          </div>
          <NavLink to="/billing" className="mt-2 inline-flex items-center gap-2 text-xs text-white">
            Planı idarə et <ArrowRight size={14} />
          </NavLink>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-300 text-xs font-semibold text-navy">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{user?.full_name ?? "İstifadəçi"}</div>
            <div className="truncate text-xs text-slate-400">{user?.email}</div>
          </div>
          <button onClick={() => void logout()} className="rounded-lg p-2 text-slate-400 hover:text-white" aria-label="Çıxış">
            <LogOut size={16} />
          </button>
        </div>
      </aside>
    </>
  );
}
