import { useState } from "react";
import { api } from "../lib/api";
import { fromInput } from "../lib/format";
import { useApi } from "../lib/useApi";
import { Button } from "./ui/Button";
import { ErrorNote, Input, Loading, Modal, Notice, TextArea } from "./ui/State";

interface FormProps {
  onClose: () => void;
  onSaved: () => void;
}

/** Submits a draft and closes the dialog, or shows why it was refused. */
function useDraft({ onClose, onSaved }: FormProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(path: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      await api.post(path, body);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Yadda saxlanmadı");
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

function Actions({ busy, onClose }: { busy: boolean; onClose: () => void }) {
  return (
    <div className="flex justify-end gap-3">
      <Button type="button" variant="secondary" onClick={onClose}>
        Ləğv
      </Button>
      <Button type="submit" disabled={busy}>
        {busy ? "Göndərilir..." : "Təsdiqə göndər"}
      </Button>
    </div>
  );
}

const NOTE = "Yeni versiya «gözləyir» statusu ilə saxlanılır və yalnız təsdiqdən sonra istifadəyə keçir.";

interface RuleSummary {
  code: string;
  name: string;
  rate: number;
  due_day: number;
  legal_ref: string;
}

export function NewRuleVersion({ rule, ...props }: FormProps & { rule: RuleSummary }) {
  const { busy, error, submit } = useDraft(props);
  const [form, setForm] = useState({ rate: String(rule.rate), dueDay: String(rule.due_day), legalRef: rule.legal_ref, notes: "" });
  return (
    <Modal title={`${rule.name} — yeni versiya`} onClose={props.onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit("/tax/rules", { code: rule.code, rate: fromInput(form.rate), dueDay: Number(form.dueDay), legalRef: form.legalRef, notes: form.notes });
        }}
      >
        {error && <ErrorNote message={error} />}
        <Notice>{NOTE}</Notice>
        <div className="grid grid-cols-2 gap-4">
          <Input label="Dərəcə (%)" type="number" min={0} step="0.01" value={form.rate} onChange={(v) => setForm({ ...form, rate: v })} required />
          <Input label="Ayın son günü" type="number" min={1} step="1" value={form.dueDay} onChange={(v) => setForm({ ...form, dueDay: v })} required />
        </div>
        <Input label="Hüquqi əsas" value={form.legalRef} onChange={(v) => setForm({ ...form, legalRef: v })} required />
        <TextArea label="Dəyişikliyin səbəbi" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} rows={2} />
        <Actions busy={busy} onClose={props.onClose} />
      </form>
    </Modal>
  );
}

interface TemplateDetails {
  template: { code: string; name: string; body_md: string; legal_ref: string };
  variables: string[];
}

export function NewTemplateVersion({ code, ...props }: FormProps & { code: string }) {
  const { data, error } = useApi<TemplateDetails>(`/contracts/templates/${code}`);
  return (
    <Modal title="Şablonun yeni versiyası" onClose={props.onClose} wide>
      {error && <ErrorNote message={error} />}
      {data ? <TemplateFields details={data} {...props} /> : !error && <Loading />}
    </Modal>
  );
}

function TemplateFields({ details, ...props }: FormProps & { details: TemplateDetails }) {
  const { busy, error, submit } = useDraft(props);
  const { template, variables } = details;
  const [form, setForm] = useState({ name: template.name, body: template.body_md, legalRef: template.legal_ref });
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit("/contracts/templates", { code: template.code, ...form });
      }}
    >
      {error && <ErrorNote message={error} />}
      <Notice>{NOTE}</Notice>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Ad" value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
        <Input label="Hüquqi əsas" value={form.legalRef} onChange={(v) => setForm({ ...form, legalRef: v })} />
      </div>
      <TextArea label="Mətn" value={form.body} onChange={(v) => setForm({ ...form, body: v })} rows={16} />
      <p className="text-xs text-muted">Dəyişənlər: {variables.map((name) => `{{${name}}}`).join(", ")}</p>
      <Actions busy={busy} onClose={props.onClose} />
    </form>
  );
}
