import { useEffect, useState } from "react";
import { Bell, Menu, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { api } from "../../lib/api";

interface NotificationItem {
  read_at: string | null;
}

export function Topbar({ title, onMenu }: { title: string; onMenu: () => void }) {
  const { user, org } = useAuth();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;
    api
      .get<{ notifications: NotificationItem[] }>("/notifications")
      .then((data) => {
        if (!active) return;
        const count = (data?.notifications ?? []).filter((item) => !item.read_at).length;
        setUnread(count);
      })
      .catch(() => {
        if (active) setUnread(0);
      });
    return () => {
      active = false;
    };
  }, []);

  const initials = (user?.full_name ?? "BV")
    .split(" ")
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <header className="sticky top-0 z-20 flex h-[76px] items-center gap-3 border-b border-line bg-white px-4 sm:h-[87px] sm:px-8">
      <button className="rounded-lg p-2 lg:hidden" onClick={onMenu} aria-label="Menyu">
        <Menu size={22} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="hidden text-sm text-muted sm:block">{org?.name ?? "Workspace"}</div>
        <div className="truncate text-lg font-semibold sm:text-xl">{title}</div>
      </div>
      <div className="hidden h-[46px] w-[250px] items-center gap-3 rounded-xl bg-surface px-4 text-sm text-muted md:flex">
        <Search size={18} />
        <span className="flex-1">Sənədlərdə axtar...</span>
      </div>
      <Link to="/notifications" className="relative rounded-lg p-2" aria-label="Bildirişlər">
        <Bell size={22} />
        {unread > 0 && (
          <span className="absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-semibold text-white">
            {unread}
          </span>
        )}
      </Link>
      <div className="grid h-10 w-10 place-items-center rounded-full bg-slate-300 text-xs font-semibold text-navy">
        {initials}
      </div>
    </header>
  );
}
