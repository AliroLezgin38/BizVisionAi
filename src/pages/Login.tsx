import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Logo } from "../components/layout/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { WaveVideo } from "../components/WaveVideo";
import { useAuth } from "../lib/auth";
import { ErrorNote, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { useApi } from "../lib/useApi";
import { useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

const inputClass = "h-12 w-full rounded-lg border border-line bg-surface px-4 text-sm outline-none focus:border-accent";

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
    <div className="flex min-h-screen min-h-dvh bg-canvas">
      <section className="relative hidden w-[46%] flex-col justify-between overflow-hidden border-r border-line p-10 lg:flex xl:p-12">
        <WaveVideo className="absolute inset-0 h-full w-full object-cover" />
        <Link to="/" aria-label="Ana səhifə" className="relative w-fit"><Logo /></Link>
        <div className="relative">
          <h2 className="max-w-[14ch] text-[40px] font-medium leading-[1.08] tracking-[-0.045em] xl:text-[48px]">Rəqəmləri anlayın, inamla böyüyün.</h2>
          <p className="mt-4 max-w-[46ch] leading-relaxed text-muted">
            Vergi, müqavilə, qaimə və satış analitikası Azərbaycan qanunvericiliyinə uyğun bir platformada.
          </p>
        </div>
      </section>

      <section className="relative flex flex-1 flex-col px-6 py-8 sm:px-12 lg:px-16">
        <ThemeToggle className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-lg text-muted hover:bg-surface hover:text-ink sm:right-8 sm:top-8" />
        <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-center py-8">
          <Link to="/" aria-label="Ana səhifə" className="mb-10 w-fit lg:hidden"><Logo /></Link>
          <h1 className="text-[30px] font-medium leading-tight tracking-[-0.04em] sm:text-[36px]">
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
                  <button type="button" onClick={() => changeMode("forgot")} className="font-normal text-accent">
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
              className="metal flex h-12 w-full items-center justify-center gap-2 rounded-lg font-medium disabled:opacity-60"
            >
              {busy ? "Gözləyin..." : { login: "Daxil ol", register: "Hesab yarat", forgot: "Keçid göndər" }[mode]} <ArrowRight size={18} />
            </button>
            {mode === "login" && reference.data?.demo && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit(undefined, true)}
                className="glass h-12 w-full rounded-lg text-sm font-medium disabled:opacity-60"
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
              className="font-semibold text-accent"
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
