import { useState } from "react";
import { MessageSquare } from "lucide-react";
import { api } from "../../lib/api";
import { Button } from "../ui/Button";
import { ErrorNote, Modal, Notice, TextArea } from "../ui/State";

/** Feedback form reachable from every page; messages go to the platform team. */
export function FeedbackButton({ page }: { page: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setState("idle");
    setError(null);
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setState("busy");
    setError(null);
    try {
      await api.post("/feedback", { page, message });
      setMessage("");
      setState("sent");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Göndərilmədi");
      setState("idle");
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="Rəy bildir"
        className="fixed bottom-4 right-4 z-20 flex items-center gap-2 rounded-full border border-line bg-white p-3 sm:px-4 sm:py-2.5 text-sm font-medium shadow-lg hover:bg-surface"
      >
        <MessageSquare size={16} className="text-brand" /> <span className="hidden sm:inline">Rəy bildir</span>
      </button>
      {open && (
        <Modal title="Rəyiniz" onClose={close}>
          {state === "sent" ? (
            <div className="space-y-4">
              <Notice tone="success">Rəyiniz komandaya çatdı. Təşəkkür edirik!</Notice>
              <div className="flex justify-end">
                <Button onClick={close}>Bağla</Button>
              </div>
            </div>
          ) : (
            <form className="space-y-4" onSubmit={send}>
              {error && <ErrorNote message={error} />}
              <TextArea label="Nə çatışmır və ya nə işləmir?" value={message} onChange={setMessage} rows={4} />
              <div className="flex justify-end gap-3">
                <Button type="button" variant="secondary" onClick={close}>
                  Ləğv
                </Button>
                <Button type="submit" disabled={state === "busy" || message.trim().length < 2}>
                  Göndər
                </Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
