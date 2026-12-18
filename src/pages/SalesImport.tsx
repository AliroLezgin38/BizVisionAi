import { useEffect, useState } from "react";
import { Download, Trash2, Undo2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { ImportPanel } from "../components/ImportPanel";
import { Badge, Button, Card, PageHeader, Pager, StatCard, Table, Tabs } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, Select } from "../components/ui/State";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useApi } from "../lib/useApi";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";
import type { Tone } from "../components/ui";
import { azn, formatDate, fromInput, todayIso } from "../lib/format";

interface Sale {
  id: string;
  occurred_on: string;
  customer_name: string;
  product_name: string;
  qty: number;
  unit_price: number;
  amount: number;
  vat_amount: number;
  channel: string;
  status: string;
}

interface ImportRow {
  id: string;
  kind?: string;
  filename: string;
  row_count: number;
  ok_count: number;
  error_count: number;
  created_at: string;
}

interface Expense {
  id: string;
  occurred_on: string;
  category: string;
  description: string;
  amount: number;
}

const TABS = ["sales", "import", "expenses"];
const PAGE = 50;

/** Waits for a pause in typing before the value is used for a request. */
function useDebounced(value: string, delay = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

export default function SalesImport() {
  const { canEdit, profile } = useAuth();
  const defaultVat = profile?.tax_mode === "vat" ? "18" : "0";
  const [params, setParams] = useSearchParams();
  const tab = Math.max(0, TABS.indexOf(params.get("tab") ?? "sales"));
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [expensePage, setExpensePage] = useState(1);
  const [fileKind, setFileKind] = useState<"sales" | "expenses">("sales");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showSale, setShowSale] = useState(false);
  const [showExpense, setShowExpense] = useState(false);
  const query = useDebounced(search);

  const sales = useApi<{ sales: Sale[]; total: number; totalAmount: number }>(`/sales?limit=${PAGE}&page=${page}&search=${encodeURIComponent(query)}`);
  const imports = useApi<{ imports: ImportRow[] }>("/imports");
  const expenses = useApi<{ expenses: Expense[]; total: number; totalAmount: number }>(`/expenses?limit=${PAGE}&page=${expensePage}`);
  const products = useApi<{ products: { id: string; name: string; sale_price: number }[] }>("/products?limit=200");
  const reference = useReference();
  const vatRates = refOptions(reference.data?.groups, "vat_rates");
  const saleStatuses = refOptions(reference.data?.groups, "sale_statuses");
  const statusLabel = refLabels(saleStatuses);
  const statusTone = refTones(saleStatuses);

  const [saleForm, setSaleForm] = useState({
    occurredOn: todayIso(),
    customerName: "",
    productName: "",
    qty: "1",
    unitPrice: "",
    vatRate: defaultVat,
    channel: "manual",
    status: "paid",
  });

  const [expenseForm, setExpenseForm] = useState({ occurredOn: todayIso(), category: "digər", description: "", amount: "" });

  async function addSale(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.post("/sales", {
        occurredOn: saleForm.occurredOn,
        customerName: saleForm.customerName,
        productName: saleForm.productName,
        qty: Number(saleForm.qty) || 1,
        unitPrice: fromInput(saleForm.unitPrice),
        vatRate: Number(saleForm.vatRate) || 0,
        channel: saleForm.channel,
        status: saleForm.status,
      });
      setShowSale(false);
      setNotice("Satış əlavə edildi.");
      setSaleForm({ ...saleForm, customerName: "", productName: "", qty: "1", unitPrice: "" });
      sales.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Alınmadı");
    }
  }

  async function addExpense(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await api.post("/expenses", {
        occurredOn: expenseForm.occurredOn,
        category: expenseForm.category,
        description: expenseForm.description,
        amount: fromInput(expenseForm.amount),
      });
      setShowExpense(false);
      setNotice("Xərc əlavə edildi.");
      setExpenseForm({ ...expenseForm, description: "", amount: "" });
      expenses.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Alınmadı");
    }
  }

  async function remove(path: string, done: string) {
    setError(null);
    try {
      await api.del(path);
      setNotice(done);
      sales.reload();
      expenses.reload();
      imports.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Silinmədi");
    }
  }

  /** Picking a catalogue product fills in its price. */
  function pickProduct(name: string) {
    const product = products.data?.products.find((row) => row.name === name);
    setSaleForm({ ...saleForm, productName: name, ...(product?.sale_price ? { unitPrice: String(product.sale_price / 100) } : {}) });
  }

  return (
    <>
      <PageHeader
        title="Satışlar və idxal"
        subtitle="CSV/Excel faylı yükləyin və ya satışları əl ilə qeyd edin."
        actions={
          canEdit && (
            <Button className="h-12" onClick={() => setShowSale(true)}>
              Satış əlavə et
            </Button>
          )
        }
      />

      {(error ?? sales.error) && <ErrorNote message={error ?? sales.error ?? ""} />}
      <ReferenceNotice error={reference.error} />
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Cəmi satış (filtr üzrə)" value={azn(sales.data?.totalAmount)} note={`${sales.data?.total ?? 0} qeyd, ləğv edilənlərsiz`} />
        <StatCard label="İdxal sayı" value={String(imports.data?.imports.length ?? 0)} note="son 20 idxal" />
        <StatCard label="Xərclər" value={azn(expenses.data?.totalAmount)} note={`${expenses.data?.total ?? 0} qeyd`} />
      </div>

      <Card>
        <Tabs key={tab} initial={tab} items={["Satışlar", "Fayl idxalı", "Xərclər"]} onChange={(index) => setParams({ tab: TABS[index] }, { replace: true })} />

        {tab === 0 && (
          <div className="mt-5 space-y-4">
            <Input
              label="Axtarış"
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder="Müştəri və ya məhsul"
            />
            {sales.loading ? (
              <Loading />
            ) : sales.data?.sales.length ? (
              <Table head={["Tarix", "Müştəri", "Məhsul", "Miqdar", "Məbləğ", "Status", ""]}>
                {sales.data.sales.map((sale) => (
                  <tr key={sale.id}>
                    <td className="whitespace-nowrap text-muted">{formatDate(sale.occurred_on)}</td>
                    <td className="font-medium">{sale.customer_name || "—"}</td>
                    <td>{sale.product_name}</td>
                    <td>{Number(sale.qty)}</td>
                    <td className="whitespace-nowrap">{azn(sale.amount)}</td>
                    <td>
                      <Badge tone={(statusTone[sale.status] as Tone) ?? "gray"}>
                        {statusLabel[sale.status] ?? sale.status}
                      </Badge>
                    </td>
                    <td>
                      {canEdit && (
                        <button onClick={() => void remove(`/sales/${sale.id}`, "Satış silindi.")} className="text-muted hover:text-red-600" aria-label="Sil">
                          <Trash2 size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty title="Satış tapılmadı" text="Fayl idxal edin və ya əl ilə satış əlavə edin." />
            )}
            <Pager page={page} pageSize={PAGE} total={sales.data?.total ?? 0} onPage={setPage} />
          </div>
        )}

        {tab === 1 && (
          <div className="mt-5 space-y-4">
            {canEdit ? (
              <>
                <div className="flex gap-2">
                  {(["sales", "expenses"] as const).map((kind) => (
                    <button
                      key={kind}
                      onClick={() => setFileKind(kind)}
                      className={`rounded-lg border px-4 py-2 text-sm font-medium ${fileKind === kind ? "border-brand bg-brand-50 text-brand" : "border-line text-muted"}`}
                    >
                      {kind === "sales" ? "Satış faylı" : "Xərc faylı"}
                    </button>
                  ))}
                </div>
                <ImportPanel
                  key={fileKind}
                  kind={fileKind}
                  onDone={() => {
                    sales.reload();
                    expenses.reload();
                    imports.reload();
                    products.reload();
                  }}
                />
              </>
            ) : (
              <Notice tone="warn">İzləyici rolu fayl yükləyə bilməz.</Notice>
            )}

            <h3 className="font-semibold">İdxal tarixçəsi</h3>
            {imports.data?.imports.length ? (
              <Table head={["Fayl", "Sətir", "Uğurlu", "Xəta", "Tarix", ""]}>
                {imports.data.imports.map((row) => (
                  <tr key={row.id}>
                    <td className="font-medium">{row.filename}</td>
                    <td>{row.row_count}</td>
                    <td>{row.ok_count}</td>
                    <td>{row.error_count}</td>
                    <td className="text-muted">{formatDate(row.created_at.slice(0, 10))}</td>
                    <td>
                      {canEdit && (row.kind === "sales" || row.kind === "expenses") && (
                        <button
                          onClick={() => {
                            if (window.confirm(`«${row.filename}» faylından gələn bütün qeydlər silinsin?`)) void remove(`/imports/${row.id}`, "İdxal geri qaytarıldı.");
                          }}
                          className="flex items-center gap-1 text-xs text-muted hover:text-red-600"
                        >
                          <Undo2 size={14} /> Geri qaytar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty title="İdxal yoxdur" text="İlk faylınızı yükləyin." />
            )}
          </div>
        )}

        {tab === 2 && (
          <div className="mt-5 space-y-4">
            <div className="flex justify-end">
              {canEdit && (
                <Button variant="secondary" onClick={() => setShowExpense(true)}>
                  Xərc əlavə et
                </Button>
              )}
            </div>
            {expenses.data?.expenses.length ? (
              <Table head={["Tarix", "Kateqoriya", "Təsvir", "Məbləğ", ""]}>
                {expenses.data.expenses.map((row) => (
                  <tr key={row.id}>
                    <td className="text-muted">{formatDate(row.occurred_on)}</td>
                    <td>{row.category}</td>
                    <td>{row.description || "—"}</td>
                    <td>{azn(row.amount)}</td>
                    <td>
                      {canEdit && (
                        <button onClick={() => void remove(`/expenses/${row.id}`, "Xərc silindi.")} className="text-muted hover:text-red-600" aria-label="Sil">
                          <Trash2 size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty title="Xərc yoxdur" text="Xərcləri qeyd etdikcə mənfəət dəqiqləşir." />
            )}
            <Pager page={expensePage} pageSize={PAGE} total={expenses.data?.total ?? 0} onPage={setExpensePage} />
          </div>
        )}
      </Card>

      {showSale && (
        <Modal title="Yeni satış" onClose={() => setShowSale(false)}>
          <form className="space-y-4" onSubmit={addSale}>
            <Input label="Tarix" type="date" value={saleForm.occurredOn} onChange={(v) => setSaleForm({ ...saleForm, occurredOn: v })} required />
            <Input label="Müştəri" value={saleForm.customerName} onChange={(v) => setSaleForm({ ...saleForm, customerName: v })} />
            <Input label="Məhsul" list="product-names" value={saleForm.productName} onChange={pickProduct} hint="Kataloqdan seçsəniz, stok avtomatik azalır" required />
            <datalist id="product-names">
              {(products.data?.products ?? []).map((row) => (
                <option key={row.id} value={row.name} />
              ))}
            </datalist>
            <div className="grid grid-cols-2 gap-4">
              <Input label="Miqdar" type="number" min={0.001} step="0.001" value={saleForm.qty} onChange={(v) => setSaleForm({ ...saleForm, qty: v })} />
              <Input label="Vahid qiymət (AZN)" type="number" min={0} step="0.01" value={saleForm.unitPrice} onChange={(v) => setSaleForm({ ...saleForm, unitPrice: v })} required />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Select
                label="ƏDV"
                value={saleForm.vatRate}
                onChange={(v) => setSaleForm({ ...saleForm, vatRate: v })}
                options={vatRates}
              />
              <Select
                label="Status"
                value={saleForm.status}
                onChange={(v) => setSaleForm({ ...saleForm, status: v })}
                options={saleStatuses}
              />
            </div>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowSale(false)}>
                Ləğv
              </Button>
              <Button type="submit">Əlavə et</Button>
            </div>
          </form>
        </Modal>
      )}

      {showExpense && (
        <Modal title="Yeni xərc" onClose={() => setShowExpense(false)}>
          <form className="space-y-4" onSubmit={addExpense}>
            <Input label="Tarix" type="date" value={expenseForm.occurredOn} onChange={(v) => setExpenseForm({ ...expenseForm, occurredOn: v })} required />
            <Input label="Kateqoriya" value={expenseForm.category} onChange={(v) => setExpenseForm({ ...expenseForm, category: v })} />
            <Input label="Təsvir" value={expenseForm.description} onChange={(v) => setExpenseForm({ ...expenseForm, description: v })} />
            <Input label="Məbləğ (AZN)" type="number" min={0.01} step="0.01" value={expenseForm.amount} onChange={(v) => setExpenseForm({ ...expenseForm, amount: v })} required />
            <div className="flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setShowExpense(false)}>
                Ləğv
              </Button>
              <Button type="submit">Əlavə et</Button>
            </div>
          </form>
        </Modal>
      )}

      <p className="flex items-center gap-2 text-xs text-muted">
        <Download size={12} /> Şirkətin sahibi bütün məlumatları JSON kimi «Tənzimləmələr» bölməsindən ixrac edə bilər.
      </p>
    </>
  );
}
