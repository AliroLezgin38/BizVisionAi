import { useState } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { Badge, Button, Card, PageHeader, Table } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, Select } from "../components/ui/State";
import { api } from "../lib/api";
import { formatDate } from "../lib/format";
import { useApi } from "../lib/useApi";
import { refLabels, refList, refOptions, refTones, useReference } from "../lib/reference";
import type { RolePermission } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";
import { useAuth } from "../lib/auth";

interface Member {
  id: string;
  role: string;
  created_at: string;
  user_id: string;
  email: string;
  full_name: string;
}

export default function Team() {
  const { role } = useAuth();
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ email: "", fullName: "", password: "", role: "viewer" });

  const members = useApi<{ members: Member[] }>("/team");
  const reference = useReference();
  const orgRoles = refOptions(reference.data?.groups, "org_roles");
  const roles = refLabels(orgRoles);
  const roleTone = refTones(orgRoles);
  const assignableRoles = refOptions(reference.data?.groups, "assignable_roles");
  const rolePermissions = refList<RolePermission>(reference.data?.groups, "role_permissions");
  const canManage = role === "owner";

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const result = await api.post<{ existingAccount: boolean }>("/team", form);
      setNotice(
        result.existingAccount
          ? "Bu e-poçtun artıq hesabı var idi: istifadəçi öz şifrəsi ilə daxil olub şirkətinizi yuxarıdakı siyahıdan seçəcək."
          : "Üzv əlavə edildi. E-poçt və müvəqqəti şifrəni ona ötürün.",
      );
      setShowForm(false);
      setForm({ email: "", fullName: "", password: "", role: "viewer" });
      members.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Əlavə olunmadı");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(id: string, newRole: string) {
    setError(null);
    try {
      await api.patch(`/team/${id}`, { role: newRole });
      members.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rol dəyişmədi");
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      await api.del(`/team/${id}`);
      members.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Silinmədi");
    }
  }

  return (
    <>
      <PageHeader
        title="Komanda"
        subtitle="Rollar: sahib (tam giriş), mühasib (maliyyə əməliyyatları), izləyici (yalnız oxuma)."
        actions={
          canManage && (
            <Button onClick={() => setShowForm(true)}>
              <UserPlus size={16} /> Üzv əlavə et
            </Button>
          )
        }
      />

      {error && <ErrorNote message={error} />}
      {notice && <Notice tone="success">{notice}</Notice>}
      <ReferenceNotice error={reference.error} />

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-medium tracking-tight">Üzvlər</h2>
          <Badge tone="gray">{members.data?.members.length ?? 0} istifadəçi</Badge>
        </div>
        <div className="mt-4">
          {members.loading ? (
            <Loading />
          ) : members.data?.members.length ? (
            <Table head={["Ad", "E-poçt", "Rol", "Qoşulma", ""]}>
              {members.data.members.map((member) => (
                <tr key={member.id}>
                  <td className="font-medium">{member.full_name}</td>
                  <td className="text-muted">{member.email}</td>
                  <td>
                    {canManage && member.role !== "owner" ? (
                      <select
                        value={member.role}
                        onChange={(event) => void changeRole(member.id, event.target.value)}
                        className="rounded-md border border-line px-2 py-1 text-xs"
                      >
                        {assignableRoles.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <Badge tone={(roleTone[member.role] as Tone) ?? "gray"}>{roles[member.role] ?? member.role}</Badge>
                    )}
                  </td>
                  <td className="text-muted">{formatDate(member.created_at.slice(0, 10))}</td>
                  <td>
                    {canManage && member.role !== "owner" && (
                      <button onClick={() => void remove(member.id)} className="text-muted hover:text-bad" aria-label="Sil">
                        <Trash2 size={16} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="Üzv yoxdur" />
          )}
        </div>
      </Card>

      <Card>
        <h2 className="text-base font-medium tracking-tight">İcazələr</h2>
        <div className="mt-3" />
        <Table head={["Əməliyyat", ...orgRoles.map((roleOption) => roleOption.label)]}>
          {rolePermissions.map((row) => (
            <tr key={row.action}>
              <td>{row.action}</td>
              {orgRoles.map((roleOption) => (
                <td key={roleOption.value}>{row[roleOption.value as keyof RolePermission] ? "✓" : "—"}</td>
              ))}
            </tr>
          ))}
        </Table>
      </Card>

      {showForm && (
        <Modal title="Komandaya üzv əlavə et" onClose={() => setShowForm(false)}>
          <form className="space-y-4" onSubmit={invite}>
            <Notice>İstifadəçi yoxdursa hesab avtomatik yaradılır; şifrəni ona təhlükəsiz kanalla ötürün.</Notice>
            <Input label="Ad, soyad" value={form.fullName} onChange={(v) => setForm({ ...form, fullName: v })} required />
            <Input label="E-poçt" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} required />
            <Input label="Müvəqqəti şifrə" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} hint="Ən azı 8 simvol, hərf və rəqəm birlikdə" required />
            <Select
              label="Rol"
              value={form.role}
              onChange={(v) => setForm({ ...form, role: v })}
              options={assignableRoles}
            />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowForm(false)}>
                Ləğv
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Əlavə olunur..." : "Əlavə et"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
