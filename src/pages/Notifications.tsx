import { useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { Badge, Button, Card, PageHeader } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Loading } from "../components/ui/State";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/useApi";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export default function Notifications() {
  const { refresh } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const list = useApi<{ notifications: Notification[] }>("/notifications");
  const reference = useReference();
  const notificationKinds = refOptions(reference.data?.groups, "notification_kinds");
  const kindLabel = refLabels(notificationKinds);
  const kindTone = refTones(notificationKinds);

  async function markRead(id: string) {
    await api.patch(`/notifications/${id}`, {});
    list.reload();
    void refresh();
  }

  async function markAll() {
    setError(null);
    try {
      await api.post("/notifications/read-all", {});
      list.reload();
      void refresh();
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
      <ReferenceNotice error={reference.error} />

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
                      <Badge tone={(kindTone[item.kind] as Tone) ?? "gray"}>{kindLabel[item.kind] ?? item.kind}</Badge>
                    </div>
                    <div className="mt-1 text-sm text-muted">{item.body.replace(/\s*\[[0-9a-f-]{36}\]$/, "")}</div>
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
