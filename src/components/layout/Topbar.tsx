import { Bell, Building2, Menu } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { GlobalSearch } from "./GlobalSearch";

export function Topbar({ title, onMenu }: { title: string; onMenu: () => void }) {
  const { org, orgs, unread, switchOrg } = useAuth();

  return (
    <header className="sticky top-0 z-20 flex h-[76px] items-center gap-3 border-b border-line bg-white px-4 sm:h-[87px] sm:px-8">
      <button className="rounded-lg p-2 lg:hidden" onClick={onMenu} aria-label="Menyu">
        <Menu size={22} />
      </button>
      <div className="min-w-0 flex-1">
        {orgs.length > 1 ? (
          <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
            <Building2 size={14} className="shrink-0" />
            <select
              aria-label="Şirkət"
              value={org?.id}
              onChange={(event) => void switchOrg(event.target.value)}
              className="min-w-0 max-w-full truncate bg-transparent outline-none"
            >
              {orgs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="hidden truncate text-sm text-muted sm:block">{org?.name}</div>
        )}
        <div className="truncate text-lg font-semibold sm:text-xl">{title}</div>
      </div>
      <GlobalSearch />
      <Link to="/notifications" className="relative rounded-lg p-2" aria-label={`Bildirişlər: ${unread} oxunmamış`}>
        <Bell size={22} />
        {unread > 0 && (
          <span className="absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </header>
  );
}
