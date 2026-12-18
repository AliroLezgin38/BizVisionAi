import { useState } from "react";
import { useApi } from "../lib/useApi";
import { ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { Badge, Button, Card, PageHeader, Table } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, TextArea } from "../components/ui/State";
import { ImportPanel } from "../components/ImportPanel";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDate } from "../lib/format";
import { refOptions, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Counterparty {
  id: string;
  name: string;
  voen: string;
  status: string;
  vat_registered: number;
  verification_status: string;
  last_checked_at: string | null;
  notes: string;
}

interface VerifyResult {
  status: string;
  verified: boolean;
  message: string;
  manualUrl: string;
}

const VERIFICATION: Record<string, string> = {
  unverified: "yoxlanılmayıb",
  format_only: "yalnız format",
  manual: "əl ilə",
  invalid_voen: "VÖEN səhvdir",
};

export default function Counterparties() {
  const { canEdit } = useAuth();
  const [showImport, setShowImport] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", voen: "", notes: "" });
  const reference = useReference();
  const counterpartyStatuses = refOptions(reference.data?.groups, "counterparty_statuses");

  const list = useApi<{ counterparties: Counterparty[]; total: number }>("/counterparties?limit=100");

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.post("/counterparties", form);
      setShowForm(false);
      setForm({ name: "", voen: "", notes: "" });
      list.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Əlavə olunmadı");
    }
  }

  async function check(id: string) {
    setError(null);
    try {
      const result = await api.post<VerifyResult>(`/counterparties/${id}/verify`);
      setVerify(result);
      list.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Yoxlama alınmadı");
    }
  }

  async function setStatus(row: Counterparty, status: string) {
    await api.put(`/counterparties/${row.id}`, { name: row.name, voen: row.voen, status, notes: row.notes ?? "" });
    list.reload();
  }

  async function remove(id: string) {
    await api.del(`/counterparties/${id}`);
    list.reload();
  }

  return (
    <>
      <PageHeader
        title="Kontragentlər"
        subtitle="VÖEN formatı yoxlanılır; rəsmi status e-taxes portalında əl ilə təsdiqlənir."
        actions={
          canEdit && (
            <>
              <Button variant="secondary" className="h-12" onClick={() => setShowImport(true)}>
                Fayldan yüklə
              </Button>
              <Button className="h-12" onClick={() => setShowForm(true)}>
                Kontragent əlavə et
              </Button>
            </>
          )
        }
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />
      {verify && (
        <Notice tone={verify.status === "active" ? "success" : verify.status === "risky" ? "warn" : "info"}>
          {verify.message}{" "}
          <a href={verify.manualUrl} target="_blank" rel="noreferrer" className="underline">
            Portalda yoxla
          </a>
        </Notice>
      )}

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">Qarşı tərəflər</h2>
          <Badge tone="gray">{list.data?.total ?? 0} qeyd</Badge>
        </div>
        <div className="mt-4">
          {list.loading ? (
            <Loading />
          ) : list.data?.counterparties.length ? (
            <Table head={["Ad", "VÖEN", "Status", "Son yoxlama", "Mənbə", ""]}>
              {list.data.counterparties.map((row) => (
                <tr key={row.id}>
                  <td className="font-medium">{row.name}</td>
                  <td className="text-muted">{row.voen}</td>
                  <td>
                    <select
                      value={row.status}
                      disabled={!canEdit}
                      onChange={(event) => void setStatus(row, event.target.value)}
                      className="rounded-lg border border-line px-2 py-1 text-xs"
                    >
                      {counterpartyStatuses.length === 0 && <option value="">Yüklənir…</option>}
                      {counterpartyStatuses.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap text-muted">{row.last_checked_at ? formatDate(row.last_checked_at.slice(0, 10)) : "—"}</td>
                  <td className="text-xs text-muted">{VERIFICATION[row.verification_status] ?? row.verification_status}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <button onClick={() => void check(row.id)} className="rounded-lg border border-line p-1.5 text-muted hover:text-brand" aria-label="Yoxla">
                        {row.status === "risky" ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />}
                      </button>
                      <button onClick={() => void remove(row.id)} className="rounded-lg border border-line p-1.5 text-muted hover:text-red-600" aria-label="Sil">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="Kontragent yoxdur" text="Qaimə və müqavilələrdə istifadə etmək üçün qarşı tərəfləri əlavə edin." />
          )}
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-semibold">Risk yoxlaması necə işləyir</h2>
        <ul className="mt-3 space-y-2 text-sm text-muted">
          <li>• VÖEN 10 rəqəm formatında yoxlanılır (Vergi Məcəlləsi, vergi ödəyicisinin uçot nömrəsi).</li>
          <li>• Rəsmi status üçün açıq maşın API-si yoxdur; e-taxes «Vergi ödəyicisi haqqında məlumat» xidmətindən istifadə olunur.</li>
          <li>• Nəticə sistemdə saxlanılır və audit jurnalına yazılır.</li>
        </ul>
      </Card>

      {showImport && (
        <Modal title="Kontragentləri fayldan yüklə" onClose={() => setShowImport(false)} wide>
          <ImportPanel kind="counterparties" onDone={list.reload} />
        </Modal>
      )}

      {showForm && (
        <Modal title="Yeni kontragent" onClose={() => setShowForm(false)}>
          <form className="space-y-4" onSubmit={create}>
            <Input label="Ad" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
            <Input
              label="VÖEN"
              value={form.voen}
              onChange={(v) => setForm({ ...form, voen: v.replace(/\D/g, "").slice(0, 10) })}
              hint="10 rəqəm"
              required
            />
            <TextArea label="Qeyd" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} rows={2} />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                Ləğv
              </Button>
              <Button type="submit">Əlavə et</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
