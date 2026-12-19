import { useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { Badge, Button, Card, PageHeader, Table, Toggle } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Input, Modal, Notice } from "../components/ui/State";
import { api, download } from "../lib/api";
import { formatDate, todayIso } from "../lib/format";
import { useApi } from "../lib/useApi";
import { CompanyForm } from "./OrgSetup";
import { useAuth } from "../lib/auth";
import { refLabels, refList, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

function AuditLog() {
  const log = useApi<{ entries: { id: string; action: string; entity: string; created_at: string }[] }>("/compliance/audit");
  const entries = log.data?.entries ?? [];
  return (
    <Card>
      <h2 className="text-[17px] font-medium tracking-tight">Əməliyyat jurnalı</h2>
      <p className="mt-1 text-sm text-muted">Şirkətinizdə edilən son dəyişikliklər.</p>
      <div className="mt-4 max-h-80 overflow-y-auto">
        {log.error ? (
          <ErrorNote message={log.error} />
        ) : entries.length ? (
          <Table head={["Tarix", "Əməliyyat", "Obyekt"]}>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="whitespace-nowrap text-muted">{formatDate(entry.created_at)}</td>
                <td className="font-mono text-xs">{entry.action}</td>
                <td className="text-muted">{entry.entity}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty title="Hələ qeyd yoxdur" />
        )}
      </div>
    </Card>
  );
}

export default function Settings() {
  const { user, org, role, profile, canEdit, refresh, logout } = useAuth();
  const reference = useReference();
  const orgRoles = refOptions(reference.data?.groups, "org_roles");
  const roleLabel = refLabels(orgRoles);
  const roleTone = refTones(orgRoles);
  const privacyNotes = refList<{ value: string; label: string }>(reference.data?.groups, "privacy_notes");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "" });
  const [addingCompany, setAddingCompany] = useState(false);
  const [busy, setBusy] = useState(false);

  async function exportData() {
    setError(null);
    try {
      await download("/compliance/export", `bizvision-export-${todayIso()}.json`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "İxrac alınmadı");
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.post("/account/password", passwords);
      setPasswords({ currentPassword: "", newPassword: "" });
      setNotice("Şifrə dəyişdirildi. Digər cihazlarda hesabdan çıxış edildi.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Şifrə dəyişmədi");
    }
  }

  async function setReminders(email: boolean) {
    await api.patch("/profile/reminders", { email });
    await refresh();
  }

  async function deleteAccount() {
    if (confirmation !== "SİL") return;
    setBusy(true);
    setError(null);
    try {
      await api.del("/compliance/account", { confirmation: "SİL" });
      // Returns to another company of this person, or to the sign-in page.
      window.location.assign("/");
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
          <h2 className="text-[17px] font-medium tracking-tight">Hesab</h2>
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
          <div className="mt-5 flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => void logout()}>
              Çıxış et
            </Button>
            <Button variant="secondary" onClick={() => setAddingCompany(true)}>
              Yeni şirkət əlavə et
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="text-[17px] font-medium tracking-tight">Məlumatların ixracı</h2>
          <p className="mt-2 text-sm text-muted">
            Fərdi məlumatlar haqqında qanunun (998-IIIQ) tələblərinə uyğun olaraq bütün məlumatlarınızı JSON formatında yükləyə
            bilərsiniz: profil, satışlar, xərclər, qaimələr, müqavilələr, kontragentlər, öhdəliklər.
          </p>
          <div className="mt-4">
            <Button variant="secondary" disabled={role !== "owner"} onClick={() => void exportData()}>
              <Download size={16} /> JSON yüklə
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="text-[17px] font-medium tracking-tight">Şifrəni dəyiş</h2>
          <form className="mt-3 space-y-3" onSubmit={changePassword}>
            <Input label="Cari şifrə" type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(v) => setPasswords({ ...passwords, currentPassword: v })} required />
            <Input label="Yeni şifrə" type="password" autoComplete="new-password" value={passwords.newPassword} onChange={(v) => setPasswords({ ...passwords, newPassword: v })} hint="Ən azı 8 simvol, hərf və rəqəm birlikdə" required />
            <Button type="submit">Dəyiş</Button>
          </form>
        </Card>

        <Card>
          <h2 className="text-[17px] font-medium tracking-tight">Vergi xatırlatmaları</h2>
          <p className="mt-2 text-sm text-muted">
            Son tarixə 7 gün, 1 gün qalmış və həmin gün bildiriş gəlir. E-poçt nüsxəsi {profile?.email || "profildə göstərilən ünvana"}{" "}
            göndərilir.
          </p>
          <div className="mt-4 flex items-center justify-between gap-3 text-sm font-medium">
            E-poçtla xatırlat
            {canEdit ? (
              <Toggle label="E-poçtla xatırlat" defaultOn={profile?.email_reminders !== false} onChange={(on) => void setReminders(on)} />
            ) : (
              <span className="text-muted">{profile?.email_reminders !== false ? "Aktivdir" : "Söndürülüb"}</span>
            )}
          </div>
        </Card>

        <Card>
          <h2 className="text-[17px] font-medium tracking-tight text-bad">Hesabın silinməsi</h2>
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

      {role === "owner" && <AuditLog />}

      {addingCompany && (
        <Modal title="Yeni şirkət" onClose={() => setAddingCompany(false)}>
          <CompanyForm />
        </Modal>
      )}

      <Card>
        <h2 className="text-[17px] font-medium tracking-tight">Məxfilik və razılıq</h2>
        <ul className="mt-3 space-y-2 text-sm text-muted">
          {privacyNotes.map((note) => (
            <li key={note.value}>• {note.label}</li>
          ))}
        </ul>
      </Card>
    </>
  );
}
