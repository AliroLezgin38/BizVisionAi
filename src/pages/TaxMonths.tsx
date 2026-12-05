import { useState } from "react";
import { Eye } from "lucide-react";
import { Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Loading, Modal, Notice, Select } from "../components/ui/State";
import { api } from "../lib/api";
import { azn, formatDate, formatMonth, useAsync } from "../lib/format";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface ObligationRow {
  id: string;
  ruleCode: string;
  title: string;
  periodLabel: string;
  dueDate: string;
  amountDue: number;
  status: string;
  legalRef: string | null;
  computed: Record<string, unknown> | null;
}

interface MonthRow {
  month: string;
  label: string;
  hasActivity: boolean;
  sales: { net: number; vat: number; gross: number; cogs: number; orders: number };
  expenses: number;
  profit: number;
  margin: number;
  obligations: ObligationRow[];
  totals: { tax: number; paid: number; pending: number };
}

interface MonthsData {
  year: number;
  taxMode: string;
  availableYears: number[];
  months: MonthRow[];
  summary: {
    net: number;
    vat: number;
    cogs: number;
    expenses: number;
    tax: number;
    paid: number;
    pending: number;
    months: number;
    obligations: number;
    profit: number;
    margin: number;
    effectiveRate: number;
  };
}

const MONEY_FIELDS = new Set([
  "netSales",
  "outputVat",
  "turnover",
  "revenue",
  "expenses",
  "payrollEstimate",
  "taxableProfit",
  "gross",
]);

function computedLines(
  computed: Record<string, unknown> | null,
  fieldLabels: Record<string, string>,
  payrollLabels: Record<string, string>,
): { label: string; value: string }[] {
  if (!computed) return [];
  const lines: { label: string; value: string }[] = [];
  for (const [key, raw] of Object.entries(computed)) {
    if (key === "legalRef" || key === "note" || key === "breakdown") continue;
    if (typeof raw === "number") {
      const label = fieldLabels[key] ?? key;
      lines.push({
        label,
        value: key === "rate" || key === "employees" ? String(raw) : MONEY_FIELDS.has(key) ? azn(raw) : String(raw),
      });
    }
  }
  const breakdown = computed.breakdown;
  if (breakdown && typeof breakdown === "object") {
    for (const [key, raw] of Object.entries(breakdown as Record<string, unknown>)) {
      if (typeof raw !== "number") continue;
      lines.push({ label: payrollLabels[key] ?? key, value: azn(raw) });
    }
  }
  return lines;
}

function MonthDetails({ month, onClose }: { month: MonthRow; onClose: () => void }) {
  const reference = useReference();
  const fieldLabels = refLabels(refOptions(reference.data?.groups, "tax_field_labels"));
  const payrollLabels = refLabels(refOptions(reference.data?.groups, "tax_payroll_labels"));
  const obligationStatuses = refOptions(reference.data?.groups, "obligation_statuses");
  const obligationLabel = refLabels(obligationStatuses);
  const obligationTone = refTones(obligationStatuses);
  return (
    <Modal title={`${month.label} — vergi hesablaması`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div className="rounded-xl bg-surface p-3">
            <div className="text-xs text-muted">Xalis satış</div>
            <div className="mt-1 font-semibold">{azn(month.sales.net)}</div>
          </div>
          <div className="rounded-xl bg-surface p-3">
            <div className="text-xs text-muted">Çıxış ƏDV</div>
            <div className="mt-1 font-semibold">{azn(month.sales.vat)}</div>
          </div>
          <div className="rounded-xl bg-surface p-3">
            <div className="text-xs text-muted">Xərclər</div>
            <div className="mt-1 font-semibold">{azn(month.expenses)}</div>
          </div>
          <div className="rounded-xl bg-surface p-3">
            <div className="text-xs text-muted">Mənfəət (maya və xərcdən sonra)</div>
            <div className="mt-1 font-semibold">{azn(month.profit)}</div>
          </div>
        </div>

        {month.obligations.length ? (
          month.obligations.map((row) => (
            <div key={row.id} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">{row.title}</div>
                  <div className="text-xs text-muted">
                    Dövr: {row.periodLabel} · Son tarix: {formatDate(row.dueDate)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-semibold">{azn(row.amountDue)}</div>
                  <Badge tone={(obligationTone[row.status] as Tone) ?? "gray"}>
                    {obligationLabel[row.status] ?? row.status}
                  </Badge>
                </div>
              </div>
              {computedLines(row.computed, fieldLabels, payrollLabels).length > 0 && (
                <div className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                  {computedLines(row.computed, fieldLabels, payrollLabels).map((line) => (
                    <div key={line.label} className="flex justify-between gap-4">
                      <span className="text-muted">{line.label}</span>
                      <span className="font-medium">{line.value}</span>
                    </div>
                  ))}
                </div>
              )}
              {row.legalRef && <div className="mt-2 text-xs text-muted">Hüquqi əsas: {row.legalRef}</div>}
              {typeof row.computed?.note === "string" && (
                <div className="mt-2 text-xs text-muted">{row.computed.note}</div>
              )}
            </div>
          ))
        ) : (
          <Empty
            title="Bu ay üçün öhdəlik yoxdur"
            text="Satış və xərc məlumatı olmadıqda və ya ay hələ başlamadıqda vergi hesablanmır."
          />
        )}

        <div className="flex flex-wrap justify-end gap-6 border-t border-line pt-3 text-sm">
          <span>
            Vergi cəmi: <b>{azn(month.totals.tax)}</b>
          </span>
          <span>
            Ödənilib: <b>{azn(month.totals.paid)}</b>
          </span>
          <span>
            Qalıq: <b>{azn(month.totals.pending)}</b>
          </span>
        </div>
      </div>
    </Modal>
  );
}

export default function TaxMonths() {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [selected, setSelected] = useState<MonthRow | null>(null);
  const data = useAsync(() => api.get<MonthsData>(`/tax/months?year=${year}`), [year]);
  const reference = useReference();

  const summary = data.data?.summary;

  return (
    <>
      <PageHeader
        title="Aylar üzrə vergi hesablamaları"
        subtitle="Hər ay üzrə satış dövriyyəsi, çıxış ƏDV-si, xərclər və Vergi Məcəlləsinə uyğun hesablanmış öhdəliklər — baza, dərəcə və son tarixlə birlikdə."
        actions={
          <div className="flex items-end gap-3">
            <div className="w-40">
              <Select
                label="İl"
                value={year}
                onChange={setYear}
                options={(data.data?.availableYears ?? [Number(year)]).map((value) => ({
                  value: String(value),
                  label: String(value),
                }))}
              />
            </div>
            <Button variant="secondary" className="h-12" onClick={() => data.reload()} disabled={data.loading}>
              Yenilə
            </Button>
          </div>
        }
      />

      {data.error && <ErrorNote message={data.error} />}
      <ReferenceNotice error={reference.error} />

      {data.loading ? (
        <Loading />
      ) : data.data && summary ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label={`${data.data.year} — xalis satış`}
              value={azn(summary.net)}
              note={`${summary.months} aktiv ay`}
            />
            <StatCard label="Çıxış ƏDV cəmi" value={azn(summary.vat)} note="bəyannaməyə daxil edilən ƏDV" />
            <StatCard
              label="Vergi öhdəlikləri"
              value={azn(summary.tax)}
              note={`${summary.obligations} öhdəlik · effektiv ${summary.effectiveRate}%`}
            />
            <StatCard
              label="Ödənilməmiş qalıq"
              value={azn(summary.pending)}
              note={`${azn(summary.paid)} ödənilib`}
              tone={summary.pending > 0 ? "text-amber-700" : undefined}
            />
          </div>

          <Card>
            <h2 className="text-xl font-semibold">{data.data.year} ili — aylar üzrə</h2>
            <div className="mt-4">
              <Table
                head={["Ay", "Xalis satış", "Çıxış ƏDV", "Maya", "Xərclər", "Mənfəət", "Vergi cəmi", "Qalıq", ""]}
              >
                {data.data.months.map((row) => (
                  <tr key={row.month} className={row.hasActivity ? "" : "text-muted"}>
                    <td className="whitespace-nowrap font-medium">{formatMonth(row.month)}</td>
                    <td className="whitespace-nowrap">{azn(row.sales.net)}</td>
                    <td className="whitespace-nowrap">{azn(row.sales.vat)}</td>
                    <td className="whitespace-nowrap text-muted">{azn(row.sales.cogs)}</td>
                    <td className="whitespace-nowrap text-muted">{azn(row.expenses)}</td>
                    <td className="whitespace-nowrap">{azn(row.profit)}</td>
                    <td className="whitespace-nowrap">{row.obligations.length ? azn(row.totals.tax) : "—"}</td>
                    <td className="whitespace-nowrap">
                      {row.obligations.length ? (
                        <span className={row.totals.pending > 0 ? "text-amber-700" : "text-emerald-700"}>
                          {azn(row.totals.pending)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <button
                        onClick={() => setSelected(row)}
                        disabled={!row.obligations.length}
                        className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-surface disabled:opacity-40"
                      >
                        <Eye size={14} /> Hesablama
                      </button>
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
          </Card>

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Maya dəyəri" value={azn(summary.cogs)} note="satılan malın mayası" />
            <StatCard label="Xərclər" value={azn(summary.expenses)} note="dövr üzrə qeydə alınmış" />
            <StatCard
              label="Mənfəət (maya və xərcdən sonra)"
              value={azn(summary.profit)}
              note={`marja ${summary.margin}%`}
            />
          </div>

          <Notice>
            Hesablamalar deterministik vergi mühərriki ilə aparılır: ƏDV aylıq çıxış ƏDV-si kimi (giriş ƏDV-nin
            əvəzləşdirilməsi mühasib tərəfindən aparılır), sadələşdirilmiş vergi rüblük dövriyyədən, mənfəət vergisi
            avansı isə dövrün gəlirindən xərc və əməkhaqqı fondu çıxılmaqla hesablanır. Rüblük öhdəlik rübün ilk ayının
            sətrində göstərilir.
          </Notice>
        </>
      ) : (
        <Empty title="Məlumat yoxdur" />
      )}

      {selected && <MonthDetails month={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
