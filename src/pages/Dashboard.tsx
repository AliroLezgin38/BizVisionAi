import { ArrowUpRight, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { AICard, Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import { Empty, ErrorNote, Loading } from "../components/ui/State";
import { LineArea } from "../components/charts";
import { api } from "../lib/api";
import { azn, formatDate, MONTHS_SHORT, percent, useAsync } from "../lib/format";
import { useAuth } from "../lib/auth";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import type { Tone } from "../components/ui";

interface Summary {
  revenue: number;
  vat: number;
  expenses: number;
  cogs: number;
  grossProfit: number;
  taxEstimate: number;
  netProfit: number;
  margin: number;
  orders: number;
  averageOrder: number;
  change: { revenue: number; netProfit: number; margin: number };
}

interface DashboardData {
  summary: Summary;
  months: { month: string; net: number; vat: number; expense: number; profit: number }[];
  obligations: { id: string; title: string; due_date: string; amount_due: number; status: string }[];
  recent: { id: string; occurred_on: string; customer_name: string; product_name: string; amount: number; status: string }[];
  topRecommendation: { id: string; title: string; action: string } | null;
}

export default function Dashboard() {
  const { user, profile } = useAuth();
  const { data, error, loading } = useAsync<DashboardData>(async () => {
    const [summary, monthly, dashboard, recommendations] = await Promise.all([
      api.get<{ summary: Summary }>("/analytics/summary"),
      api.get<{ months: DashboardData["months"] }>("/analytics/monthly?months=6"),
      api.get<{ obligations: DashboardData["obligations"]; recentSales: DashboardData["recent"] }>("/dashboard"),
      api.get<{ recommendations: { id: string; title: string; action: string }[] }>("/recommendations"),
    ]);
    return {
      summary: summary.summary,
      months: monthly.months,
      obligations: dashboard.obligations,
      recent: dashboard.recentSales,
      topRecommendation: recommendations.recommendations[0] ?? null,
    };
  }, []);
  const reference = useReference();
  const saleStatuses = refOptions(reference.data?.groups, "sale_statuses");
  const saleStatusLabel = refLabels(saleStatuses);
  const saleStatusTone = refTones(saleStatuses);

  if (loading) return <Loading />;
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Empty title="Məlumat yoxdur" />;

  const { summary, months } = data;
  const next = data.obligations[0];
  const firstName = (user?.full_name ?? "").split(" ")[0];
  const series = months.map((m) => Math.round(m.net / 100));
  const max = Math.max(...series, 10) * 1.15;
  const labels = months.map((m) => MONTHS_SHORT[Number(m.month.slice(5, 7)) - 1] ?? m.month);
  const ticks = [0.8, 0.6, 0.4, 0.2].map((k) => `${Math.round((max * k) / 1000)}k`);

  return (
    <>
      <PageHeader
        title={`Salam, ${firstName || "sahibkar"}`}
        subtitle={profile ? `${profile.legal_name} · VÖEN ${profile.voen}` : "Biznesinizə birlikdə baxaq."}
        actions={
          <>
            <Link
              to="/reports"
              className="flex h-12 items-center gap-2 rounded-xl border border-line bg-white px-5 text-sm font-medium"
            >
              Hesabatlar
            </Link>
            <Link to="/invoices">
              <Button arrow className="h-12">
                Qaimə yarat
              </Button>
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-6">
        <StatCard label="Ümumi satış" value={azn(summary.revenue)} strong={percent(summary.change.revenue)} note="əvvəlki dövrə nəzərən" />
        <StatCard label="Xərclər" value={azn(summary.expenses)} strong={`${summary.orders} satış`} note="cari dövr" />
        <StatCard label="Xalis mənfəət" value={azn(summary.netProfit)} strong={percent(summary.change.netProfit)} note="vergi sonrası" />
        <StatCard label="Mənfəət marjası" value={`${summary.margin}%`} strong={percent(summary.change.margin)} note="əvvəlki dövrə nəzərən" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">Satış dinamikası</h2>
                <p className="mt-1 text-sm text-muted">Son 6 ay üzrə net satış (AZN)</p>
              </div>
              <Badge tone="blue" className="px-3 py-2">
                Satış
              </Badge>
            </div>
            {series.length > 1 ? (
              <LineArea className="mt-6" series={series} min={0} max={Math.ceil(max)} ticks={ticks} labels={labels} />
            ) : (
              <div className="mt-6">
                <Empty title="Hələ kifayət qədər data yoxdur" text="Satış idxal etdikdən sonra dinamika burada görünəcək." />
              </div>
            )}
          </Card>

          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-semibold">Son satışlar</h2>
              <Link
                to="/sales"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
              >
                Hamısına bax
              </Link>
            </div>
            <div className="mt-4">
              {data.recent.length ? (
                <Table head={["Müştəri", "Məhsul", "Məbləğ", "Status"]}>
                  {data.recent.map((sale) => (
                    <tr key={sale.id}>
                      <td className="font-medium">{sale.customer_name || "—"}</td>
                      <td className="text-muted">{sale.product_name}</td>
                      <td>{azn(sale.amount)}</td>
                      <td>
                        <Badge tone={(saleStatusTone[sale.status] as Tone) ?? "gray"}>
                          {saleStatusLabel[sale.status] ?? sale.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <Empty title="Satış qeydi yoxdur" text="CSV/Excel idxal edin və ya əl ilə satış əlavə edin." />
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <AICard>
            <div className="flex items-center gap-3">
              <Sparkles size={22} className="text-ai-text" />
              <span className="font-semibold">AI biznes köməkçisi</span>
              <Badge tone="purple">YENİ</Badge>
            </div>
            <h3 className="mt-5 text-2xl font-semibold">{summary.netProfit >= 0 ? "Mənfəət müsbətdir." : "Mənfəət mənfidir."}</h3>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Cari dövrdə gəlir {azn(summary.revenue)}, vergi təxmini {azn(summary.taxEstimate)}, xalis mənfəət {azn(summary.netProfit)}.
            </p>
            {data.topRecommendation && (
              <div className="mt-5 flex items-start gap-3">
                <ArrowUpRight size={22} className="mt-0.5 shrink-0 text-emerald-700" />
                <div>
                  <div className="font-medium">{data.topRecommendation.title}</div>
                  <div className="mt-1 text-sm text-muted">{data.topRecommendation.action}</div>
                </div>
              </div>
            )}
            <div className="mt-5">
              <Link
                to="/copilot"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
              >
                Tövsiyələrə bax
              </Link>
            </div>
          </AICard>

          <Card>
            <div className="flex items-center gap-3">
              <h2 className="text-xl font-semibold">Yaxınlaşan öhdəlik</h2>
              {next && <Badge tone="amber">{formatDate(next.due_date)}</Badge>}
            </div>
            {next ? (
              <>
                <div className="mt-5 font-medium">{next.title}</div>
                <div className="mt-2 text-sm text-muted">{formatDate(next.due_date)}</div>
                <div className="mt-4 flex items-baseline gap-3">
                  <span className="text-4xl font-semibold">{azn(next.amount_due)}</span>
                  <span className="text-sm text-muted">ödəniləcək</span>
                </div>
              </>
            ) : (
              <p className="mt-4 text-sm text-muted">Yaxınlaşan öhdəlik yoxdur.</p>
            )}
            <div className="mt-5">
              <Link
                to="/tax-calendar"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
              >
                Vergi təqviminə keç
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
