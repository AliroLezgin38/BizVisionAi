import { useRef, useState, type KeyboardEvent } from "react";
import { useTheme } from "../lib/theme";

/** "./shots/vergi-d-light.webp": section, d(esktop) or m(obile), look. */
const SHOTS = import.meta.glob<string>("./shots/*.webp", { eager: true, query: "?url", import: "default" });

const VIEWS = [
  { id: "satis", label: "Satış", text: "Satış, xərc və mənfəət aylar üzrə bir ekrandadır. Aylıq hesabatı PDF kimi yükləyirsiniz." },
  { id: "vergi", label: "Vergi", text: "ƏDV, sadələşdirilmiş vergi, mənfəət vergisi və əməkhaqqı. Məbləğ satışlarınızdan hesablanır, son tarixdən əvvəl xatırladırıq." },
  { id: "senedler", label: "Sənədlər", text: "Müqavilə şablondan yaranır, PDF və DOCX kimi yüklənir. Qaimənin XML faylı portal üçün hazır olur." },
  { id: "anbar", label: "Anbar", text: "Hər məhsulun qalığı, qiyməti və marjası görünür. Minimumdan aşağı düşən məhsul ayrıca işarələnir." },
  { id: "tovsiye", label: "Tövsiyələr", text: "Satış sürətinə və bazar trendlərinə baxıb nəyi nə qədər sifariş etməyi təklif edir. Qərarı siz verirsiniz." },
  { id: "komanda", label: "Komanda", text: "Mühasib məlumat əlavə edir, izləyici yalnız baxır. Komandanı və abunəliyi sahib idarə edir." },
];

/** Real screens of the panel, filled with the demo company. */
export function Showcase() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const view = VIEWS[active];
  const theme = useTheme();
  const shot = (device: "d" | "m") => SHOTS[`./shots/${view.id}-${device}-${theme}.webp`];

  function onKey(event: KeyboardEvent) {
    const last = VIEWS.length - 1;
    const moves: Record<string, number> = {
      ArrowRight: active === last ? 0 : active + 1,
      ArrowLeft: active === 0 ? last : active - 1,
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <section id="imkanlar" className="sec showcase" tabIndex={-1}>
      <h2 className="sec-title">Bütün iş bir kabinetdə</h2>
      <div className="tabs" role="tablist" aria-label="Kabinetin bölmələri" onKeyDown={onKey}>
        {VIEWS.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => {
              tabs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={index === active}
            aria-controls="showcase-view"
            tabIndex={index === active ? 0 : -1}
            onClick={() => setActive(index)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div id="showcase-view" role="tabpanel" aria-labelledby={`tab-${view.id}`}>
        <p className="showcase-text">{view.text}</p>
        <div className="frame">
          <picture key={`${view.id}-${theme}`}>
            <source media="(max-width: 560px)" srcSet={shot("m")} width={780} height={1520} />
            <img
              src={shot("d")}
              width={1920}
              height={1200}
              loading="lazy"
              decoding="async"
              alt={`BizVision kabineti, ${view.label} bölməsi, nümunə şirkətin məlumatı ilə`}
            />
          </picture>
        </div>
      </div>
    </section>
  );
}
