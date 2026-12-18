import { useState } from "react";
import { FileCode, FileDown, Plus, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Badge, Button, Card, PageHeader, Pager, StatCard, Table } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, Select } from "../components/ui/State";
import { api, download } from "../lib/api";
import { useAuth } from "../lib/auth";
import { azn, formatDate, fromInput, todayIso } from "../lib/format";
import { useApi } from "../lib/useApi";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Invoice {
  id: string;
  kind: string;
  series: string;
  number: string;
  issued_at: string;
  counterparty_name: string;
  counterparty_voen: string;
  net_total: number;
  vat_total: number;
  gross_total: number;
  status: string;
}

interface InvoiceLine {
  ordinal: number;
  description: string;
  code: string;
  unit: string;
  qty: number;
  unit_price: number;
  net: number;
  vat_rate: number;
  vat_amount: number;
  gross: number;
}

const blankLine = { description: "", code: "", unit: "ədəd", qty: "1", unitPrice: "", vatRate: "18" };

/** Mirrors the server's `invoiceXmlFilename`, e.g. BVA-2026-000006.xml. */
function xmlFilename(invoice: Invoice): string {
  const year = (invoice.issued_at || "").slice(0, 4) || String(new Date().getFullYear());
  return `${invoice.series}-${year}-${invoice.number}.xml`;
}

/** XML and PDF downloads, with the one in progress marked. */
function useInvoiceFiles() {
  const [downloadError, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  async function exportXml(invoice: Invoice) {
    setError(null);
    setDownloading(`xml:${invoice.id}`);
    try {
      await download(`/invoices/${invoice.id}/xml`, xmlFilename(invoice));
    } catch (err) {
      setError(err instanceof Error ? err.message : "XML yüklənmədi");
    } finally {
      setDownloading(null);
    }
  }

  async function exportPdf(invoice: Invoice) {
    setError(null);
    setDownloading(`pdf:${invoice.id}`);
    try {
      await download(`/invoices/${invoice.id}/pdf`, `qaime-${invoice.series}-${invoice.number}.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF yüklənmədi");
    } finally {
      setDownloading(null);
    }
  }

  return { downloading, downloadError, exportXml, exportPdf };
}

function InvoiceDetails({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { canEdit } = useAuth();
  const { data, error, loading } = useApi<{ invoice: Invoice; lines: InvoiceLine[]; schemaNote: string }>(`/invoices/${id}`);
  const { downloading, downloadError, exportXml, exportPdf } = useInvoiceFiles();

  async function setStatus(status: string) {
    await api.patch(`/invoices/${id}`, { status });
    onChanged();
    onClose();
  }

  return (
    <Modal title={data ? `Qaimə ${data.invoice.series}-${data.invoice.number}` : "Qaimə"} onClose={onClose} wide>
      {loading && <Loading />}
      {(error ?? downloadError) && <ErrorNote message={error ?? downloadError ?? ""} />}
      {data && (
          <div className="space-y-4">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <span className="text-muted">Alıcı: </span>
                {data.invoice.counterparty_name} ({data.invoice.counterparty_voen || "—"})
              </div>
              <div>
                <span className="text-muted">Tarix: </span>
                {formatDate(data.invoice.issued_at)}
              </div>
            </div>

            <Table head={["#", "Təsvir", "Miqdar", "Qiymət", "Net", "ƏDV", "Cəm"]}>
              {data.lines.map((line) => (
                <tr key={line.ordinal}>
                  <td>{line.ordinal}</td>
                  <td className="font-medium">{line.description}</td>
                  <td>
                    {Number(line.qty)} {line.unit}
                  </td>
                  <td>{azn(line.unit_price)}</td>
                  <td>{azn(line.net)}</td>
                  <td>
                    {azn(line.vat_amount)} <span className="text-xs text-muted">({line.vat_rate}%)</span>
                  </td>
                  <td>{azn(line.gross)}</td>
                </tr>
              ))}
            </Table>

            <div className="flex flex-wrap justify-end gap-6 text-sm">
              <span>
                Net: <b>{azn(data.invoice.net_total)}</b>
              </span>
              <span>
                ƏDV: <b>{azn(data.invoice.vat_total)}</b>
              </span>
              <span>
                Cəm: <b>{azn(data.invoice.gross_total)}</b>
              </span>
            </div>

            <Notice tone="warn">{data.schemaNote}</Notice>

            <Notice>
              Yüklədikdən sonra faylı ASAN İmza və ya SİMA ilə imzalayın və e-taxes.gov.az üzərindəki e-qaimə portalına yükləyin.
              Sistem portala avtomatik göndərmir.
            </Notice>

            <div className="flex flex-wrap gap-3">
              <Button
                variant="secondary"
                disabled={downloading === `xml:${data.invoice.id}`}
                onClick={() => void exportXml(data.invoice)}
              >
                {downloading === `xml:${data.invoice.id}` ? "Hazırlanır..." : `XML yüklə (${xmlFilename(data.invoice)})`}
              </Button>
              <Button
                variant="secondary"
                disabled={downloading === `pdf:${data.invoice.id}`}
                onClick={() => void exportPdf(data.invoice)}
              >
                PDF yüklə
              </Button>
              {canEdit && data.invoice.status === "draft" && (
                <Button onClick={() => void setStatus("issued")}>Verildi kimi qeyd et</Button>
              )}
              {canEdit && data.invoice.status === "issued" && (
                <Button onClick={() => void setStatus("confirmed")}>Alıcı təsdiqlədi</Button>
              )}
              {canEdit && data.invoice.status !== "cancelled" && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (window.confirm("Qaimə ləğv edilsin? Bu əməliyyat geri qaytarılmır.")) void setStatus("cancelled");
                  }}
                >
                  Ləğv et
                </Button>
              )}
            </div>
          </div>
      )}
    </Modal>
  );
}

export default function Invoices() {
  const [showForm, setShowForm] = useState(false);
  const { canEdit, profile } = useAuth();
  const [params, setParams] = useSearchParams();
  const openId = params.get("open");
  const [page, setPage] = useState(1);
  const { downloading, downloadError, exportXml, exportPdf } = useInvoiceFiles();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const invoices = useApi<{ invoices: Invoice[]; total: number; totals: { gross: number; vat: number } }>(`/invoices?limit=50&page=${page}`);
  const counterparties = useApi<{ counterparties: { id: string; name: string; voen: string }[] }>("/counterparties?limit=100");
  const reference = useReference();
  const invoiceKinds = refOptions(reference.data?.groups, "invoice_kinds");
  const kindLabels = refLabels(invoiceKinds);
  const invoiceStatuses = refOptions(reference.data?.groups, "invoice_statuses");
  const statusLabels = refLabels(invoiceStatuses);
  const statusTones = refTones(invoiceStatuses);
  const vatRates = refOptions(reference.data?.groups, "vat_rates");

  const [form, setForm] = useState({
    kind: "default",
    counterpartyId: "",
    buyerName: "",
    buyerVoen: "",
    issuedAt: todayIso(),
    note: "",
  });
  const [lines, setLines] = useState([{ ...blankLine, vatRate: profile?.tax_mode === "vat" ? "18" : "0" }]);

  function updateLine(index: number, key: keyof typeof blankLine, value: string) {
    setLines((prev) => prev.map((line, i) => (i === index ? { ...line, [key]: value } : line)));
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.post("/invoices", {
        kind: form.kind,
        counterpartyId: form.counterpartyId || undefined,
        buyerName: form.buyerName,
        buyerVoen: form.buyerVoen,
        issuedAt: form.issuedAt,
        note: form.note,
        lines: lines
          .filter((line) => line.description.trim())
          .map((line) => ({
            description: line.description,
            code: line.code,
            unit: line.unit,
            qty: Number(line.qty) || 1,
            unitPrice: fromInput(line.unitPrice),
            vatRate: Number(line.vatRate) || 0,
          })),
      });
      setShowForm(false);
      setLines([{ ...blankLine, vatRate: lines[0]?.vatRate ?? "18" }]);
      setForm({ ...form, counterpartyId: "", buyerName: "", buyerVoen: "", note: "" });
      invoices.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Qaimə yaradılmadı");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    try {
      await api.del(`/invoices/${id}`);
      invoices.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Silinmədi");
    }
  }

  return (
    <>
      <PageHeader
        title="Qaimələr"
        subtitle="Vergi Məcəlləsinin 71-1-ci maddəsinə uyğun qaimə hazırlayın: XML faylı e-imza ilə imzalanıb e-qaimə portalına yüklənir."
        actions={
          canEdit && (
            <Button className="h-12" onClick={() => setShowForm(true)}>
              <Plus size={16} /> Yeni qaimə
            </Button>
          )
        }
      />

      {(error ?? downloadError ?? invoices.error) && <ErrorNote message={error ?? downloadError ?? invoices.error ?? ""} />}
      <ReferenceNotice error={reference.error} />

      <Card>
        <h2 className="text-xl font-semibold">e-qaimə axını: yüklə → imzala → portala yüklə</h2>
        <ol className="mt-3 space-y-2 text-sm text-muted">
          <li>
            <b className="text-ink">1. XML yüklə</b> — kanonik e-VHF XML qaimənin bazadakı sətir və məbləğlərindən hazırlanır
            (satıcı və alıcı VÖEN-i, malın adı, miqdarı, vahid qiyməti, ƏDV 18%, yekun məbləğ yazı ilə).
          </li>
          <li>
            <b className="text-ink">2. ASAN İmza / SİMA ilə imzala</b> — fayl gücləndirilmiş elektron imza ilə imzalanır.
          </li>
          <li>
            <b className="text-ink">3. e-taxes.gov.az → e-qaimə portalına yüklə</b> — seriya və nömrəni portal verir, alıcı 5 gün
            ərzində təsdiqləyir (sükut təsdiq sayılır).
          </li>
        </ol>
        <p className="mt-3 text-xs text-muted">
          Qeyd: DVX-in e-qaimə üçün maşın-maşın API-si yoxdur, ona görə sistem faylı portala avtomatik göndərmir —
          imzalama və yükləmə addımları istifadəçi tərəfindən aparılır.
        </p>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Qaimə sayı" value={String(invoices.data?.total ?? 0)} note="bütün dövrlər" />
        <StatCard label="Ümumi məbləğ" value={azn(invoices.data?.totals.gross ?? 0)} note="ƏDV daxil, ləğv edilənlərsiz" />
        <StatCard label="ƏDV cəmi" value={azn(invoices.data?.totals.vat ?? 0)} note="ləğv edilənlərsiz" />
      </div>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Son qaimələr</h2>
          <Badge tone="blue">Seriya BVA</Badge>
        </div>
        <div className="mt-4">
          {invoices.loading ? (
            <Loading />
          ) : invoices.data?.invoices.length ? (
            <Table head={["Nömrə", "Növ", "Alıcı", "Tarix", "Məbləğ", "ƏDV", "Status", ""]}>
              {invoices.data.invoices.map((row) => (
                <tr key={row.id}>
                  <td className="font-medium">
                    <button className="hover:text-brand" onClick={() => setParams({ open: row.id })}>
                      {row.series}-{row.number}
                    </button>
                  </td>
                  <td className="text-muted">{kindLabels[row.kind] ?? row.kind}</td>
                  <td>
                    {row.counterparty_name}
                    <div className="text-xs text-muted">{row.counterparty_voen}</div>
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDate(row.issued_at)}</td>
                  <td className="whitespace-nowrap">{azn(row.gross_total)}</td>
                  <td className="whitespace-nowrap text-muted">{azn(row.vat_total)}</td>
                  <td>
                    <Badge tone={(statusTones[row.status] as Tone) ?? "gray"}>{statusLabels[row.status] ?? row.status}</Badge>
                  </td>
                  <td>
                    <div className="flex gap-2">
                      <button
                        onClick={() => void exportXml(row)}
                        disabled={downloading === `xml:${row.id}`}
                        className="rounded-lg border border-line p-1.5 text-muted hover:text-brand disabled:opacity-50"
                        title="e-qaimə XML yüklə"
                        aria-label="e-qaimə XML yüklə"
                      >
                        <FileCode size={16} />
                      </button>
                      <button
                        onClick={() => void exportPdf(row)}
                        disabled={downloading === `pdf:${row.id}`}
                        className="rounded-lg border border-line p-1.5 text-muted hover:text-brand disabled:opacity-50"
                        title="PDF yüklə"
                        aria-label="PDF yüklə"
                      >
                        <FileDown size={16} />
                      </button>
                      {canEdit && row.status === "draft" && (
                        <button onClick={() => void remove(row.id)} className="rounded-lg border border-line p-1.5 text-muted hover:text-red-600" aria-label="Sil">
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="Qaimə yoxdur" text="İlk qaimənizi yaradın — nömrə avtomatik verilir." />
          )}
          <Pager page={page} pageSize={50} total={invoices.data?.total ?? 0} onPage={setPage} />
        </div>
      </Card>

      {showForm && (
        <Modal title="Yeni qaimə" onClose={() => setShowForm(false)} wide>
          <form className="space-y-4" onSubmit={create}>
            {error && <ErrorNote message={error} />}
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Qaimənin növü"
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v })}
                options={invoiceKinds}
              />
              <Input label="Tarix" type="date" value={form.issuedAt} onChange={(v) => setForm({ ...form, issuedAt: v })} required />
            </div>

            <Select
              label="Alıcı (kontragentlərdən)"
              value={form.counterpartyId}
              onChange={(v) => setForm({ ...form, counterpartyId: v })}
              options={[
                { value: "", label: "— əl ilə daxil et —" },
                ...(counterparties.data?.counterparties ?? []).map((c) => ({ value: c.id, label: `${c.name} (${c.voen})` })),
              ]}
            />
            {!form.counterpartyId && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Alıcının adı" value={form.buyerName} onChange={(v) => setForm({ ...form, buyerName: v })} />
                <Input
                  label="Alıcı VÖEN"
                  value={form.buyerVoen}
                  onChange={(v) => setForm({ ...form, buyerVoen: v.replace(/\D/g, "").slice(0, 10) })}
                />
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Sətirlər</span>
                <Button type="button" variant="secondary" className="h-9 px-3" onClick={() => setLines([...lines, { ...blankLine, vatRate: lines[0]?.vatRate ?? "18" }])}>
                  + Sətir
                </Button>
              </div>
              {lines.map((line, index) => (
                <div key={index} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-12">
                  <input
                    className="h-10 rounded-lg border border-line px-3 text-sm sm:col-span-4"
                    placeholder="Təsvir"
                    value={line.description}
                    onChange={(e) => updateLine(index, "description", e.target.value)}
                  />
                  <input
                    className="h-10 rounded-lg border border-line px-3 text-sm sm:col-span-2"
                    placeholder="Kod"
                    value={line.code}
                    onChange={(e) => updateLine(index, "code", e.target.value)}
                  />
                  <input
                    className="h-10 rounded-lg border border-line px-3 text-sm sm:col-span-1"
                    placeholder="Vahid"
                    value={line.unit}
                    onChange={(e) => updateLine(index, "unit", e.target.value)}
                  />
                  <input
                    className="h-10 rounded-lg border border-line px-3 text-sm sm:col-span-1"
                    type="number"
                    min={0.001}
                    step="0.001"
                    value={line.qty}
                    onChange={(e) => updateLine(index, "qty", e.target.value)}
                  />
                  <input
                    className="h-10 rounded-lg border border-line px-3 text-sm sm:col-span-2"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="Qiymət"
                    value={line.unitPrice}
                    onChange={(e) => updateLine(index, "unitPrice", e.target.value)}
                  />
                  <select
                    className="h-10 rounded-lg border border-line px-2 text-sm sm:col-span-1"
                    value={line.vatRate}
                    onChange={(e) => updateLine(index, "vatRate", e.target.value)}
                  >
                    {vatRates.length === 0 && <option value="">Yüklənir…</option>}
                    {vatRates.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="text-muted hover:text-red-600 sm:col-span-1"
                    onClick={() => setLines(lines.filter((_, i) => i !== index))}
                    aria-label="Sətri sil"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>

            <Input label="Qeyd" value={form.note} onChange={(v) => setForm({ ...form, note: v })} />

            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                Ləğv
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Yaradılır..." : "Yarat"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {openId && <InvoiceDetails id={openId} onClose={() => setParams({})} onChanged={invoices.reload} />}
    </>
  );
}
