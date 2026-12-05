import { useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { Badge, Button, Card, PageHeader } from "../components/ui";
import type { Tone } from "../components/ui";
import { ErrorNote, Input, Notice, TextArea } from "../components/ui/State";
import { api, download } from "../lib/api";
import { useAuth } from "../lib/auth";
import { refLabels, refList, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

export default function Settings() {
  const { user, org, role, logout } = useAuth();
  const reference = useReference();
  const orgRoles = refOptions(reference.data?.groups, "org_roles");
  const roleLabel = refLabels(orgRoles);
  const roleTone = refTones(orgRoles);
  const privacyNotes = refList<{ value: string; label: string }>(reference.data?.groups, "privacy_notes");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  async function exportData() {
    setError(null);
    try {
      await download("/compliance/export", `bizvision-export-${new Date().toISOString().slice(0, 10)}.json`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "İxrac alınmadı");
    }
  }

  async function sendFeedback(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.post("/feedback", { page: "settings", message: feedback });
      setFeedback("");
      setNotice("Rəyiniz göndərildi. Təşəkkür edirik!");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Göndərilmədi");
    }
  }

  async function deleteAccount() {
    if (confirmation !== "SİL") return;
    setBusy(true);
    setError(null);
    try {
      await api.del("/compliance/account", { confirmation: "SİL" });
      await logout();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Silinmədi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Tənzimləmələr" subtitle="Hesab, məlumatların idarəsi və uyğunluq (998-IIIQ)." />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-xl font-semibold">Hesab</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Ad</dt>
              <dd className="font-medium">{user?.full_name}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">E-poçt</dt>
              <dd className="font-medium">{user?.email}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Təşkilat</dt>
              <dd className="font-medium">{org?.name}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">Rol</dt>
              <dd>
                <Badge tone={(roleTone[role] as Tone) ?? "blue"}>{roleLabel[role] ?? role}</Badge>
              </dd>
            </div>
          </dl>
          <div className="mt-5">
            <Button variant="secondary" onClick={() => void logout()}>
              Çıxış et
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="text-xl font-semibold">Məlumatların ixracı</h2>
          <p className="mt-2 text-sm text-muted">
            Fərdi məlumatlar haqqında qanunun (998-IIIQ) tələblərinə uyğun olaraq bütün məlumatlarınızı JSON formatında yükləyə
            bilərsiniz: profil, satışlar, xərclər, qaimələr, müqavilələr, kontragentlər, öhdəliklər.
          </p>
          <div className="mt-4">
            <Button variant="secondary" className="flex items-center gap-2" onClick={() => void exportData()}>
              <Download size={16} /> JSON yüklə
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="text-xl font-semibold">Rəy və dəstək</h2>
          <form className="mt-3 space-y-3" onSubmit={sendFeedback}>
            <TextArea label="Rəyiniz" value={feedback} onChange={setFeedback} rows={3} placeholder="Nəyi yaxşılaşdırmaq olar?" />
            <Button type="submit" disabled={feedback.trim().length < 2}>
              Göndər
            </Button>
          </form>
        </Card>

        <Card>
          <h2 className="text-xl font-semibold text-red-700">Hesabın silinməsi</h2>
          <p className="mt-2 text-sm text-muted">
            Bu əməliyyat təşkilatın bütün məlumatlarını (satış, qaimə, müqavilə, öhdəlik) geri qaytarılmadan silir. Təsdiq üçün{" "}
            <b>SİL</b> yazın.
          </p>
          <div className="mt-3 space-y-3">
            <Input label="Təsdiq" value={confirmation} onChange={setConfirmation} placeholder="SİL" />
            <Button
              className="flex items-center gap-2"
              disabled={confirmation !== "SİL" || busy || role !== "owner"}
              onClick={() => void deleteAccount()}
            >
              <Trash2 size={16} /> {busy ? "Silinir..." : "Hesabı sil"}
            </Button>
            {role !== "owner" && <Notice tone="warn">Yalnız sahib rolu hesabı silə bilər.</Notice>}
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="text-xl font-semibold">Məxfilik və razılıq</h2>
        <ul className="mt-3 space-y-2 text-sm text-muted">
          {privacyNotes.map((note) => (
            <li key={note.value}>• {note.label}</li>
          ))}
        </ul>
      </Card>
    </>
  );
}
