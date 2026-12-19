import { useEffect, useRef, useState } from "react";
import { useApi } from "../lib/useApi";
import { MessageSquarePlus, Send, Sparkles, Trash2 } from "lucide-react";
import { AICard, Badge, Button, Card, PageHeader } from "../components/ui";
import { ErrorNote, Loading, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";

interface Citation {
  title: string;
  source: string;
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


export default function AICopilot() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const endRef = useRef<HTMLDivElement>(null);

  const history = useApi<{ conversations: { id: string; title: string; created_at: string }[] }>("/ai/conversations");
  const status = useApi<AiStatus>("/ai/status");
  const documents = useApi<{ documents: { id: string; title: string; source: string; category: string; chunks: number }[] }>("/ai/documents");
  const suggestions = useApi<{ suggestions: string[] }>("/ai/suggestions");

  useEffect(() => {
    if (messages.length) endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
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
      if (!conversationId) history.reload();
      setConversationId(result.conversationId);
      setMessages((prev) => [...prev, { role: "assistant", content: result.answer, citations: result.citations }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cavab alınmadı");
    } finally {
      setBusy(false);
    }
  }

  function startNew() {
    setConversationId(undefined);
    setMessages([]);
    setError(null);
  }

  async function openConversation(id: string) {
    if (busy) return;
    const result = await api.get<{ messages: Message[] }>(`/ai/conversations/${id}/messages`);
    setConversationId(id);
    setMessages(result.messages);
    setError(null);
  }

  async function removeConversation(id: string) {
    await api.del(`/ai/conversations/${id}`);
    if (id === conversationId) startNew();
    history.reload();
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
                  {(suggestions.data?.suggestions ?? []).map((item) => (
                    <button
                      key={item}
                      onClick={() => void send(item)}
                      className="rounded-lg border border-line px-3 py-2 text-xs text-muted hover:border-accent hover:text-accent"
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
                      ? "max-w-[80%] rounded-xl bg-brand px-4 py-3 text-sm text-white"
                      : "max-w-[85%] rounded-xl bg-surface px-4 py-3 text-sm leading-relaxed"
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
              aria-label="Sualınız"
              className="min-w-0 flex-1 resize-none rounded-lg border border-line px-4 py-3 text-sm outline-none focus:border-accent"
            />
            <Button type="submit" disabled={busy || !input.trim()} className="w-11 shrink-0 !px-0 sm:w-auto sm:!px-5">
              <Send size={16} className="shrink-0" aria-hidden /> <span className="sr-only sm:not-sr-only">Göndər</span>
            </Button>
          </form>
        </Card>

        <div className="space-y-6">
          <Card>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-medium tracking-tight">Söhbətlər</h2>
              <Button variant="secondary" className="h-9 px-3 text-xs" onClick={startNew} disabled={busy}>
                <MessageSquarePlus size={14} /> Yeni
              </Button>
            </div>
            {history.data?.conversations.length ? (
              <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto">
                {history.data.conversations.map((item) => (
                  <li key={item.id} className={`flex items-center gap-2 rounded-md px-2 ${item.id === conversationId ? "bg-accent-soft" : "hover:bg-surface"}`}>
                    <button onClick={() => void openConversation(item.id)} className="min-w-0 flex-1 py-2 text-left">
                      <span className="block truncate text-sm">{item.title}</span>
                      <span className="text-xs text-muted">{formatDate(item.created_at)}</span>
                    </button>
                    <button onClick={() => void removeConversation(item.id)} className="text-muted hover:text-bad" aria-label="Söhbəti sil">
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-muted">Hələ söhbət yoxdur.</p>
            )}
          </Card>

          {status.data && (
            <AICard>
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-ai-text" />
                <span className="font-semibold">Mühərrik</span>
              </div>
              <p className="mt-3 text-sm text-muted">
                {status.data.configured
                  ? "Xarici model qoşulub; cavablar RAG konteksti və hesablanmış rəqəmlərlə məhdudlaşdırılır."
                  : "Xarici AI modeli qoşulmayıb. Köməkçi suallarınıza sistemdə hesablanmış rəqəmlərlə cavab verir."}
              </p>
              <p className="mt-2 text-xs text-muted">{status.data.dataResidencyNote}</p>
              <div className="mt-3 text-xs text-muted">
                Bilik bazası: {status.data.documents} sənəd, {status.data.chunks} parça
              </div>
            </AICard>
          )}

          <Card>
            <h2 className="text-base font-medium tracking-tight">Bilik bazası</h2>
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
              <Notice>Vergi qaydaları və AZ qanun mətnləri RAG indeksindədir; cavablar mənbə ilə verilir və məsləhət xarakteri daşıyır.</Notice>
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
