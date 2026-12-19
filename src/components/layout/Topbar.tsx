import { Bell, ChevronsUpDown, Menu } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { orgSlug } from "../../lib/orgPath";
import { Link } from "../OrgLink";
import { ThemeToggle } from "../ThemeToggle";
import { GlobalSearch } from "./GlobalSearch";

export function Topbar({ title, onMenu }: { title: string; onMenu: () => void }) {
  const { org, orgs, unread } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-1 border-b border-line bg-bar px-4 backdrop-blur-xl sm:gap-2 sm:px-6 lg:px-8">
      <button type="button" className="-ml-2 hidden h-10 w-10 place-items-center rounded-md hover:bg-surface md:grid lg:hidden" onClick={onMenu} aria-label="Menyu">
        <Menu size={20} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col text-sm sm:flex-row sm:items-center sm:gap-2">
        {orgs.length > 1 ? (
          <label className="relative flex min-w-0 max-w-full items-center text-muted sm:max-w-[45%]">
            <select
              aria-label="Şirkət"
              value={org?.id}
              onChange={(event) => {
                // The address decides which company is open (see OrgGate).
                const next = orgs.find((item) => item.id === event.target.value);
                if (next) navigate(`/${orgSlug(next, orgs)}/dashboard`);
              }}
              className="min-w-0 max-w-full appearance-none truncate bg-transparent pr-5 !text-[13px] outline-none hover:text-ink sm:!text-sm"
            >
              {orgs.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <ChevronsUpDown size={13} className="pointer-events-none absolute right-0" />
          </label>
        ) : (
          <div className="truncate text-[13px] text-muted sm:text-sm">{org?.name}</div>
        )}
        <span className="hidden text-muted opacity-50 sm:inline" aria-hidden="true">/</span>
        <div className="truncate font-medium">{title}</div>
      </div>
      <GlobalSearch />
      <ThemeToggle className="grid h-10 w-10 shrink-0 place-items-center rounded-md hover:bg-surface" />
      <Link to="/notifications" className="relative -mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-md hover:bg-surface" aria-label={`Bildirişlər: ${unread} oxunmamış`}>
        <Bell size={20} strokeWidth={1.7} />
        {unread > 0 && (
          <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-ink px-1 text-[10px] font-semibold text-canvas">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </header>
  );
}
