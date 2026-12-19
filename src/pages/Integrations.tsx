import { useState } from "react";
import { useApi } from "../lib/useApi";
import { Copy, KeyRound, Plug, RefreshCw, Trash2 } from "lucide-react";
import { Badge, Button, Card, PageHeader, Table } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, Select } from "../components/ui/State";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { refOptions, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Integration {
  id: string;
  kind: string;
  name: string;
  status: string;
  last_sync_at: string | null;
  created_at: string;
}

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

interface Webhook {
  id: string;
  url: string;
  events: string;
  active: number;
  created_at: string;
}

interface Contract {
  version: string;
  description: string;
  auth: { type: string; header: string; keyManagement: string };
  endpoints: { method: string; path: string; description: string }[];
  webhooks: { events: string[]; signature: string };
  baseUrl: string;
}

export default function Integrations() {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [showIntegration, setShowIntegration] = useState(false);
  const [showHook, setShowHook] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const [integrationForm, setIntegrationForm] = useState({ kind: "erp", name: "" });
  const [hookForm, setHookForm] = useState({ url: "", events: "*" });
  const [keyName, setKeyName] = useState("1C inteqrasiyası");

  const data = useApi<{ integrations: Integration[]; apiKeys: ApiKey[]; webhooks: Webhook[]; contract: Contract }>("/integrations");
  const reference = useReference();
  const integrationKinds = refOptions(reference.data?.groups, "integration_kinds");

  async function addIntegration(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.post("/integrations", integrationForm);
      setShowIntegration(false);
      setIntegrationForm({ kind: "erp", name: "" });
      data.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Əlavə olunmadı");
    }
  }

  async function sync(id: string) {
    setError(null);
    try {
      const result = await api.post<{ products: number }>(`/integrations/${id}/sync`);
      setNotice(`Bağlantı yoxlanıldı, webhook-lara siqnal göndərildi. Kataloqda ${result.products} məhsul var.`);
      data.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sinxronizasiya alınmadı");
    }
  }

  async function removeIntegration(id: string) {
    await api.del(`/integrations/${id}`);
    data.reload();
  }

  async function createKey(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const result = await api.post<{ key: string }>("/api-keys", { name: keyName });
      setNewKey(result.key);
      setShowKey(false);
      data.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Açar yaradılmadı");
    }
  }

  async function revokeKey(id: string) {
    await api.del(`/api-keys/${id}`);
    data.reload();
  }

  async function addHook(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const created = await api.post<{ secret: string }>("/webhooks", { url: hookForm.url, events: hookForm.events.split(",").map((s) => s.trim()) });
      setNewSecret(created.secret);
      setShowHook(false);
      setHookForm({ url: "", events: "*" });
      data.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Webhook əlavə olunmadı");
    }
  }

  async function removeHook(id: string) {
    await api.del(`/webhooks/${id}`);
    data.reload();
  }

  return (
    <>
      <PageHeader
        title="İnteqrasiyalar"
        subtitle="1C/ERP/CRM sistemləri, API açarları və webhook-lar."
        actions={
          <Button onClick={() => setShowIntegration(true)}>
            <Plug size={16} /> Sistem qoş
          </Button>
        }
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />
      {notice && <Notice tone="success">{notice}</Notice>}
      {newKey && (
        <Notice tone="warn">
          Yeni API açarı (yalnız bir dəfə göstərilir):{" "}
          <code className="rounded bg-card px-2 py-1 text-xs">{newKey}</code>
          <button
            className="ml-2 inline-flex items-center gap-1 underline"
            onClick={() => void navigator.clipboard.writeText(newKey)}
          >
            <Copy size={12} /> Kopyala
          </button>
        </Notice>
      )}

      {newSecret && (
        <Notice tone="warn">
          Webhook imza açarı (yalnız bir dəfə göstərilir): <code className="break-all rounded bg-card px-2 py-1 text-xs">{newSecret}</code>
        </Notice>
      )}

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-medium tracking-tight">Qoşulmuş sistemlər</h2>
          <Badge tone="gray">{data.data?.integrations.length ?? 0}</Badge>
        </div>
        <div className="mt-4">
          {data.loading ? (
            <Loading />
          ) : data.data?.integrations.length ? (
            <Table head={["Ad", "Növ", "Status", "Son sinxronizasiya", ""]}>
              {data.data.integrations.map((row) => (
                <tr key={row.id}>
                  <td className="font-medium">{row.name}</td>
                  <td className="uppercase text-muted">{row.kind}</td>
                  <td>
                    <Badge tone={row.status === "connected" ? "green" : "gray"}>{row.status}</Badge>
                  </td>
                  <td className="text-muted">{row.last_sync_at ? formatDate(row.last_sync_at.slice(0, 10)) : "—"}</td>
                  <td>
                    <div className="flex items-center gap-3">
                      <button onClick={() => void sync(row.id)} className="flex items-center gap-1 text-xs text-accent">
                        <RefreshCw size={13} /> Yoxla
                      </button>
                      <button onClick={() => void removeIntegration(row.id)} className="text-muted hover:text-bad" aria-label="Sil">
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="Sistem qoşulmayıb" text="1C və ya CRM sisteminizi API açarı ilə birləşdirin." />
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-medium tracking-tight">API açarları</h2>
            <Button variant="secondary" className="h-9 px-3 text-xs flex items-center gap-1.5" onClick={() => setShowKey(true)}>
              <KeyRound size={14} /> Yeni açar
            </Button>
          </div>
          <div className="mt-4 space-y-2">
            {(data.data?.apiKeys ?? []).length ? (
              data.data!.apiKeys.map((key) => (
                <div key={key.id} className="flex items-center justify-between rounded-lg border border-line px-4 py-3">
                  <div>
                    <div className="text-sm font-medium">{key.name}</div>
                    <div className="text-xs text-muted">
                      {key.prefix}… · {formatDate(key.created_at.slice(0, 10))}
                      {key.revoked_at && " · ləğv edilib"}
                    </div>
                  </div>
                  {!key.revoked_at && (
                    <button onClick={() => void revokeKey(key.id)} className="text-muted hover:text-bad" aria-label="Ləğv et">
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">Açar yoxdur.</p>
            )}
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-medium tracking-tight">Webhook-lar</h2>
            <Button variant="secondary" className="h-9 px-3 text-xs" onClick={() => setShowHook(true)}>
              Əlavə et
            </Button>
          </div>
          <div className="mt-4 space-y-2">
            {(data.data?.webhooks ?? []).length ? (
              data.data!.webhooks.map((hook) => (
                <div key={hook.id} className="flex items-center justify-between gap-3 rounded-lg border border-line px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{hook.url}</div>
                    <div className="text-xs text-muted">Hadisələr: {hook.events}</div>
                  </div>
                  <button onClick={() => void removeHook(hook.id)} className="text-muted hover:text-bad" aria-label="Sil">
                    <Trash2 size={16} />
                  </button>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">Webhook yoxdur.</p>
            )}
          </div>
        </Card>
      </div>

      {data.data?.contract && (
        <Card>
          <h2 className="text-[17px] font-medium tracking-tight">ERP/1C REST kontraktı</h2>
          <p className="mt-1 text-sm text-muted">{data.data.contract.description}</p>
          <div className="mt-4">
            <Table head={["Metod", "Endpoint", "Təsvir"]}>
              {data.data.contract.endpoints.map((endpoint) => (
                <tr key={`${endpoint.method}-${endpoint.path}`}>
                  <td className="font-mono text-xs">{endpoint.method}</td>
                  <td className="font-mono text-xs">{endpoint.path}</td>
                  <td className="text-muted">{endpoint.description}</td>
                </tr>
              ))}
            </Table>
          </div>
          <div className="mt-4">
            <Notice>
              Autentifikasiya: <code>{data.data.contract.auth.header}</code>. Webhook imzası:{" "}
              <code>{data.data.contract.webhooks.signature}</code>
            </Notice>
          </div>
        </Card>
      )}

      {showIntegration && (
        <Modal title="Sistem qoş" onClose={() => setShowIntegration(false)}>
          <form className="space-y-4" onSubmit={addIntegration}>
            <Select
              label="Növ"
              value={integrationForm.kind}
              onChange={(v) => setIntegrationForm({ ...integrationForm, kind: v })}
              options={integrationKinds}
            />
            <Input label="Ad" value={integrationForm.name} onChange={(v) => setIntegrationForm({ ...integrationForm, name: v })} required />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowIntegration(false)}>
                Ləğv
              </Button>
              <Button type="submit">Qoş</Button>
            </div>
          </form>
        </Modal>
      )}

      {showHook && (
        <Modal title="Yeni webhook" onClose={() => setShowHook(false)}>
          <form className="space-y-4" onSubmit={addHook}>
            <Input label="URL" value={hookForm.url} onChange={(v) => setHookForm({ ...hookForm, url: v })} placeholder="https://example.com/hooks" required />
            <Input label="Hadisələr" value={hookForm.events} onChange={(v) => setHookForm({ ...hookForm, events: v })} hint="Vergüllə: sale.created, invoice.created" />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowHook(false)}>
                Ləğv
              </Button>
              <Button type="submit">Əlavə et</Button>
            </div>
          </form>
        </Modal>
      )}

      {showKey && (
        <Modal title="Yeni API açarı" onClose={() => setShowKey(false)}>
          <form className="space-y-4" onSubmit={createKey}>
            <Input label="Açarın adı" value={keyName} onChange={setKeyName} required />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowKey(false)}>
                Ləğv
              </Button>
              <Button type="submit">Yarat</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
