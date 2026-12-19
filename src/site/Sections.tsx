import { useState, type ReactNode } from "react";
import { Minus, Plus } from "lucide-react";
import { azn } from "../lib/format";
import { useApi } from "../lib/useApi";
import { cx } from "../lib/utils";

/** Inverted text: used only for dates on which the owner has to act. */
function Deadline({ children }: { children: ReactNode }) {
  return <mark className="deadline">{children}</mark>;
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
          <h3>Mart satışları</h3>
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
      <h4>Aprel</h4>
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
    <section id="nece-isleyir" className="sec" tabIndex={-1}>
      <h2 className="sec-title">Satışı yükləyin, vergini sistem hesablasın</h2>
      <p className="sec-intro">Kiçik cədvəldə satılan sayı dəyişin, ƏDV və anbar qalığı dərhal yenilənəcək.</p>
      <SalesSheet />
      <div className="month-head">
        <h3>Bir ayınız belə keçir</h3>
        <p className="sec-intro">
          ƏDV ödəyicisi olan şirkət üçün nümunə. <Deadline>Belə işarələnən</Deadline> günlər vergi üçün son tarixlərdir. İstirahət gününə düşəndə sistem onu növbəti iş gününə keçirir.
        </p>
      </div>
      <div className="month">
        <Calendar />
        <ol>
          {MONTH.map((item) => (
            <li key={item.day}>
              <span className="month-day">{item.deadline ? <Deadline>{item.day}</Deadline> : item.day}</span>
              <div>
                <h4>{item.title}</h4>
                <p>{item.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ---------------- AI assistant ----------------

/** Answers follow from the March sales sheet above. */
const CHAT: { q: string; a: ReactNode; source: string }[] = [
  {
    q: "Martın ƏDV-sini nə vaxta qədər ödəməliyəm?",
    a: (
      <>
        Bəyannaməni və ödənişi <Deadline>20 aprelədək</Deadline> etməlisiniz. Mart satışlarınız üzrə hesablanan ƏDV {azn(61740)}-dır. Alışlardan əvəzləşdiriləcək məbləği mühasibinizlə dəqiqləşdirin.
      </>
    ),
    source: "Vergi Məcəlləsi, maddə 173.1 və 177-178",
  },
  {
    q: "Hansı məhsulu sifariş etməliyəm?",
    a: "18V drel. 4 ədəd qalıb, minimum 10 ədəddir, martda 8 ədəd satılıb. LED lampa və simsiz qulaqcıq hələ minimumdan çoxdur.",
    source: "Anbar qalığı və mart satışları",
  },
  {
    q: "Ən çox gəliri hansı məhsul gətirib?",
    a: `18V drel: ${azn(132000)}, mart satışının 38.5%-i. Ondan sonra simsiz qulaqcıq gəlir, ${azn(124600)}.`,
    source: "Mart satışları",
  },
];

export function Assistant() {
  const [active, setActive] = useState(0);
  const item = CHAT[active];
  return (
    <section id="komekci" className="sec chat" tabIndex={-1}>
      <div>
        <h2 className="sec-title">Sualı adi sözlə verin</h2>
        <p className="sec-intro">
          AI köməkçi satışlarınıza və sistemdəki vergi məlumatlarına baxıb cavab verir. Mənbəni də göstərir ki, mühasibiniz yoxlaya bilsin.
        </p>
        <div className="asks" role="group" aria-label="Nümunə suallar">
          {CHAT.map((entry, index) => (
            <button key={entry.q} type="button" aria-pressed={index === active} onClick={() => setActive(index)}>
              {entry.q}
            </button>
          ))}
        </div>
      </div>
      <figure aria-live="polite">
        <div key={active} className="chat-turn">
          <p className="chat-q">{item.q}</p>
          <div className="chat-a">
            <p>{item.a}</p>
            <p className="dim">Mənbə: {item.source}</p>
          </div>
        </div>
        <figcaption className="dim">Nümunə söhbət</figcaption>
      </figure>
    </section>
  );
}

// ---------------- Data ----------------

const SAFETY = [
  { title: "Hər şirkət ayrıdır", text: "Məlumatınızı yalnız komandanıza əlavə etdiyiniz adamlar görür." },
  { title: "Kim nə edib, yazılır", text: "Kabinetdə edilən dəyişikliklər əməliyyat jurnalında qalır." },
  { title: "İstədiyiniz vaxt götürürsünüz", text: "Sahib şirkətin məlumatını bir faylda yükləyə və ya hesabı tam silə bilər." },
  { title: "AI-a lazım olan qədər", text: "Rəqəmləri sistem özü hesablayır. Xarici modelə yalnız rəqəmsal göstəricilər və seçilmiş sənəd parçaları göndərilir." },
];

export function Safety() {
  return (
    <section id="melumat" className="sec safety" tabIndex={-1}>
      <h2 className="sec-title">Məlumat sizindir</h2>
      <dl>
        {SAFETY.map((item) => (
          <div key={item.title}>
            <dt>{item.title}</dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
    </section>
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
    <section id="suallar" className="sec split" tabIndex={-1}>
      <h2 className="sec-title">Tez-tez verilən suallar</h2>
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
    </section>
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
    <section id="qiymetler" className="sec" tabIndex={-1}>
      <h2 className="sec-title">Qiymətlər</h2>
      <p className="sec-intro">Qeydiyyat pulsuzdur və kart tələb etmir. Tarifi kabinetdə seçirsiniz.</p>
      <div className="plans-box">
      {data ? (
        <div className="plans">
          {data.plans.map((plan) => (
            <div key={plan.id} className="plan">
              <h3>{plan.name}</h3>
              <p className="plan-price">
                {azn(plan.priceAzn).replace(/\.00$/, "")} <span>ayda</span>
              </p>
              <ul>
                {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
              </ul>
            </div>
          ))}
        </div>
      ) : error ? (
        <div role="alert">
          <p className="sec-intro">Qiymətlər yüklənmədi. İnternet bağlantısını yoxlayıb yenidən cəhd edin.</p>
          <button type="button" className="btn btn-ghost" style={{ marginTop: 20 }} onClick={reload}>Yenidən yüklə</button>
        </div>
      ) : (
        <p className="sec-intro" role="status">Yüklənir...</p>
      )}
      </div>
    </section>
  );
}
