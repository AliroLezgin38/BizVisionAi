import { useState } from "react";
import { FileDown, FileText, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Link } from "../components/OrgLink";
import { Badge, Button, Card, PageHeader, Table } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, Select, TextArea } from "../components/ui/State";
import { api, download } from "../lib/api";
import { useAuth } from "../lib/auth";
import { azn, formatDate, fromInput } from "../lib/format";
import { useApi } from "../lib/useApi";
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

function ContractDetails({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error, loading } = useApi<{ contract: { id: string; number: string; title: string; body_md: string } }>(`/contracts/${id}`);
  const contract = data?.contract;
  return (
    <Modal title={contract ? `Müqavilə ${contract.number}` : "Müqavilə"} onClose={onClose} wide>
      {loading && <Loading />}
      {error && <ErrorNote message={error} />}
      {contract && (
        <div className="space-y-4">
          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => void download(`/contracts/${id}/pdf`, `${contract.number}.pdf`)}>
              PDF yüklə
            </Button>
            <Button variant="secondary" onClick={() => void download(`/contracts/${id}/docx`, `${contract.number}.docx`)}>
              Word yüklə
            </Button>
          </div>
          <div className="max-h-[480px] space-y-1.5 overflow-auto rounded-lg bg-surface p-4 text-sm leading-relaxed">
            {contract.body_md.split("\n").map((line, index) => {
              const text = line.replace(/\*\*/g, "");
              if (line.startsWith("## ")) return <h4 key={index} className="pt-2 font-semibold">{text.slice(3)}</h4>;
              if (line.startsWith("# ")) return <h3 key={index} className="text-base font-semibold">{text.slice(2)}</h3>;
              return <p key={index}>{text}</p>;
            })}
          </div>
          <Notice>Bu layihədir, hüquqi məsləhət deyil. İmzalamazdan əvvəl hüquqşünasla yoxlayın.</Notice>
        </div>
      )}
    </Modal>
  );
}

export default function Contracts() {
  const [showForm, setShowForm] = useState(false);
  const { canEdit, profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const openId = params.get("open");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const contracts = useApi<{ contracts: Contract[]; total: number }>("/contracts?limit=50");
  const templates = useApi<{ templates: Template[] }>("/contracts/templates");
  const counterparties = useApi<{ counterparties: Counterparty[] }>("/counterparties?limit=100");
  const reference = useReference();
  const contractStatuses = refOptions(reference.data?.groups, "contract_statuses");
  const templateStatuses = refOptions(reference.data?.groups, "template_statuses");
  const templateStatusLabel = refLabels(templateStatuses);
  const templateStatusTone = refTones(templateStatuses);

  const [form, setForm] = useState({
    templateCode: "sale_goods",
    counterpartyId: "",
    counterpartyAddress: "",
    place: "Bakı",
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
      const result = await api.post<{ id: string }>("/contracts", {
        templateCode: form.templateCode,
        counterpartyId: form.counterpartyId,
        counterpartyAddress: form.counterpartyAddress,
        place: form.place,
        amount: fromInput(form.amount),
        subject: form.subject,
        paymentTerms: form.paymentTerms,
        term: form.term,
      });
      setShowForm(false);
      contracts.reload();
      setForm({ ...form, counterpartyId: "", counterpartyAddress: "", amount: "", subject: "" });
      setParams({ open: result.id });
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

  async function remove(id: string) {
    if (!window.confirm("Müqavilə silinsin?")) return;
    await api.del(`/contracts/${id}`);
    contracts.reload();
  }

  const list = contracts.data?.contracts ?? [];
  const approved = templates.data?.templates ?? [];
  const parties = counterparties.data?.counterparties ?? [];

  return (
    <>
      <PageHeader
        title="Müqavilələr"
        subtitle="Təsdiqlənmiş şablonlar əsasında Azərbaycan dilində müqavilə hazırlayın, PDF və DOCX yükləyin."
        actions={
          canEdit && (
            <Button onClick={() => setShowForm(true)}>
              Müqavilə yarat
            </Button>
          )
        }
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />

      <Card>
        <h2 className="text-[17px] font-medium tracking-tight">Müqavilələrim</h2>
        <div className="mt-4">
          {contracts.loading ? (
            <Loading />
          ) : list.length ? (
            <Table head={["Nömrə", "Şablon", "Qarşı tərəf", "Məbləğ", "Status", "Tarix", "Fayllar"]}>
              {list.map((row) => (
                <tr key={row.id}>
                  <td className="whitespace-nowrap font-medium">{row.number}</td>
                  <td>
                    <button className="text-left hover:text-accent" onClick={() => setParams({ open: row.id })}>
                      {row.title}
                    </button>
                  </td>
                  <td className="text-muted">{row.counterparty_name || "—"}</td>
                  <td>{azn(row.amount)}</td>
                  <td>
                    <select
                      value={row.status}
                      disabled={!canEdit}
                      onChange={(event) => void changeStatus(row.id, event.target.value)}
                      className="rounded-md border border-line px-2 py-1 text-xs"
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
                        className="rounded-md border border-line p-1.5 text-muted hover:text-accent"
                        aria-label="PDF"
                      >
                        <FileDown size={16} />
                      </button>
                      <button
                        onClick={() => void download(`/contracts/${row.id}/docx`, `${row.number}.docx`)}
                        className="rounded-md border border-line p-1.5 text-muted hover:text-accent"
                        aria-label="DOCX"
                      >
                        <FileText size={16} />
                      </button>
                      {canEdit && row.status !== "signed" && (
                        <button onClick={() => void remove(row.id)} className="rounded-md border border-line p-1.5 text-muted hover:text-bad" aria-label="Sil">
                          <Trash2 size={16} />
                        </button>
                      )}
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
        <h2 className="text-[17px] font-medium tracking-tight">Mövcud şablonlar</h2>
        <p className="mt-1 text-sm text-muted">Hüquqi mətnlər ekspert təsdiqindən keçməlidir; status «Təsdiqlənib» olanlar istifadəyə açıqdır.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {(templates.data?.templates ?? []).map((template) => (
            <div key={template.id} className="rounded-xl border border-line p-4">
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
            {error && <ErrorNote message={error} />}
            <Select
              label="Şablon"
              value={form.templateCode}
              onChange={(v) => setForm({ ...form, templateCode: v })}
              options={approved.map((t) => ({ value: t.code, label: t.name }))}
            />
            <Select
              label="Qarşı tərəf"
              value={form.counterpartyId}
              onChange={(v) => setForm({ ...form, counterpartyId: v })}
              options={[{ value: "", label: "— seçin —" }, ...parties.map((c) => ({ value: c.id, label: `${c.name} (${c.voen})` }))]}
            />
            {counterparties.data && !parties.length && (
              <Notice tone="warn">
                Əvvəlcə{" "}
                <Link to="/counterparties" className="underline">
                  kontragent əlavə edin
                </Link>{" "}
                — müqavilədə onun adı və VÖEN-i yazılır.
              </Notice>
            )}
            <Input label="Qarşı tərəfin ünvanı" value={form.counterpartyAddress} onChange={(v) => setForm({ ...form, counterpartyAddress: v })} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Məbləğ (AZN)" type="number" min={0.01} step="0.01" value={form.amount} onChange={(v) => setForm({ ...form, amount: v })} hint={profile?.tax_mode === "vat" ? "ƏDV daxil" : undefined} required />
              <Input label="Bağlanma yeri" value={form.place} onChange={(v) => setForm({ ...form, place: v })} />
            </div>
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
              <Button type="submit" disabled={busy || !approved.length || !form.counterpartyId || !form.subject.trim()}>
                {busy ? "Yaradılır..." : "Yarat"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {openId && <ContractDetails id={openId} onClose={() => setParams({})} />}
    </>
  );
}
