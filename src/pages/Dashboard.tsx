import { ArrowUpRight, CheckCircle2, Circle, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { AICard, Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import { Empty, ErrorNote, Loading, Notice } from "../components/ui/State";
import { LineArea } from "../components/charts";
import { useApi } from "../lib/useApi";
import { axisTicks, azn, formatDate, MONTHS_SHORT, percent } from "../lib/format";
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
  overdue: number;
  recentSales: { id: string; occurred_on: string; customer_name: string; product_name: string; amount: number; status: string }[];
  topRecommendation: { id: string; title: string; action: string } | null;
  setup: Record<"profile" | "products" | "sales" | "expenses" | "team", boolean>;
}

const SETUP_STEPS: { key: keyof DashboardData["setup"]; title: string; text: string; to: string }[] = [
  { key: "profile", title: "Biznes profilini tamamlayın", text: "Ünvan və sahə müqavilə və qaimələrdə istifadə olunur.", to: "/business-profile" },
  { key: "products", title: "Məhsul kataloqunu yükləyin", text: "Maya dəyəri olmadan mənfəət hesablanmır.", to: "/inventory?import=1" },
  { key: "sales", title: "Satış faylını idxal edin", text: "Excel və ya CSV — sütunları sistem tanıyır.", to: "/sales?tab=import" },
  { key: "expenses", title: "Xərcləri əlavə edin", text: "Kirayə, maaş və digər xərclər xalis mənfəəti dəqiqləşdirir.", to: "/sales?tab=expenses" },
  { key: "team", title: "Mühasibi dəvət edin", text: "Komanda üzvləri üçün ayrıca rollar var.", to: "/team" },
];

/** First steps of a new company; disappears once the essentials are in place. */
function SetupChecklist({ setup }: { setup: DashboardData["setup"] }) {
  const done = SETUP_STEPS.filter((step) => setup[step.key]).length;
  if (setup.products && setup.sales && setup.expenses) return null;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Başlamaq üçün</h2>
        <Badge tone="blue">
          {done} / {SETUP_STEPS.length} hazırdır
        </Badge>
      </div>
      <ul className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {SETUP_STEPS.map((step) => (
          <li key={step.key}>
            <Link to={step.to} className="flex h-full items-start gap-3 rounded-xl border border-line px-4 py-3 hover:border-brand">
              {setup[step.key] ? (
                <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <Circle size={20} className="mt-0.5 shrink-0 text-slate-300" />
              )}
              <span>
                <span className={`block text-sm font-medium ${setup[step.key] ? "text-muted line-through" : ""}`}>{step.title}</span>
                <span className="mt-0.5 block text-xs text-muted">{step.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Dashboard() {
  const { user, profile } = useAuth();
  const { data, error, loading } = useApi<DashboardData>("/dashboard");
  const reference = useReference();
  const saleStatuses = refOptions(reference.data?.groups, "sale_statuses");
  const saleStatusLabel = refLabels(saleStatuses);
  const saleStatusTone = refTones(saleStatuses);

  if (loading) return <Loading />;
  if (error && !data) return <ErrorNote message={error} />;
  if (!data) return <Empty title="Məlumat yoxdur" />;

  const { summary, months } = data;
  const firstName = (user?.full_name ?? "").split(" ")[0];
  const series = months.map((m) => Math.round(m.net / 100));
  const max = Math.max(...series, 10) * 1.15;
  const labels = months.map((m) => MONTHS_SHORT[Number(m.month.slice(5, 7)) - 1] ?? m.month);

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

      <SetupChecklist setup={data.setup} />

      {data.overdue > 0 && (
        <Link to="/tax-calendar" className="block">
          <Notice tone="warn">
            {data.overdue} vergi öhdəliyinin son tarixi keçib. Ödənilibsə, təqvimdə «Ödədim» kimi qeyd edin.
          </Notice>
        </Link>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 xl:gap-6">
        <StatCard label="Ümumi satış" value={azn(summary.revenue)} strong={percent(summary.change.revenue)} note="əvvəlki dövrə nəzərən" />
        <StatCard label="Xərclər" value={azn(summary.expenses)} strong={`${summary.orders} satış`} note="cari ay" />
        <StatCard label="Xalis mənfəət" value={azn(summary.netProfit)} strong={percent(summary.change.netProfit)} note="vergi sonrası" />
        <StatCard label="Mənfəət marjası" value={`${summary.margin}%`} strong={`${summary.change.margin > 0 ? "+" : ""}${summary.change.margin} f.b.`} note="əvvəlki dövrə nəzərən" />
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
              <LineArea className="mt-6" series={series} min={0} max={Math.ceil(max)} ticks={axisTicks(Math.ceil(max))} labels={labels} />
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
              {data.recentSales.length ? (
                <Table head={["Müştəri", "Məhsul", "Məbləğ", "Status"]}>
                  {data.recentSales.map((sale) => (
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
            </div>
            <h3 className="mt-5 text-2xl font-semibold">{summary.orders === 0 && summary.expenses === 0 ? "Bu ay üçün data yoxdur." : summary.netProfit >= 0 ? "Mənfəət müsbətdir." : "Bu ay zərərdəsiniz."}</h3>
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
            <h2 className="text-xl font-semibold">Yaxınlaşan vergi tarixləri</h2>
            {data.obligations.length ? (
              <ul className="mt-4 space-y-3">
                {data.obligations.map((row) => (
                  <li key={row.id} className="flex items-start justify-between gap-3 text-sm">
                    <span>
                      <span className="block font-medium">{row.title}</span>
                      <span className="text-muted">{formatDate(row.due_date)}</span>
                    </span>
                    <span className="whitespace-nowrap font-semibold">{azn(row.amount_due)}</span>
                  </li>
                ))}
              </ul>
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
