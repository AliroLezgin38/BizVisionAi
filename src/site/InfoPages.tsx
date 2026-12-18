import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Minus, Plus } from "lucide-react";
import { azn } from "../lib/format";
import { useApi } from "../lib/useApi";
import { cx } from "../lib/utils";
import { delay, REGISTER } from "./shared";
import { SiteShell } from "./SiteShell";

/** Inverted text: used only for dates on which the owner has to act. */
function Deadline({ children }: { children: ReactNode }) {
  return <mark className="deadline">{children}</mark>;
}

function InfoPage({ title, heading, intro, children }: { title: string; heading: string; intro?: string; children: ReactNode }) {
  return (
    <SiteShell title={`${title} | BizVision AI`}>
      <main className="info">
        <h1 className="appear appear--soft" style={delay("0.16s")}>{heading}</h1>
        {intro && <p className="info-intro appear appear--soft" style={delay("0.28s")}>{intro}</p>}
        <div className="info-body appear appear--soft" style={delay("0.40s")}>{children}</div>
        <div className="info-end">
          <p>İlk satış faylınızı bu gün yükləyin.</p>
          <Link to={REGISTER} className="btn btn-solid">Pulsuz başlayın</Link>
        </div>
      </main>
    </SiteShell>
  );
}

// ---------------- Features ----------------

const FEATURES = [
  { title: "Vergi", text: "ƏDV, sadələşdirilmiş vergi, mənfəət vergisi və əməkhaqqı. Aylar üzrə hesablama, son tarixlər və xatırlatmalar." },
  { title: "Sənədlər", text: "Müqavilə şablonları, qaimələr və kontragent siyahısı. VÖEN formatı yazılan kimi yoxlanılır." },
  { title: "Anbar", text: "Məhsul kataloqu, qalıqlar və minimum stok. Azalan məhsul ayrıca görünür." },
  { title: "Analitika", text: "Satış, xərc və mənfəət aylar üzrə. Aylıq hesabatı PDF kimi yükləyirsiniz." },
  { title: "Bazar trendləri", text: "Satışlarınız axtarış trendləri ilə müqayisə olunur, stok və qiymət üçün tövsiyə çıxır." },
  { title: "Komanda", text: "Mühasib məlumat əlavə edir, izləyici yalnız baxır. Abunəliyi və komandanı sahib idarə edir." },
];

export function Features() {
  return (
    <InfoPage title="İmkanlar" heading="Kabinetdə nələr var" intro="Hər şirkət öz məlumatını yükləyir, qalan işlər bir kabinetdə gedir.">
      <dl className="feature-list">
        {FEATURES.map((item) => (
          <div key={item.title}>
            <dt>{item.title}</dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
    </InfoPage>
  );
}

// ---------------- How it works ----------------

const SAMPLE = [
  { name: "18V drel", price: 16500, stock: 12, min: 10, sold: 8 },
  { name: "LED lampa", price: 900, stock: 240, min: 60, sold: 96 },
  { name: "Simsiz qulaqcıq", price: 8900, stock: 30, min: 12, sold: 14 },
];

/** A small working sales sheet: the visitor changes quantities, the results follow. */
function SalesSheet() {
  const [sold, setSold] = useState(SAMPLE.map((row) => row.sold));
  const rows = SAMPLE.map((row, index) => ({ ...row, sold: sold[index], left: row.stock - sold[index] }));
  const net = rows.reduce((sum, row) => sum + row.price * row.sold, 0);
  const vat = Math.round(net * 0.18);
  const low = rows.filter((row) => row.left < row.min);

  function change(index: number, value: number) {
    const next = Math.max(0, Math.min(SAMPLE[index].stock, Math.trunc(value) || 0));
    setSold((current) => current.map((item, i) => (i === index ? next : item)));
  }

  return (
    <div className="sheet">
      <div className="sheet-table">
        <div className="sheet-head">
          <h2>Mart satışları</h2>
          <p>Nümunə. Sayları dəyişin.</p>
        </div>
        <table>
          <thead>
            <tr>
              <th>Məhsul</th>
              <th>Satılıb</th>
              <th className="sheet-price">Qiymət</th>
              <th>Məbləğ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td>
                  <div className="stepper">
                    <button type="button" onClick={() => change(index, row.sold - 1)} disabled={row.sold === 0} aria-label={`${row.name}: bir ədəd azalt`}>
                      <Minus size={14} />
                    </button>
                    <input
                      inputMode="numeric"
                      aria-label={`${row.name}: satılan say`}
                      value={row.sold}
                      onChange={(event) => change(index, Number(event.target.value.replace(/\D/g, "")))}
                    />
                    <button type="button" onClick={() => change(index, row.sold + 1)} disabled={row.left === 0} aria-label={`${row.name}: bir ədəd artır`}>
                      <Plus size={14} />
                    </button>
                  </div>
                </td>
                <td className="sheet-price">{azn(row.price)}</td>
                <td>{azn(row.price * row.sold)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sheet-result" aria-live="polite">
        <p className="dim">Satışdan hesablanan ƏDV (18%)</p>
        <p className="sheet-vat">{azn(vat)}</p>
        <p>
          Satış {azn(net)}. Bəyannamə və ödəniş üçün son gün <Deadline>20 aprel</Deadline>
        </p>
        <div className="sheet-stock">
          {low.length ? (
            low.map((row) => (
              <p key={row.name}>
                <b>{row.name}:</b> {row.left === 0 ? "bitib" : `${row.left} ədəd qalıb`}, minimum {row.min}. Sifariş vaxtıdır.
              </p>
            ))
          ) : (
            <p>Anbarda bütün məhsullar minimumdan çoxdur.</p>
          )}
        </div>
      </div>
    </div>
  );
}

const MONTH = [
  { day: 2, title: "Satış faylını yükləyin", text: "Excel və ya CSV. Sütunları sistem tanıyır, uyğun gəlməyəni özünüz seçirsiniz." },
  { day: 8, title: "Müqavilə və qaimə hazırlayın", text: "Müqavilə şablondan yaranır, PDF kimi yüklənir. Qaimə üçün XML faylı da hazır olur." },
  { day: 15, title: "Əməkhaqqı ödənişləri", text: "Gəlir vergisi və sığorta haqları hesablanmış olur. 7 gün və 1 gün qalmış xatırladırıq.", deadline: true },
  { day: 20, title: "ƏDV bəyannaməsi", text: "Martın məbləği satışlarınızdan yığılıb. Siz yoxlayıb təqdim edirsiniz.", deadline: true },
];

/** April: 30 days, the 1st is a Thursday. */
function Calendar() {
  return (
    <div className="calendar" aria-hidden="true">
      <h3>Aprel</h3>
      <div className="calendar-grid">
        {["B.e", "Ç.a", "Ç", "C.a", "C", "Ş", "B"].map((day) => <span key={day} className="dim">{day}</span>)}
        {Array.from({ length: 33 }, (_, index) => {
          const day = index - 2;
          const event = MONTH.find((item) => item.day === day);
          return (
            <span key={index} className={cx("day", event && (event.deadline ? "day--deadline" : "day--event"))}>
              {day > 0 ? day : ""}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function HowItWorks() {
  return (
    <InfoPage
      title="Necə işləyir"
      heading="Satışı yükləyin, vergini sistem hesablasın"
      intro="Aşağıdakı kiçik cədvəldə satılan sayı dəyişin, nəticə dərhal yenilənəcək."
    >
      <SalesSheet />
      <section className="info-section">
        <h2>Bir ayınız belə keçir</h2>
        <p className="info-intro">
          ƏDV ödəyicisi olan şirkət üçün nümunə. <Deadline>Ağ günlər</Deadline> vergi üçün son tarixlərdir. İstirahət gününə düşəndə sistem onu növbəti iş gününə keçirir.
        </p>
        <div className="month">
          <Calendar />
          <ol>
            {MONTH.map((item) => (
              <li key={item.day}>
                <span className="month-day">{item.deadline ? <Deadline>{item.day}</Deadline> : item.day}</span>
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="info-section chat">
        <div>
          <h2>Sualı adi sözlə verin</h2>
          <p className="info-intro">
            AI köməkçi satışlarınıza və sistemdəki vergi məlumatlarına baxıb cavab verir. Mənbəni də göstərir ki, mühasibiniz yoxlaya bilsin.
          </p>
        </div>
        <figure>
          <p className="chat-q">Martın ƏDV-sini nə vaxta qədər ödəməliyəm?</p>
          <div className="chat-a">
            <p>
              Bəyannaməni və ödənişi <Deadline>20 aprelədək</Deadline> etməlisiniz. Mart satışlarınız üzrə hesablanan ƏDV ₼ 617.40-dır. Alışlardan əvəzləşdiriləcək məbləği mühasibinizlə dəqiqləşdirin.
            </p>
            <p className="dim">Mənbə: Vergi Məcəlləsi, maddə 173.1 və 177-178</p>
          </div>
          <figcaption className="dim">Nümunə söhbət</figcaption>
        </figure>
      </section>
    </InfoPage>
  );
}

// ---------------- Questions ----------------

const QUESTIONS = [
  { q: "Məlumatlarımı başqa şirkətlər görə bilər?", a: "Xeyr. Hər şirkətin məlumatı ayrıdır. Onu yalnız sizin komandaya əlavə etdiyiniz adamlar görür." },
  { q: "Hansı faylları yükləyə bilərəm?", a: "Excel (.xlsx, .xls) və CSV. Satış, məhsul, xərc və kontragent siyahılarını yükləmək olar. Hər biri üçün nümunə fayl var." },
  { q: "Sistem bəyannaməni mənim yerimə təqdim edir?", a: "Xeyr. BizVision məbləği və son tarixi hazırlayır, təqdimatı siz və ya mühasibiniz edir. ƏDV hesablaması satışdan yaranan ƏDV-ni göstərir, alışların əvəzləşdirilməsini mühasib aparır." },
  { q: "1C və ya başqa proqramla işləyir?", a: "Bəli, API açarı ilə satış və məhsul məlumatını avtomatik ötürmək olar. Qoşulma qaydası kabinetdə, İnteqrasiyalar bölməsindədir." },
  { q: "AI köməkçinin cavabına güvənmək olar?", a: "Cavabın yanında istifadə olunan mənbələr göstərilir ki, yoxlaya biləsiniz. Vergi və hüquq məsələlərində son qərardan əvvəl mütəxəssislə məsləhətləşin." },
];

export function Questions() {
  return (
    <InfoPage title="Suallar" heading="Tez-tez verilən suallar">
      <div className="questions">
        {QUESTIONS.map((item) => (
          <details key={item.q}>
            <summary>
              {item.q}
              <Plus size={20} aria-hidden="true" />
            </summary>
            <p>{item.a}</p>
          </details>
        ))}
      </div>
    </InfoPage>
  );
}

// ---------------- Pricing ----------------

interface Plan {
  id: string;
  name: string;
  priceAzn: number;
  features: string[];
}

export function Pricing() {
  const { data, error, reload } = useApi<{ plans: Plan[] }>("/billing/plans", { fresh: false });
  return (
    <InfoPage title="Qiymətlər" heading="Qiymətlər" intro="Qeydiyyat pulsuzdur və kart tələb etmir. Tarifi kabinetdə seçirsiniz.">
      {data ? (
        <div className="plans">
          {data.plans.map((plan) => (
            <section key={plan.id}>
              <h2>{plan.name}</h2>
              <p className="plan-price">
                {azn(plan.priceAzn).replace(/\.00$/, "")} <span>ayda</span>
              </p>
              <ul>
                {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
              </ul>
            </section>
          ))}
        </div>
      ) : error ? (
        <div role="alert">
          <p className="info-intro">Qiymətlər yüklənmədi. İnternet bağlantısını yoxlayıb yenidən cəhd edin.</p>
          <button type="button" className="btn btn-ghost" style={{ marginTop: 20 }} onClick={reload}>Yenidən yüklə</button>
        </div>
      ) : (
        <p className="info-intro" role="status">Yüklənir...</p>
      )}
    </InfoPage>
  );
}
