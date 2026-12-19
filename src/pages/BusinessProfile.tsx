import { useEffect, useState } from "react";
import { useApi } from "../lib/useApi";
import { Card, PageHeader, Badge, Button } from "../components/ui";
import { ErrorNote, Input, Loading, Notice, Select } from "../components/ui/State";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { fromInput } from "../lib/format";
import { refOptions, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface FormState {
  legalName: string;
  voen: string;
  legalForm: string;
  taxMode: string;
  sector: string;
  address: string;
  email: string;
  phone: string;
  employeesCount: string;
  monthlyPayroll: string;
}

const empty: FormState = {
  legalName: "",
  voen: "",
  legalForm: "MMC",
  taxMode: "vat",
  sector: "",
  address: "",
  email: "",
  phone: "",
  employeesCount: "0",
  monthlyPayroll: "0",
};

export default function BusinessProfile() {
  const { profile, refresh, role } = useAuth();
  const taxModes = useApi<{ modes: { value: string; label: string }[] }>("/tax/modes");
  const taxModeMap = Object.fromEntries((taxModes.data?.modes ?? []).map((m) => [m.value, m.label]));
  const reference = useReference();
  const legalForms = refOptions(reference.data?.groups, "legal_forms");
  const [form, setForm] = useState<FormState>(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!profile) return;
    queueMicrotask(() => setForm({
      legalName: profile.legal_name,
      voen: profile.voen,
      legalForm: profile.legal_form || "MMC",
      taxMode: profile.tax_mode,
      sector: profile.sector ?? "",
      address: profile.address ?? "",
      email: profile.email ?? "",
      phone: profile.phone ?? "",
      employeesCount: String(profile.employees_count ?? 0),
      monthlyPayroll: String((profile.monthly_payroll ?? 0) / 100),
    }));
  }, [profile]);

  if (!profile) return <Loading />;

  const editable = role === "owner" || role === "accountant";

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSaved(false);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await api.put("/profile", {
        legalName: form.legalName,
        voen: form.voen,
        legalForm: form.legalForm,
        taxMode: form.taxMode,
        sector: form.sector,
        address: form.address,
        email: form.email,
        phone: form.phone,
        employeesCount: Number(form.employeesCount) || 0,
        monthlyPayroll: fromInput(form.monthlyPayroll),
      });
      await refresh();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Yadda saxlanmadı");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Biznes profili"
        subtitle="VÖEN, vergi rejimi və işçi sayı bütün hesablamaların əsasını təşkil edir."
        actions={<Badge tone="blue">Vergi rejimi: {taxModeMap[profile.tax_mode] ?? profile.tax_mode}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Card>
          <form className="space-y-4" onSubmit={save}>
            {error && <ErrorNote message={error} />}
            <ReferenceNotice error={reference.error} />
            {saved && <Notice tone="success">Profil yeniləndi.</Notice>}

            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Hüquqi ad" value={form.legalName} onChange={(v) => set("legalName", v)} required />
              <Input
                label="VÖEN"
                value={form.voen}
                onChange={(v) => set("voen", v.replace(/\D/g, "").slice(0, 10))}
                hint="10 rəqəm"
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Hüquqi forma"
                value={form.legalForm}
                onChange={(v) => set("legalForm", v)}
                options={legalForms}
              />
              <Select
                label="Vergi rejimi"
                value={form.taxMode}
                onChange={(v) => set("taxMode", v)}
                options={(taxModes.data?.modes ?? []).map((m) => ({ value: m.value, label: m.label }))}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Fəaliyyət sahəsi" value={form.sector} onChange={(v) => set("sector", v)} />
              <Input label="Telefon" value={form.phone} onChange={(v) => set("phone", v)} />
            </div>

            <Input label="Ünvan" value={form.address} onChange={(v) => set("address", v)} />

            <div className="grid gap-4 sm:grid-cols-3">
              <Input label="E-poçt" type="email" value={form.email} onChange={(v) => set("email", v)} />
              <Input label="İşçi sayı" type="number" min={0} value={form.employeesCount} onChange={(v) => set("employeesCount", v)} />
              <Input
                label="Aylıq əməkhaqqı fondu (AZN)"
                type="number"
                min={0}
                step="0.01"
                value={form.monthlyPayroll}
                onChange={(v) => set("monthlyPayroll", v)}
                hint="Bütün işçilərin brüt cəmi"
              />
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={!editable || saving}>
                {saving ? "Yadda saxlanılır..." : "Yadda saxla"}
              </Button>
            </div>
            {!editable && <Notice tone="warn">Bu rolu olan istifadəçi profili dəyişə bilməz.</Notice>}
          </form>
        </Card>

        <div className="space-y-6">
          <Card>
            <h2 className="text-base font-medium tracking-tight">Vergi rejiminin təsiri</h2>
            <ul className="mt-4 space-y-3 text-sm text-muted">
              <li>
                <span className="font-medium text-ink">ƏDV ödəyicisi:</span> satışa 18% ƏDV, bəyannamə hər ayın 20-dək.
              </li>
              <li>
                <span className="font-medium text-ink">Sadələşdirilmiş:</span> dövriyyədən 2% (iaşə 8%, nağdsız POS iaşə 6%), rüblük.
              </li>
              <li>
                <span className="font-medium text-ink">Mənfəət vergisi:</span> mənfəətdən 20%, illik bəyannamə 31 mart.
              </li>
            </ul>
            <p className="mt-4 text-xs text-muted">
              Dərəcələr Vergi Məcəlləsinə əsaslanır; hər dəyişiklik ekspert təsdiqindən sonra tətbiq olunur.
            </p>
          </Card>

          <Card>
            <h2 className="text-base font-medium tracking-tight">Öhdəliklər</h2>
            <p className="mt-3 text-sm text-muted">
              Əməkhaqqı ödənişləri hər ayın 15-dək, ƏDV 20-dək, sadələşdirilmiş vergi rübdən sonrakı ayın 20-dək ödənilir. Bayram
              gününə düşərsə, son tarix növbəti iş gününə keçir.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
