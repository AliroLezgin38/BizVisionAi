import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, Card } from "../components/ui";
import { ErrorNote, Input, Notice } from "../components/ui/State";
import { api } from "../lib/api";

/** Landing page of the link in the password-reset e-mail. */
export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post("/auth/reset", { token, password });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Şifrə dəyişmədi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-4">
      <Card>
        <h1 className="text-2xl font-semibold">Yeni şifrə</h1>
        {done ? (
          <div className="mt-4 space-y-4">
            <Notice tone="success">Şifrəniz yeniləndi.</Notice>
            <Link to="/login" className="inline-block font-medium text-accent">
              Daxil ol
            </Link>
          </div>
        ) : token ? (
          <form className="mt-4 space-y-4" onSubmit={submit}>
            {error && <ErrorNote message={error} />}
            <Input label="Yeni şifrə" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint="Ən azı 8 simvol, hərf və rəqəm birlikdə" required />
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Yadda saxlanılır..." : "Şifrəni dəyiş"}
            </Button>
          </form>
        ) : (
          <div className="mt-4">
            <ErrorNote message="Keçid natamamdır. E-poçtdakı keçidi tam açın." />
          </div>
        )}
      </Card>
    </div>
  );
}
