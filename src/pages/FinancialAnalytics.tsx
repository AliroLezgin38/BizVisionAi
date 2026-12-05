import { useState } from "react";
import { BarChart3, TrendingUp } from "lucide-react";
import { Badge, Card, PageHeader, StatCard, Table } from "../components/ui";
import { Empty, Loading, Notice } from "../components/ui/State";
import { LineArea } from "../components/charts";
import { api } from "../lib/api";
import { azn, formatDate, MONTHS_SHORT, percent, useAsync } from "../lib/format";
import { refOptions, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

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

interface ProductRow {
  productId: string | null;
  name: string;
  qty: number;
  revenue: number;
  cost: number;
  profit: number;
  margin: number;
  stockQty: number | null;
  category: string;
}

interface Comparison {
  mode: string;
  label: string;
  amount: number;
}

export default function FinancialAnalytics() {
  const [months, setMonths] = useState(12);
  const summary = useAsync(() => api.get<{ summary: Summary; period: { from: string; to: string } }>("/analytics/summary"), []);
  const monthly = useAsync(() => api.get<{ months: { month: string; net: number; vat: number; expense: number; profit: number }[] }>(`/analytics/monthly?months=${months}`), [months]);
  const products = useAsync(() => api.get<{ products: ProductRow[]; period: { from: string; to: string } }>("/analytics/by-product"), []);
  const comparison = useAsync(() => api.get<{ comparison: Comparison[]; current: string; note: string }>("/analytics/tax-comparison"), []);
  const reference = useReference();
  const periodOptions = refOptions(reference.data?.groups, "analytics_periods");

  if (summary.loading) return <Loading />;
  const s = summary.data?.summary;

  const series = (monthly.data?.months ?? []).map((m) => Math.round(m.net / 100));
  const max = Math.max(...series, 10) * 1.15;
  const labels = (monthly.data?.months ?? []).map((m) => MONTHS_SHORT[Number(m.month.slice(5, 7)) - 1] ?? m.month);
  const ticks = [0.8, 0.6, 0.4, 0.2].map((k) => `${Math.round((max * k) / 1000)}k`);

  return (
    <>
      <PageHeader
        title="Maliyyə analitikası"
        subtitle={summary.data ? `Dövr: ${formatDate(summary.data.period.from)} – ${formatDate(summary.data.period.to)}` : "Cari dövr"}
        actions={
          <select
            value={months}
            onChange={(event) => setMonths(Number(event.target.value))}
            className="h-12 rounded-xl border border-line bg-white px-4 text-sm"
          >
            {periodOptions.map((option) => (
              <option key={option.value} value={Number(option.value)}>
                {option.label}
              </option>
            ))}
          </select>
        }
      />

      <ReferenceNotice error={reference.error} />

      {s && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Gəlir" value={azn(s.revenue)} strong={percent(s.change.revenue)} note="əvvəlki dövrə nəzərən" />
            <StatCard label="Maya + xərc" value={azn(s.cogs + s.expenses)} strong={`${s.orders} əməliyyat`} note="cari dövr" />
            <StatCard label="Vergi təxmini" value={azn(s.taxEstimate)} strong={azn(s.vat)} note="ƏDV daxil" tone="text-amber-700" />
            <StatCard label="Xalis mənfəət" value={azn(s.netProfit)} strong={`${s.margin}% marja`} note="vergi sonrası" />
          </div>

          <Card>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold">Gəlir dinamikası</h2>
                <p className="mt-1 text-sm text-muted">Aylıq net satış (AZN)</p>
              </div>
              <Badge tone="blue" className="flex items-center gap-1.5">
                <TrendingUp size={14} /> Satış
              </Badge>
            </div>
            {series.length > 1 ? (
              <LineArea className="mt-6" series={series} min={0} max={Math.ceil(max)} ticks={ticks} labels={labels} />
            ) : (
              <div className="mt-6">
                <Empty title="Data azdır" text="Ən azı iki ay satış məlumatı lazımdır." />
              </div>
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Card>
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold">Məhsul üzrə nəticə</h2>
                <Badge tone="gray">{products.data?.products.length ?? 0} məhsul</Badge>
              </div>
              <div className="mt-4">
                {products.data?.products.length ? (
                  <Table head={["Məhsul", "Satış", "Gəlir", "Marja", "Qalıq"]}>
                    {products.data.products.slice(0, 15).map((row) => (
                      <tr key={`${row.productId ?? "x"}-${row.name}`}>
                        <td className="font-medium">
                          {row.name}
                          {row.category && <div className="text-xs text-muted">{row.category}</div>}
                        </td>
                        <td>{row.qty}</td>
                        <td className="whitespace-nowrap">{azn(row.revenue)}</td>
                        <td>
                          <span className={row.margin < 20 ? "text-amber-700" : "text-emerald-700"}>{row.margin}%</span>
                        </td>
                        <td className="text-muted">{row.stockQty ?? "—"}</td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <Empty title="Məhsul satışı yoxdur" />
                )}
              </div>
            </Card>

            <Card>
              <div className="flex items-center gap-2">
                <BarChart3 size={20} className="text-brand" />
                <h2 className="text-xl font-semibold">Vergi rejimi müqayisəsi</h2>
              </div>
              <div className="mt-4 space-y-3">
                {(comparison.data?.comparison ?? []).map((row) => (
                  <div
                    key={row.mode}
                    className={`rounded-xl border px-4 py-3 ${row.mode === comparison.data?.current ? "border-brand bg-brand-50" : "border-line"}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{row.label}</span>
                      <span className="font-semibold">{azn(row.amount)}</span>
                    </div>
                    {row.mode === comparison.data?.current && <div className="mt-1 text-xs text-brand">Cari rejim</div>}
                  </div>
                ))}
              </div>
              {comparison.data && (
                <div className="mt-4">
                  <Notice>{comparison.data.note}</Notice>
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
