import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import { ThemeToggle } from "../components/ThemeToggle";
import { cx } from "../lib/utils";
import { delay, REGISTER, useAccountLink } from "./shared";
import "./site.css";

const NAV = [
  { id: "imkanlar", label: "İmkanlar", motion: "appear--scale", delay: "0.16s" },
  { id: "nece-isleyir", label: "Necə işləyir", motion: "appear--soft", delay: "0.28s" },
  { id: "qiymetler", label: "Qiymətlər", motion: "appear--scale", delay: "0.40s" },
  { id: "suallar", label: "Suallar", motion: "appear--soft", delay: "0.52s" },
];

/** Whether the page has moved under the header, and which section is in the middle of the screen. */
function usePosition() {
  const [scrolled, setScrolled] = useState(false);
  const [section, setSection] = useState("");
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          setSection((current) => (isIntersecting ? target.id : current === target.id ? "" : current));
        }
      },
      { rootMargin: "-45% 0px -54% 0px" },
    );
    document.querySelectorAll(".bv-site .sec[id]").forEach((item) => watcher.observe(item));
    return () => {
      window.removeEventListener("scroll", onScroll);
      watcher.disconnect();
    };
  }, []);
  return { scrolled, section };
}

/** Opens the section named in the address; a link to "/" goes back to the top. */
function useSectionLinks() {
  const { hash, key } = useLocation();
  const type = useNavigationType();
  const first = useRef(true);
  useEffect(() => {
    const behavior = first.current ? "instant" : "auto"; // "auto" follows the smooth scrolling set in CSS
    first.current = false;
    if (hash) {
      const target = document.getElementById(hash.slice(1));
      target?.scrollIntoView({ behavior });
      target?.focus({ preventScroll: true });
    } else if (type === "PUSH") {
      window.scrollTo({ top: 0, behavior });
    }
  }, [hash, key, type]);
}

function Header({ open, onToggle, onClose }: { open: boolean; onToggle: () => void; onClose: () => void }) {
  const { signedIn, ...account } = useAccountLink();
  const { scrolled, section } = usePosition();
  return (
    <header className={cx("header", scrolled && "header--over")}>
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
          <Link key={item.id} to={`/#${item.id}`} aria-current={section === item.id || undefined} onClick={onClose} className={`nav-link appear ${item.motion}`} style={delay(item.delay)}>
            {item.label}
          </Link>
        ))}
        <Link to={account.to} onClick={onClose} className="nav-link nav-account">{account.label}</Link>
        <ThemeToggle className="nav-theme" withLabel />
      </nav>

      <div className="header-actions">
        <ThemeToggle className="btn btn-ghost header-theme appear appear--scale" />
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
  background?: ReactNode;
  children: ReactNode;
}

/** Black frame of the public site: header, phone menu, section links and entrance motion. */
export function SiteShell({ title, background, children }: ShellProps) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useSectionLinks();

  useLayoutEffect(() => {
    const { classList } = document.documentElement;
    classList.add("site");
    return () => classList.remove("site");
  }, []);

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
