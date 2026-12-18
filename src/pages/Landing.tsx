import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Minus, Plus } from "lucide-react";
import { Logo } from "../components/layout/Logo";
import { azn } from "../lib/format";
import { useApi } from "../lib/useApi";
import { cx } from "../lib/utils";

const REGISTER = "/login?mode=register";
const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
const wrap = "mx-auto w-full max-w-[1160px] px-5 sm:px-8";
const heading = "font-display text-[32px] font-bold leading-[1.1] tracking-tight sm:text-[42px]";

/** Yellow marker: used only for dates on which the owner has to act. */
function Deadline({ children }: { children: ReactNode }) {
  return <mark className="deadline-mark whitespace-nowrap px-1 text-ink">{children}</mark>;
}

// ---------------- Hero: a small working sales sheet ----------------

const SAMPLE = [
  { name: "18V drel", price: 16500, stock: 12, min: 10, sold: 8 },
  { name: "LED lampa", price: 900, stock: 240, min: 60, sold: 96 },
  { name: "Simsiz qulaqcıq", price: 8900, stock: 30, min: 12, sold: 14 },
];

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
    <div className="grid overflow-hidden rounded-2xl bg-white text-ink shadow-[0_24px_60px_-24px_rgba(17,26,54,.55)] lg:grid-cols-[1.35fr_1fr]">
      <div className="p-5 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="font-display text-xl font-bold">Mart satışları</h2>
          <p className="text-sm text-muted">Nümunə. Sayları dəyişin.</p>
        </div>
        <table className="mt-4 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="pb-2 font-normal">Məhsul</th>
              <th className="pb-2 text-center font-normal">Satılıb</th>
              <th className="hidden pb-2 text-right font-normal sm:table-cell">Qiymət</th>
              <th className="pb-2 text-right font-normal">Məbləğ</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.name} className="border-b border-line last:border-0">
                <th scope="row" className="py-3 pr-2 font-medium">{row.name}</th>
                <td className="py-3">
                  <div className="mx-auto flex w-fit items-center rounded-lg border border-line">
                    <button
                      type="button"
                      onClick={() => change(index, row.sold - 1)}
                      disabled={row.sold === 0}
                      aria-label={`${row.name}: bir ədəd azalt`}
                      className={cx("grid h-9 w-8 place-items-center text-muted hover:text-brand disabled:opacity-30", focusRing)}
                    >
                      <Minus size={14} />
                    </button>
                    <input
                      inputMode="numeric"
                      aria-label={`${row.name}: satılan say`}
                      value={row.sold}
                      onChange={(event) => change(index, Number(event.target.value.replace(/\D/g, "")))}
                      className="h-9 w-10 bg-transparent text-center font-medium tabular-nums outline-none focus:bg-brand-50"
                    />
                    <button
                      type="button"
                      onClick={() => change(index, row.sold + 1)}
                      disabled={row.left === 0}
                      aria-label={`${row.name}: bir ədəd artır`}
                      className={cx("grid h-9 w-8 place-items-center text-muted hover:text-brand disabled:opacity-30", focusRing)}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </td>
                <td className="hidden py-3 text-right tabular-nums text-muted sm:table-cell">{azn(row.price)}</td>
                <td className="whitespace-nowrap py-3 text-right font-medium tabular-nums">{azn(row.price * row.sold)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col justify-between gap-6 bg-navy p-5 text-white sm:p-7" aria-live="polite">
        <div>
          <div className="text-sm text-slate-300">Satışdan hesablanan ƏDV (18%)</div>
          <div className="mt-1 font-display text-[40px] font-bold leading-none tabular-nums sm:text-[48px]">{azn(vat)}</div>
          <p className="mt-4 text-[15px] leading-relaxed text-slate-200">
            Satış {azn(net)}. Bəyannamə və ödəniş üçün son gün <Deadline>20 aprel</Deadline>
          </p>
        </div>
        <div className="border-t border-white/15 pt-4 text-[15px] leading-relaxed">
          {low.length ? (
            low.map((row) => (
              <p key={row.name}>
                <span className="font-medium">{row.name}:</span>{" "}
                <span className="text-slate-200">
                  {row.left === 0 ? "bitib" : `${row.left} ədəd qalıb`}, minimum {row.min}. Sifariş vaxtıdır.
                </span>
              </p>
            ))
          ) : (
            <p className="text-slate-200">Anbarda bütün məhsullar minimumdan çoxdur.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------- One month ----------------

const MONTH = [
  { day: 2, title: "Satış faylını yükləyin", text: "Excel və ya CSV. Sütunları sistem tanıyır, uyğun gəlməyəni özünüz seçirsiniz." },
  { day: 8, title: "Müqavilə və qaimə hazırlayın", text: "Müqavilə şablondan yaranır, PDF kimi yüklənir. Qaimə üçün XML faylı da hazır olur." },
  { day: 15, title: "Əməkhaqqı ödənişləri", text: "Gəlir vergisi və sığorta haqları hesablanmış olur. 7 gün və 1 gün qalmış xatırladırıq.", deadline: true },
  { day: 20, title: "ƏDV bəyannaməsi", text: "Martın məbləği satışlarınızdan yığılıb. Siz yoxlayıb təqdim edirsiniz.", deadline: true },
];

/** April: 30 days, the 1st is a Thursday. */
function Calendar() {
  return (
    <div className="w-full max-w-[460px]" aria-hidden="true">
      <div className="font-display text-2xl font-bold">Aprel</div>
      <div className="mt-4 grid grid-cols-7 gap-y-1 text-center text-sm text-muted">
        {["B.e", "Ç.a", "Ç", "C.a", "C", "Ş", "B"].map((day) => <div key={day} className="pb-2">{day}</div>)}
        {Array.from({ length: 33 }, (_, index) => {
          const day = index - 2;
          const event = MONTH.find((item) => item.day === day);
          return (
            <div key={index} className="grid h-11 place-items-center sm:h-12">
              {day > 0 && (
                <span
                  className={cx(
                    "grid h-10 w-10 place-items-center tabular-nums",
                    !event && "text-ink",
                    event && "rounded-lg font-semibold",
                    event && (event.deadline ? "bg-[#FFD84D] text-ink" : "bg-brand text-white"),
                  )}
                >
                  {day}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- Content ----------------

const FEATURES = [
  { title: "Vergi", text: "ƏDV, sadələşdirilmiş vergi, mənfəət vergisi və əməkhaqqı. Aylar üzrə hesablama, son tarixlər və xatırlatmalar." },
  { title: "Sənədlər", text: "Müqavilə şablonları, qaimələr və kontragent siyahısı. VÖEN formatı yazılan kimi yoxlanılır." },
  { title: "Anbar", text: "Məhsul kataloqu, qalıqlar və minimum stok. Azalan məhsul ayrıca görünür." },
  { title: "Analitika", text: "Satış, xərc və mənfəət aylar üzrə. Aylıq hesabatı PDF kimi yükləyirsiniz." },
  { title: "Bazar trendləri", text: "Satışlarınız axtarış trendləri ilə müqayisə olunur, stok və qiymət üçün tövsiyə çıxır." },
  { title: "Komanda", text: "Mühasib məlumat əlavə edir, izləyici yalnız baxır. Abunəliyi və komandanı sahib idarə edir." },
];

const QUESTIONS = [
  { q: "Məlumatlarımı başqa şirkətlər görə bilər?", a: "Xeyr. Hər şirkətin məlumatı ayrıdır. Onu yalnız sizin komandaya əlavə etdiyiniz adamlar görür." },
  { q: "Hansı faylları yükləyə bilərəm?", a: "Excel (.xlsx, .xls) və CSV. Satış, məhsul, xərc və kontragent siyahılarını yükləmək olar. Hər biri üçün nümunə fayl var." },
  { q: "Sistem bəyannaməni mənim yerimə təqdim edir?", a: "Xeyr. BizVision məbləği və son tarixi hazırlayır, təqdimatı siz və ya mühasibiniz edir. ƏDV hesablaması satışdan yaranan ƏDV-ni göstərir, alışların əvəzləşdirilməsini mühasib aparır." },
  { q: "1C və ya başqa proqramla işləyir?", a: "Bəli, API açarı ilə satış və məhsul məlumatını avtomatik ötürmək olar. Qoşulma qaydası kabinetdə, İnteqrasiyalar bölməsindədir." },
  { q: "AI köməkçinin cavabına güvənmək olar?", a: "Cavabın yanında istifadə olunan mənbələr göstərilir ki, yoxlaya biləsiniz. Vergi və hüquq məsələlərində son qərardan əvvəl mütəxəssislə məsləhətləşin." },
];

interface Plan {
  id: string;
  name: string;
  priceAzn: number;
  features: string[];
}

function Pricing() {
  const plans = useApi<{ plans: Plan[] }>("/billing/plans", { fresh: false }).data?.plans ?? [];
  if (!plans.length) return null;
  return (
    <section id="qiymetler" className="scroll-mt-6 bg-white py-20 sm:py-28">
      <div className={wrap}>
        <h2 className={heading}>Qiymətlər</h2>
        <p className="mt-4 max-w-xl text-lg text-muted">Qeydiyyat pulsuzdur və kart tələb etmir. Tarifi kabinetdə seçirsiniz.</p>
        <div className="mt-10 grid border-y border-line md:grid-cols-3 md:divide-x md:divide-line">
          {plans.map((plan) => (
            <div key={plan.id} className="border-b border-line py-8 last:border-b-0 md:border-b-0 md:px-8 md:first:pl-0 md:last:pr-0">
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              <p className="mt-2 flex items-baseline gap-2">
                <span className="font-display text-[40px] font-bold leading-none tabular-nums">{azn(plan.priceAzn).replace(/\.00$/, "")}</span>
                <span className="text-muted">ayda</span>
              </p>
              <ul className="mt-6 space-y-2.5 text-[15px]">
                {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <main className="bg-white text-ink">
      <title>BizVision AI: vergi, qaimə, satış və anbar bir yerdə</title>

      <div className="relative bg-brand text-white">
        <header className={cx(wrap, "flex items-center justify-between gap-4 py-5")}>
          <div className="[&_.bg-brand]:bg-navy"><Logo /></div>
          <nav className="flex items-center gap-1 text-[15px] sm:gap-2" aria-label="Əsas">
            <a href="#imkanlar" className={cx("hidden rounded-lg px-3 py-2 hover:bg-white/10 md:block", focusRing)}>İmkanlar</a>
            <a href="#suallar" className={cx("hidden rounded-lg px-3 py-2 hover:bg-white/10 md:block", focusRing)}>Suallar</a>
            <Link to="/login" className={cx("whitespace-nowrap rounded-lg bg-navy px-4 py-2.5 font-medium hover:bg-navy-soft", focusRing)}>Daxil ol</Link>
          </nav>
        </header>

        <div className={cx(wrap, "pb-40 pt-12 sm:pb-44 sm:pt-20")}>
          <h1 className="max-w-[15ch] font-display text-[42px] font-bold leading-[1.02] tracking-[-0.03em] sm:max-w-[17ch] sm:text-[64px] lg:text-[76px]">
            Satışı yükləyin, vergini sistem hesablasın
          </h1>
          <p className="mt-6 max-w-[54ch] text-lg leading-relaxed sm:text-xl">
            BizVision Azərbaycanda işləyən kiçik və orta bizneslər üçündür. Vergi, qaimə, müqavilə və anbar bir kabinetdə, sual yarananda AI köməkçi yanınızda.
          </p>
          <Link
            to={REGISTER}
            className={cx("mt-9 inline-flex h-14 items-center rounded-xl bg-white px-7 text-[17px] font-semibold text-ink hover:bg-brand-50", focusRing)}
          >
            Pulsuz qeydiyyatdan keçin
          </Link>
        </div>
      </div>

      <div className={cx(wrap, "relative -mt-28")}><SalesSheet /></div>

      <section className="py-20 sm:py-28">
        <div className={wrap}>
          <h2 className={cx(heading, "max-w-[18ch]")}>Bir ayınız belə keçir</h2>
          <p className="mt-4 max-w-xl text-lg text-muted">
            ƏDV ödəyicisi olan şirkət üçün nümunə. <Deadline>Sarı günlər</Deadline> vergi üçün son tarixlərdir. İstirahət gününə düşəndə sistem onu növbəti iş gününə keçirir.
          </p>
          <div className="mt-12 grid gap-12 lg:grid-cols-[460px_1fr] lg:gap-20">
            <Calendar />
            <ol className="space-y-7">
              {MONTH.map((item) => (
                <li key={item.day} className="grid grid-cols-[56px_1fr] gap-x-4">
                  <span className={cx("font-display text-[34px] font-bold leading-none tabular-nums", !item.deadline && "text-brand")}>
                    {item.deadline ? <Deadline>{item.day}</Deadline> : item.day}
                  </span>
                  <div>
                    <h3 className="text-lg font-semibold">{item.title}</h3>
                    <p className="mt-1 max-w-[52ch] leading-relaxed text-muted">{item.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="bg-navy py-20 text-white sm:py-28">
        <div className={cx(wrap, "grid items-center gap-12 lg:grid-cols-2 lg:gap-20")}>
          <div>
            <h2 className={heading}>Sualı adi sözlə verin</h2>
            <p className="mt-5 max-w-[48ch] text-lg leading-relaxed text-slate-300">
              AI köməkçi öz satışlarınıza və sistemdəki vergi məlumatlarına baxıb cavab verir. Mənbəni də göstərir ki, mühasibiniz yoxlaya bilsin.
            </p>
          </div>
          <figure>
            <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-brand px-5 py-3.5">Martın ƏDV-sini nə vaxta qədər ödəməliyəm?</div>
            <div className="mt-4 max-w-[92%] rounded-2xl rounded-bl-sm bg-white px-5 py-4 text-ink">
              <p className="leading-relaxed">
                Bəyannaməni və ödənişi <Deadline>20 aprelədək</Deadline> etməlisiniz. Mart satışlarınız üzrə hesablanan ƏDV ₼ 617.40-dır. Alışlardan əvəzləşdiriləcək məbləği mühasibinizlə dəqiqləşdirin.
              </p>
              <p className="mt-3 border-t border-line pt-3 text-sm text-muted">Mənbə: Vergi Məcəlləsi, maddə 173.1 və 177-178</p>
            </div>
            <figcaption className="mt-4 text-sm text-slate-400">Nümunə söhbət</figcaption>
          </figure>
        </div>
      </section>

      <section id="imkanlar" className="scroll-mt-6 bg-surface py-20 sm:py-28">
        <div className={wrap}>
          <h2 className={heading}>Kabinetdə nələr var</h2>
          <dl className="mt-10 grid gap-x-20 md:grid-cols-2">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="border-t border-[#D5D9E8] py-6">
                <dt className="font-display text-[22px] font-bold">{feature.title}</dt>
                <dd className="mt-2 max-w-[52ch] leading-relaxed text-muted">{feature.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <Pricing />

      <section id="suallar" className="scroll-mt-6 border-t border-line py-20 sm:py-28">
        <div className={cx(wrap, "grid gap-10 lg:grid-cols-[1fr_1.7fr] lg:gap-20")}>
          <h2 className={heading}>Tez-tez verilən suallar</h2>
          <div className="divide-y divide-line border-y border-line">
            {QUESTIONS.map((item) => (
              <details key={item.q} className="group">
                <summary className={cx("flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-lg font-medium [&::-webkit-details-marker]:hidden", focusRing)}>
                  {item.q}
                  <Plus size={20} className="shrink-0 text-brand transition-transform group-open:rotate-45 motion-reduce:transition-none" />
                </summary>
                <p className="max-w-[62ch] pb-6 leading-relaxed text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-navy text-white">
        <div className={cx(wrap, "py-16 sm:py-20")}>
          <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <p className={cx(heading, "max-w-[18ch]")}>İlk satış faylınızı bu gün yükləyin</p>
            <Link to={REGISTER} className={cx("inline-flex h-14 shrink-0 items-center rounded-xl bg-brand px-7 text-[17px] font-semibold hover:bg-[#3752d8]", focusRing)}>
              Pulsuz qeydiyyatdan keçin
            </Link>
          </div>
          <div className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-white/15 pt-6 text-sm text-slate-300">
            <Logo size={28} />
            <span>© 2026 BizVision AI</span>
          </div>
        </div>
      </footer>
    </main>
  );
}
