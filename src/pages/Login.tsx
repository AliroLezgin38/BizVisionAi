import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, Sparkles } from "lucide-react";
import { LineArea } from "../components/charts";
import { useAuth } from "../lib/auth";
import { ErrorNote, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { useApi } from "../lib/useApi";
import { refList, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";
import type { LandingHero } from "../lib/reference";

const inputClass = "h-12 w-full rounded-xl border border-line px-4 text-sm outline-none focus:border-brand";

export default function Login() {
  const { login, register } = useAuth();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<"login" | "register" | "forgot">(params.get("mode") === "register" ? "register" : "login");
  const [notice, setNotice] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [voen, setVoen] = useState("");
  const [taxMode, setTaxMode] = useState("vat");
  const reference = useReference();
  const hero = refList<LandingHero>(reference.data?.groups, "landing_hero")[0] ?? null;
  const taxModes = useApi<{ modes: { value: string; label: string }[] }>("/tax/modes", { fresh: false }).data?.modes ?? [];
  const [sector, setSector] = useState("");
  const [consent, setConsent] = useState(false);

  function changeMode(next: "login" | "register" | "forgot") {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  async function submit(event?: React.FormEvent, demo = false) {
    event?.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (demo) {
        await login("demo@bizvision.az", "Demo1234");
      } else if (mode === "login") {
        await login(email.trim(), password);
      } else if (mode === "forgot") {
        await api.post("/auth/forgot", { email: email.trim() });
        setNotice("Bu e-poçt ilə hesab varsa, bərpa keçidi göndərildi. Spam qovluğunu da yoxlayın.");
      } else {
        await register({
          email: email.trim(),
          password,
          fullName,
          phone,
          companyName,
          voen,
          taxMode,
          sector,
          consent,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Xəta baş verdi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-white">
      <section className="hidden w-[42%] flex-col justify-between bg-navy p-12 lg:flex xl:p-14">
        <Link to="/" aria-label="Ana səhifə" className="flex w-fit items-center gap-3">
          <div className="grid h-[34px] w-[34px] place-items-center rounded-lg bg-brand">
            <span className="flex items-end gap-[3px]">
              <i className="h-2.5 w-[3px] rounded bg-white" />
              <i className="h-4 w-[3px] rounded bg-white" />
              <i className="h-3 w-[3px] rounded bg-white" />
            </span>
          </div>
          <span className="text-[26px] font-semibold text-white">BizVision</span>
          <span className="rounded-md bg-navy-soft px-2 py-1 text-xs text-indigo-200">AI</span>
        </Link>

        <div>
          <span className="inline-block rounded-md bg-navy-soft px-3 py-1.5 text-xs font-medium tracking-wide text-indigo-200">
            KOB-LAR ÜÇÜN MALİYYƏ VƏ SATIŞ PLATFORMASI
          </span>
          <h2 className="mt-6 text-[42px] font-semibold leading-[1.15] tracking-tight text-white xl:text-[50px]">
            Rəqəmləri anlayın.
            <br />
            İnamla böyüyün.
          </h2>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-slate-400">
            Vergi, müqavilə, qaimə və satış analitikası — Azərbaycan qanunvericiliyinə uyğun, bir platformada.
          </p>
        </div>

        <div>
          <div className="mb-8 rounded-3xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">{hero?.title ?? "Biznesiniz bir baxışda"}</div>
                <div className="mt-1 text-sm text-muted">{hero?.subtitle ?? "Son 6 ay"}</div>
              </div>
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-muted">nümunə</span>
            </div>
            <div className="mt-4 flex items-baseline gap-3">
              <span className="text-4xl font-semibold">₼ satış</span>
              <span className="text-sm text-muted">və vergi ehtiyatı</span>
            </div>
            {hero && (
              <LineArea
                className="mt-4"
                series={hero.series}
                min={Math.min(...hero.series) - 6}
                max={Math.max(...hero.series) + 1}
                ticks={["", "", ""]}
                labels={hero.labels}
              />
            )}
            <div className="mt-5 flex items-start gap-3">
              <Sparkles size={22} className="mt-0.5 text-ai-text" />
              <div>
                <div className="text-sm font-medium">AI trend mühərriki</div>
                <div className="text-sm text-muted">Daxili satış və bazar siqnalları ilə stok, qiymət tövsiyəsi.</div>
              </div>
            </div>
          </div>
          <div className="flex gap-3 text-sm text-slate-400">
            <span>Azərbaycan biznesləri üçün</span>
            <span>•</span>
            <span>AZN dəstəyi</span>
          </div>
        </div>
      </section>

      <section className="flex flex-1 flex-col px-6 py-8 sm:px-12 lg:px-16">
        <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-center py-8">
          <Link to="/" className="w-fit rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-medium tracking-wide text-brand">
            Ana səhifə
          </Link>
          <h1 className="mt-5 text-[30px] font-semibold leading-tight tracking-tight sm:text-[36px]">
            {{ login: "Kabinetə daxil olun", register: "Biznesinizi qeydiyyatdan keçirin", forgot: "Şifrəni bərpa edin" }[mode]}
          </h1>
          <p className="mt-3 text-sm text-muted">
            {
              {
                login: "Satış, vergi, müqavilə və anbar məlumatlarınız bir yerdə.",
                register: "Qeydiyyatdan sonra satış fayllarınızı yükləyin — qalan hesablamaları sistem aparır.",
                forgot: "Qeydiyyatdan keçdiyiniz e-poçtu yazın, yeni şifrə üçün keçid göndərək.",
              }[mode]
            }
          </p>

          <form className="mt-7 space-y-4" onSubmit={(event) => void submit(event)}>
            {error && <ErrorNote message={error} />}
            {notice && <Notice tone="success">{notice}</Notice>}
            <ReferenceNotice error={reference.error} />

            <label className="block">
              <span className="mb-2 block text-sm font-medium">E-poçt ünvanı</span>
              <input className={inputClass} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>

            {mode !== "forgot" && <label className="block">
              <span className="mb-2 flex justify-between text-sm font-medium">
                Şifrə
                {mode === "login" && reference.data?.passwordReset && (
                  <button type="button" onClick={() => changeMode("forgot")} className="font-normal text-brand">
                    Şifrəni unutmusunuz?
                  </button>
                )}
              </span>
              <div className="relative">
                <input
                  className={`${inputClass} pr-12`}
                  type={show ? "text" : "password"}
                  required
                  minLength={mode === "register" ? 8 : undefined}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShow(!show)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-muted"
                  aria-label="Şifrəni göstər"
                >
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {mode === "register" && <span className="mt-1 block text-xs text-muted">Ən azı 8 simvol, hərf və rəqəm birlikdə</span>}
            </label>}

            {mode === "register" && (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium">Ad, soyad</span>
                    <input className={inputClass} required value={fullName} onChange={(e) => setFullName(e.target.value)} />
                  </label>
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium">Telefon</span>
                    <input className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium">Şirkətin adı</span>
                  <input className={inputClass} required value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium">VÖEN</span>
                    <input
                      className={inputClass}
                      required
                      inputMode="numeric"
                      pattern="[0-9]{10}"
                      title="10 rəqəm"
                      value={voen}
                      onChange={(e) => setVoen(e.target.value.replace(/\D/g, "").slice(0, 10))}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-2 block text-sm font-medium">Vergi rejimi</span>
                    <select className={inputClass} value={taxMode} onChange={(e) => setTaxMode(e.target.value)}>
                      {taxModes.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium">Fəaliyyət sahəsi</span>
                  <input className={inputClass} value={sector} onChange={(e) => setSector(e.target.value)} placeholder="Pərakəndə satış" />
                </label>
                <label className="flex items-start gap-3 text-sm text-muted">
                  <input
                    type="checkbox"
                    required
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-1 h-4 w-4 accent-brand"
                  />
                  <span>
                    Fərdi məlumatların “Fərdi məlumatlar haqqında” qanuna (998-IIIQ) uyğun işlənməsinə razılıq verirəm.
                  </span>
                </label>
              </>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand font-medium text-white hover:bg-[#3752d8] disabled:opacity-60"
            >
              {busy ? "Gözləyin..." : { login: "Daxil ol", register: "Hesab yarat", forgot: "Keçid göndər" }[mode]} <ArrowRight size={18} />
            </button>
            {mode === "login" && reference.data?.demo && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit(undefined, true)}
                className="h-12 w-full rounded-xl border border-line text-sm font-medium hover:bg-surface disabled:opacity-60"
              >
                Demo hesabla bax
              </button>
            )}
          </form>

          <p className="mt-7 text-center text-sm text-muted">
            {mode === "login" ? "Hələ hesabınız yoxdur? " : "Artıq hesabınız var? "}
            <button
              type="button"
              onClick={() => changeMode(mode === "login" ? "register" : "login")}
              className="font-semibold text-brand"
            >
              {mode === "login" ? "Pulsuz qeydiyyat" : "Daxil ol"}
            </button>
          </p>
        </div>
        <div className="text-sm text-muted">© 2026 BizVision AI</div>
      </section>
    </div>
  );
}
