import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { hadSession, useAuth } from "../lib/auth";
import { useOrgPath } from "../lib/orgPath";
import { delay, REGISTER } from "./shared";
import "./site.css";

const NAV = [
  { to: "/imkanlar", label: "İmkanlar", motion: "appear--scale", delay: "0.16s" },
  { to: "/nece-isleyir", label: "Necə işləyir", motion: "appear--soft", delay: "0.28s" },
  { to: "/suallar", label: "Suallar", motion: "appear--scale", delay: "0.40s" },
  { to: "/qiymetler", label: "Qiymətlər", motion: "appear--soft", delay: "0.52s" },
];

function Header({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const { user, loading } = useAuth();
  const orgPath = useOrgPath();
  const signedIn = Boolean(user) || (loading && hadSession());
  const account = signedIn ? { to: orgPath("/dashboard"), label: "Kabinet" } : { to: "/login", label: "Daxil ol" };
  return (
    <header className="header">
      <Link to="/" className="logo appear appear--scale" style={delay("0.08s")} aria-label="BizVision AI, ana səhifə" onClick={onClose}>
        <svg className="logo-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <rect x="3.4" y="10" width="4" height="11" rx="2" />
          <rect x="10" y="3" width="4" height="18" rx="2" />
          <rect x="16.6" y="7" width="4" height="14" rx="2" />
        </svg>
        <span>BizVision<span className="logo-suffix"> AI</span></span>
      </Link>

      <nav id="site-nav" className="nav" aria-label="Əsas">
        {NAV.map((item) => (
          <NavLink key={item.to} to={item.to} onClick={onClose} className={`nav-link appear ${item.motion}`} style={delay(item.delay)}>
            {item.label}
          </NavLink>
        ))}
        <Link to={account.to} onClick={onClose} className="nav-link nav-account">{account.label}</Link>
      </nav>

      <div className="header-actions">
        <Link to={account.to} className="btn btn-ghost header-login appear appear--scale" style={delay("0.34s")}>{account.label}</Link>
        {!signedIn && <Link to={REGISTER} className="btn btn-solid header-cta appear appear--scale" style={delay("0.34s")}>Pulsuz başlayın</Link>}
      </div>

      <button
        type="button"
        className="burger appear appear--scale"
        style={delay("0.34s")}
        aria-controls="site-nav"
        aria-expanded={open}
        aria-label={open ? "Menyunu bağla" : "Menyunu aç"}
        onClick={onToggle}
      >
        <span className="burger-bars"><i /><i /><i /></span>
      </button>
    </header>
  );
}

interface ShellProps {
  title: string;
  /** One frame without scrolling on desktop. */
  locked?: boolean;
  background?: ReactNode;
  children: ReactNode;
}

/** Black frame shared by the public pages: header, phone menu and entrance motion. */
export function SiteShell({ title, locked = false, background, children }: ShellProps) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const { classList } = document.documentElement;
    classList.add("site");
    classList.toggle("site-locked", locked);
    return () => classList.remove("site", "site-locked");
  }, [locked]);

  // If the browser runs no animations, show everything at once.
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const items = [...(root.current?.querySelectorAll<HTMLElement>(".appear, .hero-photo") ?? [])];
        const animated = items.some((item) => item.getAnimations?.().some((a) => a.playState === "running" || a.playState === "finished"));
        if (!animated) items.forEach((item) => item.classList.add("is-in"));
      });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!open) return;
    document.body.classList.add("menu-open");
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 901px)");
    const onResize = () => {
      if (desktop.matches) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onResize);
    return () => {
      document.body.classList.remove("menu-open");
      window.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onResize);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className="bv-site"
      onAnimationEnd={(event) => {
        const target = event.target as HTMLElement;
        if (target.matches(".appear, .hero-photo")) target.classList.add("is-in");
      }}
    >
      <title>{title}</title>
      {background}
      <div className="page">
        <div className="menu-backdrop" onClick={() => setOpen(false)} />
        <Header open={open} onToggle={() => setOpen((value) => !value)} onClose={() => setOpen(false)} />
        {children}
      </div>
    </div>
  );
}
