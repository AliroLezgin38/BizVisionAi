import { useMemo, useState } from "react";
import { ArrowUpRight, Package, Pencil, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { ImportPanel } from "../components/ImportPanel";
import { ProductForm } from "../components/ProductForm";
import { Badge, Button, Card, PageHeader, StatCard, Table } from "../components/ui";
import type { Tone } from "../components/ui";
import { Empty, ErrorNote, Loading, Modal, Notice, Select } from "../components/ui/State";
import { useAuth } from "../lib/auth";
import { azn, formatDate, formatMonth } from "../lib/format";
import { useApi } from "../lib/useApi";
import { refLabels, refOptions, refTones, useReference } from "../lib/reference";
import { ReferenceNotice } from "../components/ReferenceNotice";

interface InventoryRow {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  unit: string;
  costPrice: number;
  salePrice: number;
  stockQty: number;
  minStock: number;
  stockValue: number;
  stockStatus: "out" | "low" | "ok";
  stockTracked: boolean;
  soldQty: number;
  revenue: number;
  profit: number;
  margin: number;
  orders: number;
  soldQty30: number;
  revenue30: number;
  soldQty90: number;
  lastSaleAt: string | null;
  daysCover: number | null;
}

interface InventoryData {
  products: InventoryRow[];
  summary: {
    products: number;
    stockUnits: number;
    stockValue: number;
    lowStock: number;
    outOfStock: number;
    soldQty30: number;
    revenue30: number;
    revenue: number;
    profit: number;
  };
  asOf: string;
  window: { from30: string; from90: string; to: string };
}

interface ProductStats {
  product: {
    id: string;
    sku: string;
    name: string;
    category: string;
    brand: string;
    unit: string;
    costPrice: number;
    salePrice: number;
    stockQty: number;
    minStock: number;
  };
  totals: {
    qty: number;
    revenue: number;
    vat: number;
    profit: number;
    margin: number;
    orders: number;
    averagePrice: number;
    firstSaleAt: string | null;
    lastSaleAt: string | null;
  };
  windows: { d30: { qty: number; revenue: number; profit: number }; d90: { qty: number; revenue: number; profit: number } };
  monthly: { month: string; qty: number; revenue: number; profit: number }[];
  channels: { channel: string; qty: number; revenue: number; orders: number }[];
  customers: { name: string; qty: number; revenue: number; orders: number }[];
  recentSales: {
    id: string;
    occurredOn: string;
    customer: string;
    qty: number;
    unitPrice: number;
    amount: number;
    vat: number;
    channel: string;
  }[];
  stock: { qty: number; min: number; value: number; status: "out" | "low" | "ok"; daysCover: number | null };
  pricing: {
    cost: number;
    sale: number;
    marginPerUnit: number;
    markup: number;
    potentialStockValue: number;
  };
  asOf: string;
}

function ProductDetails({ productId, onClose }: { productId: string; onClose: () => void }) {
  const stats = useApi<ProductStats>(`/products/${productId}/stats?months=12`);
  const reference = useReference();
  const stockStatuses = refOptions(reference.data?.groups, "stock_statuses");
  const stockLabel = refLabels(stockStatuses);
  const stockTone = refTones(stockStatuses);
  const data = stats.data;

  return (
    <Modal title={data ? `${data.product.name} — satış statistikası` : "Məhsul statistikası"} onClose={onClose} wide>
      {stats.loading ? (
        <Loading />
      ) : stats.error ? (
        <ErrorNote message={stats.error} />
      ) : data ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-surface p-3">
              <div className="text-xs text-muted">Satılan miqdar</div>
              <div className="mt-1 text-lg font-semibold">
                {data.totals.qty} <span className="text-xs font-normal text-muted">{data.product.unit}</span>
              </div>
            </div>
            <div className="rounded-lg bg-surface p-3">
              <div className="text-xs text-muted">Gəlir</div>
              <div className="mt-1 text-lg font-semibold">{azn(data.totals.revenue)}</div>
            </div>
            <div className="rounded-lg bg-surface p-3">
              <div className="text-xs text-muted">Mənfəət</div>
              <div className="mt-1 text-lg font-semibold">{azn(data.totals.profit)}</div>
            </div>
            <div className="rounded-lg bg-surface p-3">
              <div className="text-xs text-muted">Marja</div>
              <div className="mt-1 text-lg font-semibold">{data.totals.margin}%</div>
            </div>
          </div>

          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-lg border border-line px-4 py-3">
              <div className="text-xs text-muted">Stok</div>
              <div className="mt-1">
                {data.stock.qty} {data.product.unit} · minimum {data.stock.min} ·{" "}
                <Badge tone={(stockTone[data.stock.status] as Tone) ?? "gray"}>{stockLabel[data.stock.status] ?? data.stock.status}</Badge>
              </div>
              <div className="mt-1 text-xs text-muted">
                Stok dəyəri (maya ilə): {azn(data.stock.value)} · Satış dəyəri: {azn(data.pricing.potentialStockValue)}
              </div>
              <div className="mt-1 text-xs text-muted">
                {data.stock.daysCover === null
                  ? "Son 30 gündə satış olmayıb"
                  : `30 günlük sürətlə təxminən ${data.stock.daysCover} günlük stok qalır`}
              </div>
            </div>
            <div className="rounded-lg border border-line px-4 py-3">
              <div className="text-xs text-muted">Qiymət</div>
              <div className="mt-1">
                Maya {azn(data.pricing.cost)} · Satış {azn(data.pricing.sale)}
              </div>
              <div className="mt-1 text-xs text-muted">
                Vahid üzrə mənfəət {azn(data.pricing.marginPerUnit)} · əlavə (markup) {data.pricing.markup}%
              </div>
              <div className="mt-1 text-xs text-muted">
                Orta satış qiyməti {azn(data.totals.averagePrice)} · {data.totals.orders} satış əməliyyatı
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-sm font-semibold">Son 12 ay üzrə satış</h4>
            <div className="mt-2">
              <Table head={["Ay", "Miqdar", "Gəlir", "Mənfəət"]}>
                {data.monthly.map((row) => (
                  <tr key={row.month}>
                    <td>{formatMonth(row.month)}</td>
                    <td>{row.qty}</td>
                    <td>{azn(row.revenue)}</td>
                    <td>{azn(row.profit)}</td>
                  </tr>
                ))}
              </Table>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h4 className="text-sm font-semibold">Kanallar üzrə</h4>
              <div className="mt-2">
                <Table head={["Kanal", "Miqdar", "Gəlir"]}>
                  {data.channels.length ? (
                    data.channels.map((row) => (
                      <tr key={row.channel}>
                        <td className="font-medium">{row.channel}</td>
                        <td>{row.qty}</td>
                        <td>{azn(row.revenue)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={3} className="text-muted">
                        Satış yoxdur
                      </td>
                    </tr>
                  )}
                </Table>
              </div>
            </div>
            <div>
              <h4 className="text-sm font-semibold">Ən çox alan müştərilər</h4>
              <div className="mt-2">
                <Table head={["Müştəri", "Miqdar", "Gəlir"]}>
                  {data.customers.length ? (
                    data.customers.slice(0, 5).map((row) => (
                      <tr key={row.name}>
                        <td className="font-medium">{row.name}</td>
                        <td>{row.qty}</td>
                        <td>{azn(row.revenue)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={3} className="text-muted">
                        Satış yoxdur
                      </td>
                    </tr>
                  )}
                </Table>
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-sm font-semibold">Son satışlar</h4>
            <div className="mt-2">
              <Table head={["Tarix", "Müştəri", "Miqdar", "Vahid qiymət", "Məbləğ", "Kanal"]}>
                {data.recentSales.length ? (
                  data.recentSales.map((row) => (
                    <tr key={row.id}>
                      <td className="whitespace-nowrap">{formatDate(row.occurredOn)}</td>
                      <td>{row.customer || "—"}</td>
                      <td>
                        {row.qty} {data.product.unit}
                      </td>
                      <td>{azn(row.unitPrice)}</td>
                      <td>{azn(row.amount)}</td>
                      <td className="text-muted">{row.channel}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="text-muted">
                      Satış yoxdur
                    </td>
                  </tr>
                )}
              </Table>
            </div>
          </div>
        </div>
      ) : (
        <Empty title="Məlumat yoxdur" />
      )}
    </Modal>
  );
}

export default function Inventory() {
  const inventory = useApi<InventoryData>("/inventory");
  const { canEdit } = useAuth();
  // In the URL, so a search result can link straight to a product.
  const [params, setParams] = useSearchParams();
  const search = params.get("q") ?? "";
  const importing = params.get("import") === "1";
  const setSearch = (value: string) => setParams(value ? { q: value } : {}, { replace: true });
  const [editing, setEditing] = useState<InventoryRow | "new" | null>(null);
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("revenue30");
  const [selected, setSelected] = useState<string | null>(null);
  const reference = useReference();
  const stockFilters = refOptions(reference.data?.groups, "inventory_filters");
  const sortOptions = refOptions(reference.data?.groups, "inventory_sorts");
  const stockStatuses = refOptions(reference.data?.groups, "stock_statuses");
  const stockLabel = refLabels(stockStatuses);
  const stockTone = refTones(stockStatuses);

  const rows = useMemo(() => {
    const all = inventory.data?.products ?? [];
    const term = search.trim().toLowerCase();
    const filtered = all.filter((row) => {
      if (status !== "all" && row.stockStatus !== status) return false;
      if (!term) return true;
      return (
        row.name.toLowerCase().includes(term) ||
        row.sku.toLowerCase().includes(term) ||
        row.category.toLowerCase().includes(term) ||
        row.brand.toLowerCase().includes(term)
      );
    });
    const sorters: Record<string, (a: InventoryRow, b: InventoryRow) => number> = {
      revenue30: (a, b) => b.revenue30 - a.revenue30,
      revenue: (a, b) => b.revenue - a.revenue,
      sold30: (a, b) => b.soldQty30 - a.soldQty30,
      margin: (a, b) => b.margin - a.margin,
      stock: (a, b) => b.stockValue - a.stockValue,
      name: (a, b) => a.name.localeCompare(b.name, "az"),
    };
    return filtered.slice().sort(sorters[sort] ?? sorters.revenue30);
  }, [inventory.data, search, status, sort]);

  const summary = inventory.data?.summary;

  return (
    <>
      <PageHeader
        title="Anbar və məhsul satışları"
        subtitle="Stok qalığı, maya və satış qiyməti, məhsul üzrə satış statistikası — hamısı bazadakı məhsul və satış qeydlərindən hesablanır."
        actions={
          canEdit && (
            <>
              <Button variant="secondary" onClick={() => setParams({ import: "1" })}>
                Fayldan yüklə
              </Button>
              <Button onClick={() => setEditing("new")}>
                Məhsul əlavə et
              </Button>
            </>
          )
        }
      />

      {inventory.error && <ErrorNote message={inventory.error} />}
      <ReferenceNotice error={reference.error} />

      {inventory.loading ? (
        <Loading />
      ) : inventory.data ? (
        <>
          <div className="stat-grid stat-grid-4">
            <StatCard
              label="Məhsul sayı"
              value={String(summary?.products ?? 0)}
              note={`${summary?.stockUnits ?? 0} ədəd stokda`}
            />
            <StatCard
              label="Stok dəyəri (maya ilə)"
              value={azn(summary?.stockValue ?? 0)}
              note={`${summary?.lowStock ?? 0} azalır · ${summary?.outOfStock ?? 0} bitib`}
            />
            <StatCard
              label="Son 30 gün — satılan"
              value={`${summary?.soldQty30 ?? 0} ədəd`}
              note={`${azn(summary?.revenue30 ?? 0)} gəlir`}
            />
            <StatCard
              label="Bütün dövr — gəlir"
              value={azn(summary?.revenue ?? 0)}
              note={`${azn(summary?.profit ?? 0)} mənfəət`}
            />
          </div>

          <Card>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-[17px] font-medium tracking-tight">Məhsullar</h2>
              <div className="grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:flex-wrap sm:items-end">
                <label className="col-span-2 block">
                  <span className="mb-1.5 block text-sm text-muted">Axtarış</span>
                  <div className="flex h-11 items-center gap-2 rounded-lg border border-line bg-surface px-3">
                    <Search size={15} className="text-muted" />
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Ad, SKU, kateqoriya..."
                      className="w-full min-w-0 bg-transparent sm:w-48 text-sm outline-none"
                    />
                  </div>
                </label>
                <div className="col-span-2 sm:w-44">
                  <Select
                    label="Stok statusu"
                    value={status}
                    onChange={setStatus}
                    options={stockFilters}
                  />
                </div>
                <div className="col-span-2 sm:w-52">
                  <Select
                    label="Sıralama"
                    value={sort}
                    onChange={setSort}
                    options={sortOptions}
                  />
                </div>
              </div>
            </div>

            <div className="mt-4">
              {rows.length ? (
                <Table
                  head={["Məhsul", "Stok", "Qiymət", "Son 30 gün", "Bütün dövr", "Marja", "Son satış", ""]}
                >
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <div className="font-medium">{row.name}</div>
                        <div className="text-xs text-muted">
                          {row.sku}
                          {row.category ? ` · ${row.category}` : ""}
                          {row.brand ? ` · ${row.brand}` : ""}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {row.stockTracked ? (
                            <>
                              <span className="font-medium">
                                {row.stockQty} {row.unit}
                              </span>
                              <Badge tone={(stockTone[row.stockStatus] as Tone) ?? "gray"}>
                                {stockLabel[row.stockStatus] ?? row.stockStatus}
                              </Badge>
                            </>
                          ) : (
                            <Badge tone="amber">Stok yazılmayıb</Badge>
                          )}
                        </div>
                        {row.stockTracked && <div className="text-xs text-muted">min. {row.minStock}</div>}
                      </td>
                      <td className="whitespace-nowrap">
                        <div>{azn(row.salePrice)}</div>
                        <div className={`text-xs ${row.costPrice ? "text-muted" : "text-warn"}`}>{row.costPrice ? `maya ${azn(row.costPrice)}` : "maya yazılmayıb"}</div>
                      </td>
                      <td className="whitespace-nowrap">
                        <div>{row.soldQty30} {row.unit}</div>
                        <div className="text-xs text-muted">{azn(row.revenue30)}</div>
                      </td>
                      <td className="whitespace-nowrap">
                        <div>{row.soldQty} {row.unit}</div>
                        <div className="text-xs text-muted">{azn(row.revenue)}</div>
                      </td>
                      <td className="whitespace-nowrap">{row.costPrice ? `${row.margin}%` : "—"}</td>
                      <td className="whitespace-nowrap text-muted">
                        {row.lastSaleAt ? formatDate(row.lastSaleAt) : "—"}
                      </td>
                      <td>
                        <div className="flex gap-2">
                        {canEdit && (
                          <button onClick={() => setEditing(row)} className="rounded-md border border-line p-1.5 text-muted hover:text-accent" aria-label={`${row.name} — redaktə et`}>
                            <Pencil size={14} />
                          </button>
                        )}
                        <button
                          onClick={() => setSelected(row.id)}
                          className="flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-medium hover:bg-surface"
                        >
                          <ArrowUpRight size={14} /> Detallı
                        </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <Empty
                  title={inventory.data.products.length ? "Məhsul tapılmadı" : "Kataloq boşdur"}
                  text={
                    inventory.data.products.length
                      ? "Axtarış və ya stok filtri heç bir məhsula uyğun gəlmir."
                      : "Məhsulları Excel faylından yükləyin və ya bir-bir əlavə edin."
                  }
                />
              )}
            </div>
          </Card>

          <Notice>
            <span className="inline-flex items-center gap-2">
              <Package size={16} />
              Stok və satış rəqəmləri məhsul kartlarındakı qiymətlərdən və satış qeydlərindən hesablanır; ləğv edilmiş
              satışlar nəzərə alınmır. 30 günlük pəncərə: {formatDate(inventory.data.window.from30)} –{" "}
              {formatDate(inventory.data.window.to)}.
            </span>
          </Notice>
        </>
      ) : null}

      {importing && (
        <Modal title="Məhsul kataloqunu yüklə" onClose={() => setParams({})} wide>
          <ImportPanel kind="products" onDone={inventory.reload} />
        </Modal>
      )}
      {editing && <ProductForm product={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={inventory.reload} />}
      {selected && <ProductDetails productId={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
