import { useState } from "react";
import { Check, ShieldAlert } from "lucide-react";
import { Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Loading, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { useAsync } from "../lib/format";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Rule {
  id: string;
  code: string;
  name: string;
  version: number;
  status: string;
  legal_ref: string;
}

interface Template {
  id: string;
  code: string;
  name: string;
  version: number;
  status: string;
  legal_ref: string;
}

interface Overview {
  organizations: number;
  users: number;
  invoices: number;
  rules: Rule[];
  templates: Template[];
}

export default function Admin() {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const overview = useAsync(() => api.get<Overview>("/admin/overview"), []);
  const pending = useAsync(() => api.get<{ rules: Rule[]; templates: Template[] }>("/admin/pending"), []);
  const reference = useReference();
  const templateStatuses = refOptions(reference.data?.groups, "template_statuses");
  const statusLabel = refLabels(templateStatuses);
  const statusTone = refTones(templateStatuses);

  async function approve(kind: "rule" | "template", id: string) {
    setError(null);
    try {
      await api.post(kind === "rule" ? `/tax/rules/${id}/approve` : `/contracts/templates/${id}/approve`);
      setNotice("Təsdiqləndi.");
      overview.reload();
      pending.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Təsdiqlənmədi");
    }
  }

  if (overview.loading) return <Loading />;

  return (
    <>
      <PageHeader
        title="Platforma idarəetməsi"
        subtitle="Vergi qaydaları və müqavilə şablonları yalnız ekspert təsdiqindən sonra istifadəyə verilir."
        actions={<Badge tone="blue">Yalnız platforma admini</Badge>}
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />
      {notice && <Notice tone="success">{notice}</Notice>}

      {overview.error ? (
        <Card>
          <div className="flex items-start gap-3">
            <ShieldAlert size={22} className="mt-0.5 text-amber-600" />
            <div>
              <h2 className="font-semibold">Giriş icazəsi yoxdur</h2>
              <p className="mt-1 text-sm text-muted">{overview.error}</p>
            </div>
          </div>
        </Card>
      ) : (
        overview.data && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <StatCard label="Təşkilat" value={String(overview.data.organizations)} note="sistemdə qeydiyyatda" />
              <StatCard label="İstifadəçi" value={String(overview.data.users)} note="bütün hesablar" />
              <StatCard label="Qaimə" value={String(overview.data.invoices)} note="bütün təşkilatlar üzrə" />
            </div>

            <Card>
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold">Təsdiq gözləyən</h2>
                <Badge tone="amber">
                  {(pending.data?.rules.length ?? 0) + (pending.data?.templates.length ?? 0)} element
                </Badge>
              </div>
              <div className="mt-4 space-y-4">
                {pending.data?.rules.length ? (
                  <div>
                    <h3 className="mb-2 text-sm font-medium">Vergi qaydaları</h3>
                    <Table head={["Kod", "Ad", "Versiya", "Hüquqi əsas", ""]}>
                      {pending.data.rules.map((rule) => (
                        <tr key={rule.id}>
                          <td className="font-mono text-xs">{rule.code}</td>
                          <td>{rule.name}</td>
                          <td>v{rule.version}</td>
                          <td className="text-muted">{rule.legal_ref}</td>
                          <td>
                            <Button className="h-8 px-3 text-xs flex items-center gap-1" onClick={() => void approve("rule", rule.id)}>
                              <Check size={13} /> Təsdiqlə
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                ) : null}

                {pending.data?.templates.length ? (
                  <div>
                    <h3 className="mb-2 text-sm font-medium">Müqavilə şablonları</h3>
                    <Table head={["Kod", "Ad", "Versiya", "Hüquqi əsas", ""]}>
                      {pending.data.templates.map((template) => (
                        <tr key={template.id}>
                          <td className="font-mono text-xs">{template.code}</td>
                          <td>{template.name}</td>
                          <td>v{template.version}</td>
                          <td className="text-muted">{template.legal_ref}</td>
                          <td>
                            <Button className="h-8 px-3 text-xs flex items-center gap-1" onClick={() => void approve("template", template.id)}>
                              <Check size={13} /> Təsdiqlə
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </Table>
                  </div>
                ) : null}

                {!pending.data?.rules.length && !pending.data?.templates.length && (
                  <Empty title="Təsdiq gözləyən yoxdur" text="Yeni qayda və şablonlar burada görünəcək." />
                )}
              </div>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <Card>
                <h2 className="text-xl font-semibold">Vergi qaydaları</h2>
                <div className="mt-4">
                  <Table head={["Kod", "Ad", "Versiya", "Status"]}>
                    {overview.data.rules.map((rule) => (
                      <tr key={rule.id}>
                        <td className="font-mono text-xs">{rule.code}</td>
                        <td>{rule.name}</td>
                        <td>v{rule.version}</td>
                        <td>
                          <Badge tone={(statusTone[rule.status] as Tone) ?? "gray"}>{statusLabel[rule.status] ?? rule.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </Table>
                </div>
              </Card>

              <Card>
                <h2 className="text-xl font-semibold">Müqavilə şablonları</h2>
                <div className="mt-4">
                  <Table head={["Kod", "Ad", "Versiya", "Status"]}>
                    {overview.data.templates.map((template) => (
                      <tr key={template.id}>
                        <td className="font-mono text-xs">{template.code}</td>
                        <td>{template.name}</td>
                        <td>v{template.version}</td>
                        <td>
                          <Badge tone={(statusTone[template.status] as Tone) ?? "gray"}>{statusLabel[template.status] ?? template.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </Table>
                </div>
              </Card>
            </div>
          </>
        )
      )}
    </>
  );
}
