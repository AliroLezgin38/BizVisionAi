import { useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { Badge, Button, Card, PageHeader } from "../components/ui";
import { Empty, ErrorNote, Loading } from "../components/ui/State";
import { api } from "../lib/api";
import { formatDate, useAsync } from "../lib/format";

interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

const KIND: Record<string, { label: string; tone: "blue" | "amber" | "green" | "gray" }> = {
  reminder: { label: "Xatırlatma", tone: "amber" },
  success: { label: "Uğur", tone: "green" },
  info: { label: "Məlumat", tone: "blue" },
};

export default function Notifications() {
  const [error, setError] = useState<string | null>(null);
  const list = useAsync(() => api.get<{ notifications: Notification[] }>("/notifications"), []);

  async function markRead(id: string) {
    await api.patch(`/notifications/${id}`, {});
    list.reload();
  }

  async function markAll() {
    setError(null);
    try {
      await api.post("/notifications/read-all", {});
      list.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Alınmadı");
    }
  }

  const items = list.data?.notifications ?? [];
  const unread = items.filter((item) => !item.read_at);

  return (
    <>
      <PageHeader
        title="Bildirişlər"
        subtitle="Vergi son tarixləri, ödənişlər və sistem hadisələri."
        actions={
          unread.length > 0 && (
            <Button variant="secondary" className="h-12 flex items-center gap-2" onClick={() => void markAll()}>
              <CheckCheck size={16} /> Hamısını oxu
            </Button>
          )
        }
      />

      {error && <ErrorNote message={error} />}

      <Card>
        <div className="flex items-center gap-2">
          <Bell size={20} className="text-brand" />
          <h2 className="text-xl font-semibold">Bütün bildirişlər</h2>
          {unread.length > 0 && <Badge tone="amber">{unread.length} oxunmamış</Badge>}
        </div>

        <div className="mt-4">
          {list.loading ? (
            <Loading />
          ) : items.length ? (
            <div className="space-y-2">
              {items.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 ${
                    item.read_at ? "border-line" : "border-brand/40 bg-brand-50/40"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{item.title}</span>
                      <Badge tone={KIND[item.kind]?.tone ?? "gray"}>{KIND[item.kind]?.label ?? item.kind}</Badge>
                    </div>
                    <div className="mt-1 text-sm text-muted">{item.body}</div>
                    <div className="mt-1 text-xs text-muted">{formatDate(item.created_at.slice(0, 10))}</div>
                  </div>
                  {!item.read_at && (
                    <button onClick={() => void markRead(item.id)} className="whitespace-nowrap text-xs text-brand">
                      Oxundu
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Empty title="Bildiriş yoxdur" text="Vergi son tarixi yaxınlaşdıqda burada xəbərdarlıq görünəcək." />
          )}
        </div>
      </Card>
    </>
  );
}
