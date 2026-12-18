import { useState } from "react";
import { Button, Card } from "../components/ui";
import { ErrorNote, Input, Select } from "../components/ui/State";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/useApi";

/** Creates a company for a signed-in user, or an additional one from Settings. */
export function CompanyForm() {
  const { createOrg } = useAuth();
  const modes = useApi<{ modes: { value: string; label: string }[] }>("/tax/modes", { fresh: false });
  const [form, setForm] = useState({ companyName: "", voen: "", taxMode: "vat", sector: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createOrg(form);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Şirkət yaradılmadı");
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {error && <ErrorNote message={error} />}
      <Input label="Şirkətin adı" value={form.companyName} onChange={(v) => setForm({ ...form, companyName: v })} required />
      <Input label="VÖEN" value={form.voen} onChange={(v) => setForm({ ...form, voen: v.replace(/\D/g, "").slice(0, 10) })} hint="10 rəqəm" required />
      <Select label="Vergi rejimi" value={form.taxMode} onChange={(v) => setForm({ ...form, taxMode: v })} options={modes.data?.modes ?? []} />
      <Input label="Fəaliyyət sahəsi" value={form.sector} onChange={(v) => setForm({ ...form, sector: v })} />
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Yaradılır..." : "Şirkəti yarat"}
      </Button>
    </form>
  );
}

/** Shown when the signed-in person no longer belongs to any company. */
export default function OrgSetup() {
  const { user, logout } = useAuth();
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-4">
      <Card>
        <h1 className="text-2xl font-semibold">Şirkətinizi əlavə edin</h1>
        <p className="mb-5 mt-2 text-sm text-muted">{user?.email} hesabı hazırda heç bir şirkətə qoşulmayıb.</p>
        <CompanyForm />
        <button onClick={() => void logout()} className="mt-4 w-full text-center text-sm text-muted hover:text-ink">
          Çıxış et
        </button>
      </Card>
    </div>
  );
}
