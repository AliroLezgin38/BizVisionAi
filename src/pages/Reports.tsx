import { useState } from "react";
import { useApi } from "../lib/useApi";
import { Download, Sparkles } from "lucide-react";
import { AICard, Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import { Empty, ErrorNote, Loading } from "../components/ui/State";
import { download } from "../lib/api";
import { azn, currentMonth, formatDate, formatMonth, percent } from "../lib/format";

interface ReportData {
  month: string;
  period: { start: string; end: string };
  summary: {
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
  };
  products: { name: string; qty: number; revenue: number; profit: number; margin: number }[];
  obligations: { title: string; due_date: string; amount_due: number }[];
  recommendations: { title: string; action: string }[];
}

export default function Reports() {
  const [month, setMonth] = useState(currentMonth());
  const report = useApi<ReportData>(`/reports/monthly?month=${month}`);

  async function exportPdf() {
    await download(`/reports/monthly?month=${month}&format=pdf`, `bizvision-${month}.pdf`);
  }

  const data = report.data;

  return (
    <>
      <PageHeader
        title="Hesabatlar"
        subtitle="Aylıq maliyyə hesabatı: gəlir, vergi, məhsul nəticələri və tövsiyələr."
        actions={
          <>
            <input
              type="month"
              value={month}
              onChange={(event) => event.target.value && setMonth(event.target.value)}
              className="h-12 rounded-xl border border-line bg-white px-4 text-sm"
            />
            <Button className="h-12 flex items-center gap-2" onClick={() => void exportPdf()}>
              <Download size={16} /> PDF yüklə
            </Button>
          </>
        }
      />

      {report.error && <ErrorNote message={report.error} />}
      {report.loading ? (
        <Loading />
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Gəlir" value={azn(data.summary.revenue)} strong={percent(data.summary.change.revenue)} note="əvvəlki aya nəzərən" />
            <StatCard label="Xərclər" value={azn(data.summary.expenses)} note={`${data.summary.orders} satış`} />
            <StatCard label="Vergi (təxmini)" value={azn(data.summary.taxEstimate)} strong={azn(data.summary.vat)} note="ayrıca ƏDV" tone="text-amber-700" />
            <StatCard label="Xalis mənfəət" value={azn(data.summary.netProfit)} strong={`${data.summary.margin}% marja`} note="dövr üzrə" />
          </div>

          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold">{formatMonth(data.month)} məhsul nəticələri</h2>
              <Badge tone="gray">{formatDate(data.period.start)} – {formatDate(data.period.end)}</Badge>
            </div>
            <div className="mt-4">
              {data.products.length ? (
                <Table head={["Məhsul", "Miqdar", "Gəlir", "Mənfəət", "Marja"]}>
                  {data.products.map((row) => (
                    <tr key={row.name}>
                      <td className="font-medium">{row.name}</td>
                      <td>{row.qty}</td>
                      <td>{azn(row.revenue)}</td>
                      <td>{azn(row.profit)}</td>
                      <td className={row.margin < 20 ? "text-amber-700" : "text-emerald-700"}>{row.margin}%</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <Empty title="Bu ay satış yoxdur" text="Başqa ay seçin və ya satış idxal edin." />
              )}
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-xl font-semibold">Öhdəliklər</h2>
              <div className="mt-4 space-y-2">
                {data.obligations.length ? (
                  data.obligations.map((row, index) => (
                    <div key={index} className="flex items-center justify-between rounded-xl border border-line px-4 py-3 text-sm">
                      <div>
                        <div className="font-medium">{row.title}</div>
                        <div className="text-xs text-muted">{formatDate(row.due_date)}</div>
                      </div>
                      <div className="font-semibold">{azn(row.amount_due)}</div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted">Ödənilməmiş öhdəlik yoxdur.</p>
                )}
              </div>
            </Card>

            <AICard>
              <div className="flex items-center gap-2">
                <Sparkles size={18} className="text-ai-text" />
                <h2 className="text-xl font-semibold">Tövsiyələr</h2>
              </div>
              <div className="mt-4 space-y-3">
                {data.recommendations.length ? (
                  data.recommendations.map((row, index) => (
                    <div key={index}>
                      <div className="text-sm font-medium">{row.title}</div>
                      <div className="text-sm text-muted">{row.action}</div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted">Aktiv tövsiyə yoxdur.</p>
                )}
              </div>
            </AICard>
          </div>
        </>
      ) : null}
    </>
  );
}
