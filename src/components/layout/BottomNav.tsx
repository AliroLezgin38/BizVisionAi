import { FileSpreadsheet, LayoutGrid, Menu, Sparkles, Upload } from "lucide-react";
import { cx } from "../../lib/utils";
import { NavLink } from "../OrgLink";

const ITEMS = [
  { to: "/dashboard", label: "İcmal", icon: LayoutGrid },
  { to: "/sales", label: "Satışlar", icon: Upload },
  { to: "/invoices", label: "Qaimələr", icon: FileSpreadsheet },
  { to: "/copilot", label: "Köməkçi", icon: Sparkles },
];
const cell = "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px]";

/** Thumb-reach navigation on phones; the full menu opens from the last button. */
export function BottomNav({ onMenu }: { onMenu: () => void }) {
  return (
    <nav aria-label="Sürətli keçid" className="fixed inset-x-0 bottom-0 z-20 flex h-[calc(64px+env(safe-area-inset-bottom))] border-t border-line bg-black/85 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      {ITEMS.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className={({ isActive }) => cx(cell, isActive ? "font-medium text-ink" : "text-muted")}>
          <Icon size={20} strokeWidth={1.6} />
          {label}
        </NavLink>
      ))}
      <button type="button" onClick={onMenu} className={cx(cell, "text-muted")}>
        <Menu size={20} strokeWidth={1.6} />
        Menyu
      </button>
    </nav>
  );
}
