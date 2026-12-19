import { useState } from "react";
import { useApi } from "../lib/useApi";
import { Check, CreditCard } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Badge, Button, Card, PageHeader, Table } from "../components/ui";
import { Empty, ErrorNote, Loading, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { azn, formatDate } from "../lib/format";
import { useAuth } from "../lib/auth";

interface Plan {
  id: string;
  name: string;
  priceAzn: number;
  features: string[];
}

interface Subscription {
  plan: string;
  status: string;
  current_period_end: string | null;
  provider: string | null;
}

interface Payment {
  id: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  paid_at: string | null;
}

const STATUS: Record<string, string> = {
  active: "aktiv",
  trialing: "sınaq dövrü",
  expired: "müddəti bitib",
  paid: "ödənilib",
  pending: "gözləyir",
  failed: "alınmadı",
};

export default function Billing() {
  const { refresh, role } = useAuth();
  const [params] = useSearchParams();
  const payment = params.get("payment");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const data = useApi<{ subscription: Subscription | null; payments: Payment[]; billingConfigured: boolean; manualActivation: boolean; plans: Plan[] }>("/billing/subscription");

  async function checkout(plan: string) {
    setError(null);
    setBusy(plan);
    try {
      const result = await api.post<{ redirectUrl: string }>("/billing/checkout", { plan });
      window.location.assign(result.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ödəniş başlamadı");
    } finally {
      setBusy(null);
    }
  }

  async function devActivate(plan: string) {
    setError(null);
    setBusy(plan);
    try {
      await api.post("/billing/dev-activate", { plan });
      data.reload();
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Aktivləşmədi");
    } finally {
      setBusy(null);
    }
  }

  const subscription = data.data?.subscription;

  return (
    <>
      <PageHeader
        title="Abunəlik və ödənişlər"
        subtitle="Planınız, kartla ödəniş və ödəniş tarixçəsi."
        actions={
          subscription && (
            <Badge tone={subscription.status === "active" ? "green" : "amber"}>
              <span className="capitalize">{subscription.plan}</span> · {STATUS[subscription.status] ?? subscription.status}
            </Badge>
          )
        }
      />

      {(error ?? data.error) && <ErrorNote message={error ?? data.error ?? ""} />}
      {payment === "success" && <Notice tone="success">Ödəniş qəbul edildi. Plan bankın təsdiqindən sonra bir neçə dəqiqəyə aktivləşir.</Notice>}
      {payment === "error" && <Notice tone="warn">Ödəniş tamamlanmadı. Kartınızdan məbləğ tutulmayıbsa, yenidən cəhd edin.</Notice>}
      {data.data && !data.data.billingConfigured && (
        <Notice tone="warn">
          Kartla onlayn ödəniş hələ qoşulmayıb. Planı dəyişmək üçün «Rəy bildir» düyməsi ilə bizə yazın.
        </Notice>
      )}

      {subscription?.current_period_end && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm text-muted">Cari plan</div>
              <div className="mt-1 text-2xl font-medium capitalize tracking-tight">{subscription.plan}</div>
            </div>
            <div className="text-sm text-muted">
              Dövrün sonu: <b className="text-ink">{formatDate(subscription.current_period_end.slice(0, 10))}</b>
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        {(data.data?.plans ?? []).map((plan) => {
          const active = subscription?.plan === plan.id;
          return (
            <Card key={plan.id} className={active ? "border-accent" : undefined}>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-medium tracking-tight">{plan.name}</h2>
                {active && <Badge tone="blue">Cari plan</Badge>}
              </div>
              <div className="mt-3 text-3xl font-semibold">
                {azn(plan.priceAzn)}
                <span className="text-sm font-normal text-muted"> /ay</span>
              </div>
              <ul className="mt-4 space-y-2 text-sm text-muted">
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check size={15} className="mt-0.5 text-ok" /> {feature}
                  </li>
                ))}
              </ul>
              <div className="mt-5 space-y-2">
                <Button
                  className="w-full flex items-center justify-center gap-2"
                  disabled={busy !== null || !data.data?.billingConfigured || role !== "owner"}
                  onClick={() => void checkout(plan.id)}
                >
                  <CreditCard size={16} /> {active ? "Planı yenilə" : "Seç"}
                </Button>
                {data.data?.manualActivation && (
                  <button
                    onClick={() => void devActivate(plan.id)}
                    disabled={busy === plan.id}
                    className="w-full text-xs text-muted underline hover:text-ink"
                  >
                    Test üçün aktivləşdir (yalnız development)
                  </button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      <Card>
        <h2 className="text-[17px] font-medium tracking-tight">Ödəniş tarixçəsi</h2>
        <div className="mt-4">
          {data.loading ? (
            <Loading />
          ) : data.data?.payments.length ? (
            <Table head={["Tarix", "Məbləğ", "Provayder", "Status"]}>
              {data.data.payments.map((row) => (
                <tr key={row.id}>
                  <td className="text-muted">{row.paid_at ? formatDate(row.paid_at.slice(0, 10)) : "—"}</td>
                  <td>{azn(row.amount)}</td>
                  <td>{row.provider}</td>
                  <td>
                    <Badge tone={row.status === "paid" ? "green" : row.status === "failed" ? "amber" : "gray"}>{STATUS[row.status] ?? row.status}</Badge>
                  </td>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty title="Ödəniş yoxdur" text="Abunəlik ödənişləri burada görünəcək." />
          )}
        </div>
      </Card>
    </>
  );
}
