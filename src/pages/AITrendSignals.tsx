import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus, RefreshCw, Sparkles } from "lucide-react";
import { AICard, Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { useApi } from "../lib/useApi";
import { refLabels, refOptions, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface Signal {
  id: string;
  category: string;
  keyword: string;
  source: string;
  direction: "up" | "down" | "flat";
  score: number;
  captured_at: string;
  meta: string;
}

interface AiStatus {
  configured: boolean;
  model: string | null;
  embedModel: string;
  documents: number;
  chunks: number;
  dataResidencyNote: string;
}

const directionIcon = {
  up: <ArrowUpRight size={16} className="text-emerald-700" />,
  down: <ArrowDownRight size={16} className="text-red-600" />,
  flat: <Minus size={16} className="text-muted" />,
};

const SOURCE_LABEL: Record<string, string> = {
  internal_sales: "Öz satışlarınız",
  google_trends: "Google Trends (AZ)",
  manual: "Əl ilə",
};

export default function AITrendSignals() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [manual, setManual] = useState({ keyword: "", category: "", direction: "up", score: "60" });

  const signals = useApi<{ signals: Signal[]; provider: string }>("/trends/signals");
  const status = useApi<AiStatus>("/ai/status");
  const reference = useReference();
  const trendDirections = refOptions(reference.data?.groups, "trend_directions");
  const directionLabel = refLabels(trendDirections);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.post<{ collected: number }>("/trends/refresh");
      setNotice(`${result.collected} siqnal toplandı.`);
      signals.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Siqnallar yenilənmədi");
    } finally {
      setBusy(false);
    }
  }

  async function addManual(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.post("/trends/import", {
        signals: [
          {
            keyword: manual.keyword,
            category: manual.category,
            direction: manual.direction,
            score: Number(manual.score) || 50,
          },
        ],
      });
      setShowImport(false);
      setManual({ keyword: "", category: "", direction: "up", score: "60" });
      signals.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Siqnal əlavə olunmadı");
    }
  }

  const list = signals.data?.signals ?? [];
  const rising = list.filter((s) => s.direction === "up").length;
  const avg = list.length ? Math.round(list.reduce((sum, s) => sum + Number(s.score), 0) / list.length) : 0;

  return (
    <>
      <PageHeader
        title="AI trend siqnalları"
        subtitle="Daxili satış dinamikası və ya bazar provayderi əsasında tələb siqnalları."
        actions={
          <>
            <Button variant="secondary" className="h-12" onClick={() => setShowImport(true)}>
              Siqnal əlavə et
            </Button>
            <Button className="h-12 flex items-center gap-2" onClick={() => void refresh()} disabled={busy}>
              <RefreshCw size={16} className={busy ? "animate-spin" : ""} /> Yenilə
            </Button>
          </>
        }
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Siqnal sayı" value={String(list.length)} note={`mənbə: ${signals.data?.provider ?? "—"}`} />
        <StatCard label="Yüksələn kateqoriya" value={String(rising)} note="tələb artımı" />
        <StatCard label="Orta bal" value={String(avg)} note="0–100 şkalası" />
      </div>

      {status.data && (
        <AICard>
          <div className="flex flex-wrap items-center gap-3">
            <Sparkles size={22} className="text-ai-text" />
            <span className="font-semibold">AI mühərriki</span>
            <Badge tone={status.data.configured ? "green" : "purple"}>
              {status.data.configured ? `Model: ${status.data.model}` : "Lokal rejim"}
            </Badge>
          </div>
          <p className="mt-3 text-sm text-muted">
            {status.data.configured
              ? "Xarici model qoşulub. Bütün rəqəmlər kodda hesablanır, model yalnız izah yazır."
              : "AI açarı qoşulmayıb — tövsiyələr deterministik qaydalarla hesablanır. AI_API_KEY əlavə etdikdə izahlar model tərəfindən yazılacaq."}
          </p>
          <p className="mt-2 text-xs text-muted">{status.data.dataResidencyNote}</p>
        </AICard>
      )}

      <Card>
        <h2 className="text-xl font-semibold">Toplanmış siqnallar</h2>
        <div className="mt-4">
          {signals.loading ? (
            <Loading />
          ) : list.length ? (
            <Table head={["Kateqoriya", "Açar söz", "İstiqamət", "Bal", "Mənbə", "Tarix"]}>
              {list.map((row) => (
                <tr key={row.id}>
                  <td className="font-medium">{row.category}</td>
                  <td>{row.keyword}</td>
                  <td>
                    <span className="inline-flex items-center gap-1.5">
                      {directionIcon[row.direction]} {directionLabel[row.direction]}
                    </span>
                  </td>
                  <td>{row.score}</td>
                  <td className="text-muted">{SOURCE_LABEL[row.source] ?? row.source}</td>
                  <td className="whitespace-nowrap text-muted">{formatDate(row.captured_at.slice(0, 10))}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="Siqnal yoxdur" text="«Yenilə» düyməsi ilə daxili satış məlumatından siqnal çıxarın." />
          )}
        </div>
      </Card>

      {showImport && (
        <Modal title="Əl ilə siqnal" onClose={() => setShowImport(false)}>
          <form className="space-y-4" onSubmit={addManual}>
            <Input label="Açar söz" value={manual.keyword} onChange={(v) => setManual({ ...manual, keyword: v })} required />
            <Input label="Kateqoriya" value={manual.category} onChange={(v) => setManual({ ...manual, category: v })} />
            <div className="grid grid-cols-2 gap-4">
              <label className="block">
                <span className="mb-2 block text-sm font-medium">İstiqamət</span>
                <select
                  className="h-12 w-full rounded-xl border border-line px-4 text-sm"
                  value={manual.direction}
                  onChange={(e) => setManual({ ...manual, direction: e.target.value })}
                >
                  {trendDirections.length === 0 && <option value="">Yüklənir…</option>}
                  {trendDirections.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <Input label="Bal (0–100)" type="number" min={0} value={manual.score} onChange={(v) => setManual({ ...manual, score: v })} />
            </div>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowImport(false)}>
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
