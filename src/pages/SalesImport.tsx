import { useRef, useState } from "react";
import { Download, Trash2, Upload } from "lucide-react";
import { Badge, Button, Card, PageHeader, StatCard, Table, Tabs } from "../components/ui";
import { Empty, ErrorNote, Input, Loading, Modal, Notice, Select } from "../components/ui/State";
import { api } from "../lib/api";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";
import type { Tone } from "../components/ui";
import { azn, formatDate, fromInput, todayIso, useAsync } from "../lib/format";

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

export default function SalesImport() {
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showSale, setShowSale] = useState(false);
  const [showExpense, setShowExpense] = useState(false);
  const [importResult, setImportResult] = useState<{ okCount: number; errorCount: number; rowCount: number; errors: { row: number; message: string }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const sales = useAsync(() => api.get<{ sales: Sale[]; total: number }>(`/sales?limit=50&search=${encodeURIComponent(search)}`), [search]);
  const imports = useAsync(() => api.get<{ imports: ImportRow[] }>("/imports"), []);
  const expenses = useAsync(() => api.get<{ expenses: Expense[] }>("/expenses"), []);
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
    vatRate: "18",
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
      expenses.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Alınmadı");
    }
  }

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setError(null);
    setImportResult(null);
    const data = new FormData();
    data.append("file", file);
    try {
      const result = await api.upload<{ okCount: number; errorCount: number; rowCount: number; errors: { row: number; message: string }[] }>(
        "/sales/import",
        data,
      );
      setImportResult(result);
      imports.reload();
      sales.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "İdxal alınmadı");
    }
  }

  async function remove(id: string) {
    await api.del(`/sales/${id}`);
    sales.reload();
  }

  const total = (sales.data?.sales ?? []).reduce((sum, sale) => sum + Number(sale.amount), 0);

  return (
    <>
      <PageHeader
        title="Satışlar və idxal"
        subtitle="CSV/Excel faylı yükləyin və ya satışları əl ilə qeyd edin."
        actions={
          <Button className="h-12" onClick={() => setShowSale(true)}>
            Satış əlavə et
          </Button>
        }
      />

      {error && <ErrorNote message={error} />}
      <ReferenceNotice error={reference.error} />
      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Cəmi satış (filtr üzrə)" value={azn(total)} note={`${sales.data?.total ?? 0} qeyd`} />
        <StatCard label="İdxal sayı" value={String(imports.data?.imports.length ?? 0)} note="son 20 idxal" />
        <StatCard label="Xərclər" value={azn((expenses.data?.expenses ?? []).reduce((s, e) => s + Number(e.amount), 0))} note="son 100 xərc" />
      </div>

      <Card>
        <Tabs items={["Satışlar", "Fayl idxalı", "Xərclər"]} onChange={setTab} />

        {tab === 0 && (
          <div className="mt-5 space-y-4">
            <Input label="Axtarış" value={search} onChange={setSearch} placeholder="Müştəri və ya məhsul" />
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
                      <button onClick={() => void remove(sale.id)} className="text-muted hover:text-red-600" aria-label="Sil">
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty title="Satış tapılmadı" text="Fayl idxal edin və ya əl ilə satış əlavə edin." />
            )}
          </div>
        )}

        {tab === 1 && (
          <div className="mt-5 space-y-4">
            <Notice>
              Faylda <b>tarix</b> və <b>məhsul</b> sütunları mütləqdir. Dəstəklənən adlar: tarix, məhsul, miqdar, qiymət, məbləğ, ƏDV,
              müştəri, kanal, status. Vergi dərəcəsi boş qalarsa 18% tətbiq olunur.
            </Notice>
            <div className="flex flex-wrap items-center gap-3">
              <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="text-sm" />
              <Button onClick={() => void upload()} className="flex items-center gap-2">
                <Upload size={16} /> İdxal et
              </Button>
            </div>

            {importResult && (
              <Notice tone={importResult.errorCount ? "warn" : "success"}>
                {importResult.rowCount} sətir oxundu: {importResult.okCount} uğurlu, {importResult.errorCount} xətalı.
                {importResult.errors.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {importResult.errors.slice(0, 8).map((item) => (
                      <li key={item.row}>
                        Sətir {item.row}: {item.message}
                      </li>
                    ))}
                  </ul>
                )}
              </Notice>
            )}

            <h3 className="font-semibold">İdxal tarixçəsi</h3>
            {imports.data?.imports.length ? (
              <Table head={["Fayl", "Sətir", "Uğurlu", "Xəta", "Tarix"]}>
                {imports.data.imports.map((row) => (
                  <tr key={row.id}>
                    <td className="font-medium">{row.filename}</td>
                    <td>{row.row_count}</td>
                    <td>{row.ok_count}</td>
                    <td>{row.error_count}</td>
                    <td className="text-muted">{formatDate(row.created_at.slice(0, 10))}</td>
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
              <Button variant="secondary" onClick={() => setShowExpense(true)}>
                Xərc əlavə et
              </Button>
            </div>
            {expenses.data?.expenses.length ? (
              <Table head={["Tarix", "Kateqoriya", "Təsvir", "Məbləğ"]}>
                {expenses.data.expenses.map((row) => (
                  <tr key={row.id}>
                    <td className="text-muted">{formatDate(row.occurred_on)}</td>
                    <td>{row.category}</td>
                    <td>{row.description || "—"}</td>
                    <td>{azn(row.amount)}</td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty title="Xərc yoxdur" text="Xərcləri qeyd etdikcə mənfəət dəqiqləşir." />
            )}
          </div>
        )}
      </Card>

      {showSale && (
        <Modal title="Yeni satış" onClose={() => setShowSale(false)}>
          <form className="space-y-4" onSubmit={addSale}>
            <Input label="Tarix" type="date" value={saleForm.occurredOn} onChange={(v) => setSaleForm({ ...saleForm, occurredOn: v })} required />
            <Input label="Müştəri" value={saleForm.customerName} onChange={(v) => setSaleForm({ ...saleForm, customerName: v })} />
            <Input label="Məhsul" value={saleForm.productName} onChange={(v) => setSaleForm({ ...saleForm, productName: v })} required />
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
        <Download size={12} /> Bütün məlumatları JSON kimi «Tənzimləmələr» bölməsindən ixrac edə bilərsiniz.
      </p>
    </>
  );
}
