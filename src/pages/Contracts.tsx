import { useState } from "react";
import { FileDown, FileText } from "lucide-react";
import { Badge, Button, Card, PageHeader, Table } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, Select, TextArea } from "../components/ui/State";
import { api, download } from "../lib/api";
import { azn, formatDate, fromInput, useAsync } from "../lib/format";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import type { Tone } from "../components/ui";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Contract {
  id: string;
  number: string;
  title: string;
  counterparty_name: string;
  amount: number;
  status: string;
  created_at: string;
}

interface Template {
  id: string;
  code: string;
  name: string;
  status: string;
  version: number;
  legal_ref: string;
}

interface Counterparty {
  id: string;
  name: string;
  voen: string;
}

export default function Contracts() {
  const [showForm, setShowForm] = useState(false);
  const [detail, setDetail] = useState<{ id: string; number: string; title: string; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const contracts = useAsync(() => api.get<{ contracts: Contract[]; total: number }>("/contracts?limit=50"), []);
  const templates = useAsync(() => api.get<{ templates: Template[] }>("/contracts/templates"), []);
  const counterparties = useAsync(() => api.get<{ counterparties: Counterparty[] }>("/counterparties?limit=100"), []);
  const reference = useReference();
  const contractStatuses = refOptions(reference.data?.groups, "contract_statuses");
  const templateStatuses = refOptions(reference.data?.groups, "template_statuses");
  const templateStatusLabel = refLabels(templateStatuses);
  const templateStatusTone = refTones(templateStatuses);

  const [form, setForm] = useState({
    templateCode: "sale_goods",
    counterpartyId: "",
    amount: "",
    subject: "",
    paymentTerms: "bank köçürməsi ilə 10 bank günü ərzində",
    term: "30 təqvim günü",
  });

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await api.post<{ id: string; number: string; body: string }>("/contracts", {
        templateCode: form.templateCode,
        counterpartyId: form.counterpartyId || undefined,
        amount: fromInput(form.amount),
        subject: form.subject,
        paymentTerms: form.paymentTerms,
        term: form.term,
      });
      setShowForm(false);
      contracts.reload();
      setDetail({ id: result.id, number: result.number, title: form.templateCode, body: result.body });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Müqavilə yaradılmadı");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(id: string, status: string) {
    await api.patch(`/contracts/${id}`, { status });
    contracts.reload();
  }

  const list = contracts.data?.contracts ?? [];
  const approved = (templates.data?.templates ?? []).filter((item) => item.status === "approved");

  return (
    <>
      <PageHeader
        title="Müqavilələr"
        subtitle="Təsdiqlənmiş şablonlar əsasında Azərbaycan dilində müqavilə hazırlayın, PDF və DOCX yükləyin."
        actions={
          <Button className="h-12" onClick={() => setShowForm(true)}>
            Müqavilə yarat
          </Button>
        }
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />

      <Card>
        <h2 className="text-xl font-semibold">Müqavilələrim</h2>
        <div className="mt-4">
          {contracts.loading ? (
            <Loading />
          ) : list.length ? (
            <Table head={["Nömrə", "Şablon", "Qarşı tərəf", "Məbləğ", "Status", "Tarix", "Fayllar"]}>
              {list.map((row) => (
                <tr key={row.id}>
                  <td className="font-medium">{row.number}</td>
                  <td>
                    <button className="text-left hover:text-brand" onClick={() => void openDetail(row.id)}>
                      {row.title}
                    </button>
                  </td>
                  <td className="text-muted">{row.counterparty_name || "—"}</td>
                  <td>{azn(row.amount)}</td>
                  <td>
                    <select
                      value={row.status}
                      onChange={(event) => void changeStatus(row.id, event.target.value)}
                      className="rounded-lg border border-line px-2 py-1 text-xs"
                    >
                      {contractStatuses.length === 0 && <option value="">Yüklənir…</option>}
                      {contractStatuses.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDate(row.created_at.slice(0, 10))}</td>
                  <td>
                    <div className="flex gap-2">
                      <button
                        onClick={() => void download(`/contracts/${row.id}/pdf`, `${row.number}.pdf`)}
                        className="rounded-lg border border-line p-1.5 text-muted hover:text-brand"
                        aria-label="PDF"
                      >
                        <FileDown size={16} />
                      </button>
                      <button
                        onClick={() => void download(`/contracts/${row.id}/docx`, `${row.number}.docx`)}
                        className="rounded-lg border border-line p-1.5 text-muted hover:text-brand"
                        aria-label="DOCX"
                      >
                        <FileText size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="Müqavilə yoxdur" text="Şablon seçib ilk müqavilənizi yaradın." />
          )}
        </div>
      </Card>

      <Card>
        <h2 className="text-xl font-semibold">Mövcud şablonlar</h2>
        <p className="mt-1 text-sm text-muted">Hüquqi mətnlər ekspert təsdiqindən keçməlidir; status «Təsdiqlənib» olanlar istifadəyə açıqdır.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {(templates.data?.templates ?? []).map((template) => (
            <div key={template.id} className="rounded-2xl border border-line p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="font-medium">{template.name}</div>
                <Badge tone={(templateStatusTone[template.status] as Tone) ?? "gray"}>
                  {templateStatusLabel[template.status] ?? template.status}
                </Badge>
              </div>
              <div className="mt-2 text-xs text-muted">
                v{template.version} · {template.legal_ref}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {showForm && (
        <Modal title="Yeni müqavilə" onClose={() => setShowForm(false)}>
          <form className="space-y-4" onSubmit={create}>
            <Select
              label="Şablon"
              value={form.templateCode}
              onChange={(v) => setForm({ ...form, templateCode: v })}
              options={(approved.length ? approved : templates.data?.templates ?? []).map((t) => ({ value: t.code, label: t.name }))}
            />
            <Select
              label="Qarşı tərəf"
              value={form.counterpartyId}
              onChange={(v) => setForm({ ...form, counterpartyId: v })}
              options={[{ value: "", label: "— seçilməyib —" }, ...(counterparties.data?.counterparties ?? []).map((c) => ({ value: c.id, label: `${c.name} (${c.voen})` }))]}
            />
            <Input label="Məbləğ (AZN)" type="number" min={0} step="0.01" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} />
            <TextArea label="Müqavilənin predmeti" value={form.subject} onChange={(v) => setForm({ ...form, subject: v })} rows={2} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Ödəniş şərti" value={form.paymentTerms} onChange={(v) => setForm({ ...form, paymentTerms: v })} />
              <Input label="Müddət" value={form.term} onChange={(v) => setForm({ ...form, term: v })} />
            </div>
            {!approved.length && <Notice tone="warn">Təsdiqlənmiş şablon yoxdur — admin təsdiqi tələb olunur.</Notice>}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                Ləğv
              </Button>
              <Button type="submit" disabled={busy || !approved.length}>
                {busy ? "Yaradılır..." : "Yarat"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {detail && (
        <Modal title={`Müqavilə ${detail.number}`} onClose={() => setDetail(null)} wide>
          <div className="space-y-4">
            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => void download(`/contracts/${detail.id}/pdf`, `${detail.number}.pdf`)}>
                PDF yüklə
              </Button>
              <Button variant="secondary" onClick={() => void download(`/contracts/${detail.id}/docx`, `${detail.number}.docx`)}>
                DOCX yüklə
              </Button>
            </div>
            <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-xl bg-surface p-4 text-sm leading-relaxed">
              {detail.body}
            </pre>
          </div>
        </Modal>
      )}
    </>
  );

  async function openDetail(id: string) {
    const data = await api.get<{ contract: { id: string; number: string; title: string; body_md: string } }>(`/contracts/${id}`);
    setDetail({ id, number: data.contract.number, title: data.contract.title, body: data.contract.body_md });
  }
}
