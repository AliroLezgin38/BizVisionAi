import { useState } from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import { Empty, ErrorNote, Loading, Notice } from "../components/ui/State";
import { api } from "../lib/api";
import { azn, currentMonth, formatDate, formatMonth, useAsync } from "../lib/format";

interface Obligation {
  id: string;
  rule_code: string;
  title: string;
  period_label: string;
  due_date: string;
  amount_due: number;
  status: string;
  legal_ref: string | null;
  computed: string | null;
}

interface CalendarData {
  month: string;
  taxMode: string;
  obligations: Obligation[];
  upcoming: Obligation[];
  summary: { monthTotal: number; paidTotal: number; paidCount: number; overdue: number };
}

interface Reserve {
  months: { month: string; turnover: number; expectedTax: number }[];
  recommendedReserve: number;
  basis: string;
  nextDueDate: string | null;
  nextDueAmount: number;
}

export default function TaxCalendar() {
  const [month, setMonth] = useState(currentMonth());
  const [error, setError] = useState<string | null>(null);

  const calendar = useAsync(() => api.get<CalendarData>(`/tax/calendar?month=${month}`), [month]);
  const reserve = useAsync(() => api.get<{ reserve: Reserve }>("/tax/reserve"), []);

  async function toggle(row: Obligation) {
    setError(null);
    try {
      await api.patch(`/tax/obligations/${row.id}`, { status: row.status === "paid" ? "pending" : "paid" });
      calendar.reload();
      reserve.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Yenilənmədi");
    }
  }

  const data = calendar.data;
  const reserveData = reserve.data?.reserve;

  return (
    <>
      <PageHeader
        title="Vergi təqvimi"
        subtitle="Öhdəliklər Vergi Məcəlləsinə uyğun avtomatik hesablanır; bayram günləri növbəti iş gününə keçirilir."
        actions={
          <>
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className="h-12 rounded-xl border border-line bg-white px-4 text-sm"
            />
            <Button variant="secondary" className="h-12 flex items-center gap-2" onClick={() => calendar.reload()}>
              <RefreshCw size={16} /> Yenilə
            </Button>
          </>
        }
      />

      {error && <ErrorNote message={error} />}

      {calendar.loading ? (
        <Loading />
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label={`${formatMonth(data.month)} — ödəniləcək`} value={azn(data.summary.monthTotal)} note="cari ay statusu" />
            <StatCard label="Ödənilib" value={azn(data.summary.paidTotal)} note={`${data.summary.paidCount} ödəniş`} />
            <StatCard label="Gecikmiş" value={String(data.summary.overdue)} note="son tarixi keçmiş" tone="text-amber-700" />
            <StatCard label="Vergi rejimi" value={data.taxMode === "vat" ? "ƏDV 18%" : data.taxMode === "simplified" ? "2%" : data.taxMode === "simplified_catering" ? "8%" : "20%"} note="cari profil" />
          </div>

          <Card>
            <h2 className="text-xl font-semibold">{formatMonth(data.month)} öhdəlikləri</h2>
            <div className="mt-4">
              {data.obligations.length ? (
                <Table head={["Öhdəlik", "Dövr", "Son tarix", "Məbləğ", "Status", ""]}>
                  {data.obligations.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="font-medium">{row.title}</div>
                        <div className="text-xs text-muted">{row.legal_ref || row.rule_code}</div>
                      </td>
                      <td className="text-muted">{row.period_label}</td>
                      <td className="whitespace-nowrap">{formatDate(row.due_date)}</td>
                      <td className="whitespace-nowrap font-medium">{azn(row.amount_due)}</td>
                      <td>
                        <Badge tone={row.status === "paid" ? "green" : "amber"}>{row.status === "paid" ? "Ödənilib" : "Gözləyir"}</Badge>
                      </td>
                      <td>
                        <button
                          onClick={() => void toggle(row)}
                          className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-surface"
                        >
                          <CheckCircle2 size={14} />
                          {row.status === "paid" ? "Geri al" : "Ödədim"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <Empty
                  title="Bu ay üçün öhdəlik yoxdur"
                  text="Satış məlumatları daxil olduqca öhdəliklər avtomatik hesablanır. Əməkhaqqı öhdəliyi üçün profildə işçi sayı və fond göstərilməlidir."
                />
              )}
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-xl font-semibold">Yaxınlaşan öhdəliklər</h2>
              <div className="mt-4 space-y-3">
                {data.upcoming.length ? (
                  data.upcoming.map((row) => (
                    <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{row.title}</div>
                        <div className="text-xs text-muted">{formatDate(row.due_date)}</div>
                      </div>
                      <div className="whitespace-nowrap text-sm font-semibold">{azn(row.amount_due)}</div>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted">Öhdəlik yoxdur.</p>
                )}
              </div>
            </Card>

            <Card>
              <h2 className="text-xl font-semibold">Vergi ehtiyatı</h2>
              {reserveData ? (
                <>
                  <div className="mt-4 text-4xl font-semibold">{azn(reserveData.recommendedReserve)}</div>
                  <p className="mt-2 text-sm text-muted">{reserveData.basis}</p>
                  <div className="mt-4 space-y-2">
                    {reserveData.months.map((item) => (
                      <div key={item.month} className="flex justify-between text-sm">
                        <span className="text-muted">{item.month}</span>
                        <span>{azn(item.expectedTax)}</span>
                      </div>
                    ))}
                  </div>
                  {reserveData.nextDueDate && (
                    <div className="mt-4">
                      <Notice tone="warn">
                        Növbəti ödəniş: {formatDate(reserveData.nextDueDate)} — {azn(reserveData.nextDueAmount)}
                      </Notice>
                    </div>
                  )}
                </>
              ) : (
                <Loading />
              )}
            </Card>
          </div>
        </>
      ) : (
        <Empty title="Məlumat yoxdur" />
      )}
    </>
  );
}
