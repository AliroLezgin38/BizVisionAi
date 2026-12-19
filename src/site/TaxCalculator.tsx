import { useId, useState, type CSSProperties } from "react";
import { azn } from "../lib/format";
import { cx } from "../lib/utils";

type Mode = "vat" | "simplified" | "catering" | "profit";

/** Same rates and dates as the tax engine (server/src/modules/tax/engine.ts). */
const MODES: { id: Mode; label: string; rate: number; months: number; result: string; due: string; law: string }[] = [
  { id: "vat", label: "ƏDV", rate: 18, months: 1, result: "Bir ayın ƏDV-si", due: "Növbəti ayın 20-dək", law: "Vergi Məcəlləsi, maddə 173.1, 177-178" },
  { id: "simplified", label: "Sadələşdirilmiş", rate: 2, months: 3, result: "Bir rübün vergisi", due: "Rübdən sonrakı ayın 20-dək", law: "Vergi Məcəlləsi, maddə 218.1.1, 220.1" },
  { id: "catering", label: "İaşə", rate: 8, months: 3, result: "Bir rübün vergisi", due: "Rübdən sonrakı ayın 20-dək", law: "Vergi Məcəlləsi, maddə 218.1.2, 220.1-1" },
  { id: "profit", label: "Mənfəət vergisi", rate: 20, months: 3, result: "Bir rübün avansı", due: "Rübdən sonrakı ayın 15-dək", law: "Vergi Məcəlləsi, maddə 105.1, 151" },
];
const SLIDER_MAX = 100_000;
const VAT_LIMIT = 200_000;

function Amount({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const id = useId();
  const position = Math.min(value, SLIDER_MAX);
  return (
    <div className="amount">
      <label htmlFor={id}>{label}</label>
      <div className="amount-input">
        <span aria-hidden="true">₼</span>
        <input
          id={id}
          inputMode="numeric"
          value={value.toLocaleString("en-US")}
          onChange={(event) => onChange(Math.min(9_999_999, Number(event.target.value.replace(/\D/g, ""))))}
        />
      </div>
      <input
        type="range"
        min={0}
        max={SLIDER_MAX}
        step={500}
        value={position}
        aria-label={`${label}, sürgü`}
        style={{ "--fill": `${(position / SLIDER_MAX) * 100}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function TaxCalculator() {
  const [id, setId] = useState<Mode>("vat");
  const [sales, setSales] = useState(24_000);
  const [costs, setCosts] = useState(15_000);
  const mode = MODES.find((item) => item.id === id) ?? MODES[0];
  const base = mode.id === "profit" ? Math.max(0, sales - costs) : sales;
  const monthly = base * mode.rate; // whole manats × percent = qəpik
  const yearlySales = sales * 12;
  const overLimit = (mode.id === "simplified" || mode.id === "profit") && yearlySales > VAT_LIMIT;

  return (
    <section id="kalkulyator" className="sec" tabIndex={-1}>
      <h2 className="sec-title">Öz rəqəminizlə yoxlayın</h2>
      <p className="sec-intro">Vergi rejimini və aylıq satışınızı seçin. Kabinetdə bu hesab yüklədiyiniz satışlardan özü çıxır.</p>
      <div className="calc">
        <div className="calc-form">
          <fieldset>
            <legend>Vergi rejimi</legend>
            <div className="modes">
              {MODES.map((item) => (
                <label key={item.id} className={cx("mode", item.id === id && "mode--on")}>
                  <input type="radio" name="tax-mode" value={item.id} checked={item.id === id} onChange={() => setId(item.id)} />
                  {item.label} <span>{item.rate}%</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Amount label={mode.id === "vat" ? "Aylıq satış, ƏDV-siz" : "Aylıq satış"} value={sales} onChange={setSales} />
          {mode.id === "profit" && <Amount label="Aylıq xərc" value={costs} onChange={setCosts} />}
        </div>
        <div className="calc-result" aria-live="polite">
          <p>{mode.result}</p>
          <p className="calc-sum">{azn(monthly * mode.months)}</p>
          <dl>
            <div>
              <dt>Ödəniş</dt>
              <dd><mark className="deadline">{mode.due}</mark></dd>
            </div>
            <div>
              <dt>İl üzrə</dt>
              <dd>{azn(monthly * 12)}</dd>
            </div>
            <div>
              <dt>Əsas</dt>
              <dd>{mode.law}</dd>
            </div>
          </dl>
          {overLimit && (
            <p className="calc-note">
              İllik satış {azn(yearlySales * 100)} olur. Ardıcıl 12 ayda 200,000 AZN-dən çox satışda ƏDV qeydiyyatı tələb olunur.
            </p>
          )}
        </div>
      </div>
      <p className="calc-small">
        Təxmini hesabdır. Alışların ƏDV əvəzləşdirilməsi, güzəştlər və əməkhaqqı ödənişləri daxil deyil. Qərardan əvvəl mühasibinizlə dəqiqləşdirin.
      </p>
    </section>
  );
}
