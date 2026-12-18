import { useState } from "react";
import { Check, RefreshCw, Sparkles, X } from "lucide-react";
import { Badge, Button, Card, PageHeader, StatCard } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Loading, Modal, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDate } from "../lib/format";
import { useApi } from "../lib/useApi";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Recommendation {
  id: string;
  kind: "stock" | "price" | "supplier" | "product" | string;
  product_id: string | null;
  title: string;
  rationale: string;
  action: string;
  sources: string;
  score: number;
  confidence: number;
  status: string;
  created_at: string;
}

export default function StockPricing() {
  const { canEdit } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [explain, setExplain] = useState<{ title: string; text: string; configured: boolean } | null>(null);

  const list = useApi<{ recommendations: Recommendation[] }>("/recommendations");
  const reference = useReference();
  const recommendationKinds = refOptions(reference.data?.groups, "recommendation_kinds");
  const kindLabel = refLabels(recommendationKinds);
  const kindTone = refTones(recommendationKinds);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      await api.post("/recommendations/generate");
      list.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tövsiyələr yaradılmadı");
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: "accepted" | "dismissed") {
    await api.patch(`/recommendations/${id}`, { status });
    list.reload();
  }

  async function explainOne(row: Recommendation) {
    try {
      const result = await api.post<{ explanation: string; configured: boolean }>(`/recommendations/${row.id}/explain`);
      setExplain({ title: row.title, text: result.explanation, configured: result.configured });
    } catch (err) {
      setError(err instanceof Error ? err.message : "İzah alınmadı");
    }
  }

  const all = list.data?.recommendations ?? [];
  const open = all.filter((row) => row.status === "new");
  const accepted = all.filter((row) => row.status === "accepted");

  return (
    <>
      <PageHeader
        title="Stok və qiymət tövsiyələri"
        subtitle="Satış dinamikası, marja, stok qalığı və trend siqnalları əsasında hesablanır. Tövsiyədir — qərar sizindir."
        actions={
          <Button className="h-12 flex items-center gap-2" onClick={() => void generate()} disabled={busy || !canEdit}>
            <RefreshCw size={16} className={busy ? "animate-spin" : ""} /> Yenidən hesabla
          </Button>
        }
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Aktiv tövsiyə" value={String(open.length)} note="baxılmayıb" />
        <StatCard label="Qəbul edilib" value={String(accepted.length)} note="təsdiqlənmiş" />
        <StatCard label="Orta etimad" value={open.length ? `${Math.round(open.reduce((s, r) => s + Number(r.confidence), 0) / open.length)}%` : "—"} note="hesablamanın etibarlılığı" />
      </div>

      <Notice>
        Hesablama deterministikdir: satış sürəti, marja və stok qalığı kodda hesablanır. AI yalnız izah mətnini yazır —
        uydurma rəqəm riski yoxdur.
      </Notice>

      {list.error && <ErrorNote message={list.error} />}
      {list.loading ? (
        <Loading />
      ) : open.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {open.map((row) => (
            <Card key={row.id}>
              <div className="flex items-start justify-between gap-3">
                <Badge tone={(kindTone[row.kind] as Tone) ?? "gray"}>{kindLabel[row.kind] ?? row.kind}</Badge>
                <span className="text-xs text-muted">bal {row.score} · {formatDate(row.created_at.slice(0, 10))}</span>
              </div>
              <h3 className="mt-3 text-lg font-semibold">{row.title}</h3>
              <p className="mt-2 text-sm text-muted">{row.rationale}</p>
              <p className="mt-3 rounded-xl bg-surface px-3 py-2 text-sm">{row.action}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button className="h-9 px-3 text-xs flex items-center gap-1.5" disabled={!canEdit} onClick={() => void setStatus(row.id, "accepted")}>
                  <Check size={14} /> Qəbul et
                </Button>
                <Button variant="secondary" className="h-9 px-3 text-xs flex items-center gap-1.5" disabled={!canEdit} onClick={() => void setStatus(row.id, "dismissed")}>
                  <X size={14} /> Rədd et
                </Button>
                <Button variant="secondary" className="h-9 px-3 text-xs flex items-center gap-1.5" onClick={() => void explainOne(row)}>
                  <Sparkles size={14} /> AI izahı
                </Button>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Empty
          title="Aktiv tövsiyə yoxdur"
          text="«Yenidən hesabla» düyməsini basın — sistem satış, marja və stok məlumatını təhlil edəcək."
          action={
            <Button onClick={() => void generate()} disabled={busy || !canEdit}>
              Hesabla
            </Button>
          }
        />
      )}

      {accepted.length > 0 && (
        <Card>
          <h2 className="text-lg font-semibold">Qəbul edilmiş tövsiyələr</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {accepted.map((row) => (
              <li key={row.id} className="flex items-start gap-2 text-muted">
                <Check size={16} className="mt-0.5 text-emerald-700" /> {row.title}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {explain && (
        <Modal title={explain.title} onClose={() => setExplain(null)}>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{explain.text}</p>
          {!explain.configured && (
            <div className="mt-4">
              <Notice tone="warn">AI modeli qoşulmayıb — göstərilən izah sistemdə hesablanmış məlumatlardan yığılıb.</Notice>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
