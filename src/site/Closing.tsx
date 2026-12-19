import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { WaveVideo } from "../components/WaveVideo";
import { REGISTER, useAccountLink } from "./shared";

/** The wave returns at the end; its video exists only while this part is near the screen. */
export function Closing() {
  const box = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const { signedIn, to } = useAccountLink();

  useEffect(() => {
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "300px 0px" });
    if (box.current) watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);

  return (
    <section ref={box} className="closing">
      {near && <WaveVideo className="closing-wave" />}
      <div className="closing-copy">
        <h2 className="sec-title">İlk satış faylınızı bu gün yükləyin</h2>
        <Link to={signedIn ? to : REGISTER} className="btn btn-solid">{signedIn ? "Kabinetə keçin" : "Pulsuz başlayın"}</Link>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <span>© {new Date().getFullYear()} BizVision AI</span>
      <nav aria-label="Səhifənin sonu">
        <Link to="/#kalkulyator">Vergi kalkulyatoru</Link>
        <Link to="/#komekci">AI köməkçi</Link>
        <Link to="/#melumat">Məlumat təhlükəsizliyi</Link>
        <Link to="/#qiymetler">Qiymətlər</Link>
        <Link to="/login">Giriş</Link>
      </nav>
    </footer>
  );
}
