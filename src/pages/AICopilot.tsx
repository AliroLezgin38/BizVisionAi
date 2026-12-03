import { useEffect, useRef, useState } from "react";
import { Send, Sparkles } from "lucide-react";
import { AICard, Badge, Button, Card, PageHeader } from "../components/ui";
import { ErrorNote, Loading, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { useAsync } from "../lib/format";

interface Citation {
  title: string;
  source: string;
  snippet: string;
}

interface Message {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
}

interface AiStatus {
  configured: boolean;
  model: string | null;
  documents: number;
  chunks: number;
  dataResidencyNote: string;
}

const SUGGESTIONS = [
  "Bu ay ən çox gəlir gətirən məhsullar hansılardır?",
  "Vergi öhdəliklərim nə qədərdir və nə vaxt ödənilməlidir?",
  "Marjamı necə artıra bilərəm?",
  "Hansı məhsulda stok riski var?",
];

export default function AICopilot() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const endRef = useRef<HTMLDivElement>(null);

  const status = useAsync(() => api.get<AiStatus>("/ai/status"), []);
  const documents = useAsync(() => api.get<{ documents: { id: string; title: string; source: string; category: string; chunks: number }[] }>("/ai/documents"), []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setInput("");
    setError(null);
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setBusy(true);
    try {
      const result = await api.post<{ conversationId: string; answer: string; citations: Citation[] }>("/ai/chat", {
        question: text,
        conversationId,
      });
      setConversationId(result.conversationId);
      setMessages((prev) => [...prev, { role: "assistant", content: result.answer, citations: result.citations }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cavab alınmadı");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="AI köməkçi"
        subtitle="Rəqəmlər sistemdə hesablanır, model yalnız izah edir və mənbələrə istinad edir."
        actions={
          status.data && (
            <Badge tone={status.data.configured ? "green" : "purple"}>
              {status.data.configured ? `Model: ${status.data.model}` : "Lokal rejim"}
            </Badge>
          )
        }
      />

      {error && <ErrorNote message={error} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="flex min-h-[520px] flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto">
            {messages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center gap-4 py-10 text-center">
                <Sparkles size={36} className="text-ai-text" />
                <div>
                  <div className="text-lg font-semibold">Biznesiniz haqqında soruşun</div>
                  <div className="mt-1 text-sm text-muted">Cavablar sizin real göstəricilərinizə əsaslanır.</div>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((item) => (
                    <button
                      key={item}
                      onClick={() => void send(item)}
                      className="rounded-xl border border-line px-3 py-2 text-xs text-muted hover:border-brand hover:text-brand"
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message, index) => (
              <div key={index} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={
                    message.role === "user"
                      ? "max-w-[80%] rounded-2xl bg-brand px-4 py-3 text-sm text-white"
                      : "max-w-[85%] rounded-2xl bg-surface px-4 py-3 text-sm leading-relaxed"
                  }
                >
                  <div className="whitespace-pre-wrap">{message.content}</div>
                  {message.citations && message.citations.length > 0 && (
                    <div className="mt-3 space-y-1 border-t border-line pt-2 text-xs text-muted">
                      <div className="font-medium">Mənbələr</div>
                      {message.citations.map((citation, i) => (
                        <div key={i}>
                          [{i + 1}] {citation.title} — {citation.source}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {busy && (
              <div className="flex items-center gap-2 text-sm text-muted">
                <LoaderDot /> Cavab hazırlanır...
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="mt-4 flex items-end gap-2 border-t border-line pt-4"
            onSubmit={(event) => {
              event.preventDefault();
              void send(input);
            }}
          >
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(input);
                }
              }}
              rows={2}
              placeholder="Sualınızı yazın..."
              className="flex-1 resize-none rounded-xl border border-line px-4 py-3 text-sm outline-none focus:border-brand"
            />
            <Button type="submit" disabled={busy || !input.trim()} className="flex h-11 items-center gap-2">
              <Send size={16} /> Göndər
            </Button>
          </form>
        </Card>

        <div className="space-y-6">
          {status.data && (
            <AICard>
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-ai-text" />
                <span className="font-semibold">Mühərrik</span>
              </div>
              <p className="mt-3 text-sm text-muted">
                {status.data.configured
                  ? "Xarici model qoşulub; cavablar RAG konteksti və hesablanmış rəqəmlərlə məhdudlaşdırılır."
                  : "AI açarı qoşulmayıb. Sistem hesablanmış rəqəmləri struktur cavab kimi göstərir. AI_API_KEY əlavə etdikdə model aktivləşir."}
              </p>
              <p className="mt-2 text-xs text-muted">{status.data.dataResidencyNote}</p>
              <div className="mt-3 text-xs text-muted">
                Bilik bazası: {status.data.documents} sənəd, {status.data.chunks} parça
              </div>
            </AICard>
          )}

          <Card>
            <h2 className="text-lg font-semibold">Bilik bazası</h2>
            {documents.loading ? (
              <Loading label="Yüklənir..." />
            ) : (
              <ul className="mt-3 space-y-2 text-sm text-muted">
                {(documents.data?.documents ?? []).map((doc) => (
                  <li key={doc.id}>
                    <div className="font-medium text-ink">{doc.title}</div>
                    <div className="text-xs">
                      {doc.source} · {doc.chunks} parça
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4">
              <Notice>Vergi qaydaları və AZ qanun mətnləri RAG indeksindədir; cavablar mənbə ilə verilir.</Notice>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}

function LoaderDot() {
  return <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-brand" />;
}
