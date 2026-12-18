/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Db } from "../db/client.js";
import { addDays, addMonths, todayIso } from "./dates.js";
import type { ProductRef } from "./store.js";
import { pct } from "./money.js";

export interface InventoryProductRow {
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
  /** False while the stock of an auto-created product has not been entered. */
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
  /** Days of stock left at the last 30 days' sales pace (null when nothing sold). */
  daysCover: number | null;
}

function stockStatusOf(stockQty: number, minStock: number): "out" | "low" | "ok" {
  if (stockQty <= 0) return "out";
  if (stockQty <= minStock) return "low";
  return "ok";
}

interface ProductSales {
  qty: number;
  revenue: number;
  orders: number;
  qty30: number;
  revenue30: number;
  qty90: number;
  last: string | null;
}

/**
 * Stock on hand plus each product's all-time / 30-day / 90-day sales figures.
 * Everything is derived from the `products` and `sales` rows — nothing is mocked.
 */
export async function inventoryOverview(db: Db, orgId: string) {
  const today = todayIso();
  const from30 = addDays(today, -29);
  const from90 = addDays(today, -89);

  const since = (from: string, value: unknown) => ({ $sum: { $cond: [{ $gte: ["$occurred_on", from] }, value, 0] } });
  const [products, sales] = await Promise.all([
    db
      .collection<ProductRef & { brand: string; unit: string; stock_tracked?: number }>("products")
      .find({ org_id: orgId }, { sort: { name: 1 } }),
    db.collection("sales").aggregate<ProductSales & { _id: string }>([
      { $match: { org_id: orgId, status: { $ne: "cancelled" }, product_id: { $ne: null } } },
      {
        $group: {
          _id: "$product_id",
          qty: { $sum: "$qty" },
          revenue: { $sum: "$amount" },
          orders: { $sum: 1 },
          qty30: since(from30, "$qty"),
          revenue30: since(from30, "$amount"),
          qty90: since(from90, "$qty"),
          last: { $max: "$occurred_on" },
        },
      },
    ]),
  ]);
  const acc = new Map<string, ProductSales>(sales.map((row) => [row._id, row]));

  const rows: InventoryProductRow[] = products.map((product) => {
    const stats = acc.get(product.id) ?? {
      qty: 0,
      revenue: 0,
      orders: 0,
      qty30: 0,
      revenue30: 0,
      qty90: 0,
      last: null,
    };
    const costPrice = Number(product.cost_price);
    const stockQty = Number(product.stock_qty);
    const minStock = Number(product.min_stock);
    const stockTracked = product.stock_tracked !== 0;
    const profit = Math.round(stats.revenue - costPrice * stats.qty);
    const dailyRate = stats.qty30 / 30;
    return {
      id: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category ?? "",
      brand: product.brand ?? "",
      unit: product.unit ?? "ədəd",
      costPrice,
      salePrice: Number(product.sale_price),
      stockQty,
      minStock,
      stockValue: Math.round(Math.max(0, stockQty) * costPrice),
      stockStatus: stockTracked ? stockStatusOf(stockQty, minStock) : "ok",
      stockTracked,
      soldQty: stats.qty,
      revenue: stats.revenue,
      profit,
      margin: pct(profit, stats.revenue),
      orders: stats.orders,
      soldQty30: stats.qty30,
      revenue30: stats.revenue30,
      soldQty90: stats.qty90,
      lastSaleAt: stats.last,
      daysCover: stockTracked && dailyRate > 0 ? Math.round((Math.max(0, stockQty) / dailyRate) * 10) / 10 : null,
    };
  });

  const summary = {
    products: rows.length,
    stockUnits: rows.reduce((sum, row) => sum + row.stockQty, 0),
    stockValue: rows.reduce((sum, row) => sum + row.stockValue, 0),
    lowStock: rows.filter((row) => row.stockStatus === "low").length,
    outOfStock: rows.filter((row) => row.stockStatus === "out").length,
    soldQty30: rows.reduce((sum, row) => sum + row.soldQty30, 0),
    revenue30: rows.reduce((sum, row) => sum + row.revenue30, 0),
    revenue: rows.reduce((sum, row) => sum + row.revenue, 0),
    profit: rows.reduce((sum, row) => sum + row.profit, 0),
  };

  return { products: rows, summary, asOf: today, window: { from30, from90, to: today } };
}

/** Full sales history and breakdown for one product of the organisation. */
export async function productSalesStats(db: Db, orgId: string, productId: string, months = 12) {
  const productRaw = await db.collection<any>("products").findOne({ id: productId, org_id: orgId });
  if (!productRaw) return null;
  const product = {
    id: productRaw.id, sku: productRaw.sku, name: productRaw.name, category: productRaw.category,
    brand: productRaw.brand, unit: productRaw.unit, cost_price: productRaw.cost_price,
    sale_price: productRaw.sale_price, stock_qty: productRaw.stock_qty, min_stock: productRaw.min_stock,
  };

  const salesRaw = await db
    .collection<any>("sales")
    .find({ org_id: orgId, product_id: productId, status: { $ne: "cancelled" } }, { sort: { occurred_on: 1, created_at: 1 } });
  const sales = salesRaw
    .map((s: any) => ({
      id: s.id, occurred_on: s.occurred_on, customer_name: s.customer_name, qty: s.qty,
      unit_price: s.unit_price, amount: s.amount, vat_amount: s.vat_amount, channel: s.channel, status: s.status,
    }));

  const today = todayIso();
  const from30 = addDays(today, -29);
  const from90 = addDays(today, -89);
  const costPrice = Number(product.cost_price);

  let qty = 0;
  let revenue = 0;
  let vat = 0;
  let qty30 = 0;
  let revenue30 = 0;
  let qty90 = 0;
  let revenue90 = 0;
  const monthly = new Map<string, { month: string; qty: number; revenue: number; profit: number }>();
  const channels = new Map<string, { channel: string; qty: number; revenue: number; orders: number }>();
  const customers = new Map<string, { name: string; qty: number; revenue: number; orders: number }>();

  for (const sale of sales) {
    const saleQty = Number(sale.qty);
    const amount = Number(sale.amount);
    qty += saleQty;
    revenue += amount;
    vat += Number(sale.vat_amount);
    if (sale.occurred_on >= from30) {
      qty30 += saleQty;
      revenue30 += amount;
    }
    if (sale.occurred_on >= from90) {
      qty90 += saleQty;
      revenue90 += amount;
    }

    const monthKey = sale.occurred_on.slice(0, 7);
    const bucket = monthly.get(monthKey) ?? { month: monthKey, qty: 0, revenue: 0, profit: 0 };
    bucket.qty += saleQty;
    bucket.revenue += amount;
    bucket.profit += amount - costPrice * saleQty;
    monthly.set(monthKey, bucket);

    const channelKey = sale.channel || "digər";
    const channel = channels.get(channelKey) ?? { channel: channelKey, qty: 0, revenue: 0, orders: 0 };
    channel.qty += saleQty;
    channel.revenue += amount;
    channel.orders += 1;
    channels.set(channelKey, channel);

    const customerKey = sale.customer_name || "—";
    const customer = customers.get(customerKey) ?? { name: customerKey, qty: 0, revenue: 0, orders: 0 };
    customer.qty += saleQty;
    customer.revenue += amount;
    customer.orders += 1;
    customers.set(customerKey, customer);
  }

  // Zero-filled monthly series ending with the current month.
  const series: { month: string; qty: number; revenue: number; profit: number }[] = [];
  const count = Math.min(36, Math.max(1, months));
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const key = addMonths(`${today.slice(0, 7)}-01`, -offset).slice(0, 7);
    series.push(monthly.get(key) ?? { month: key, qty: 0, revenue: 0, profit: 0 });
  }

  const profit = revenue - costPrice * qty;
  const stockQty = Number(product.stock_qty);
  const minStock = Number(product.min_stock);
  const dailyRate = qty30 / 30;

  return {
    product: {
      id: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category ?? "",
      brand: product.brand ?? "",
      unit: product.unit ?? "ədəd",
      costPrice,
      salePrice: Number(product.sale_price),
      stockQty,
      minStock,
    },
    totals: {
      qty,
      revenue,
      vat,
      profit,
      margin: pct(profit, revenue),
      orders: sales.length,
      averagePrice: qty > 0 ? Math.round(revenue / qty) : 0,
      firstSaleAt: sales[0]?.occurred_on ?? null,
      lastSaleAt: sales[sales.length - 1]?.occurred_on ?? null,
    },
    windows: {
      d30: { qty: qty30, revenue: revenue30, profit: revenue30 - costPrice * qty30 },
      d90: { qty: qty90, revenue: revenue90, profit: revenue90 - costPrice * qty90 },
    },
    monthly: series,
    channels: [...channels.values()].sort((a, b) => b.revenue - a.revenue),
    customers: [...customers.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10),
    recentSales: sales
      .slice()
      .reverse()
      .slice(0, 15)
      .map((sale) => ({
        id: sale.id,
        occurredOn: sale.occurred_on,
        customer: sale.customer_name,
        qty: Number(sale.qty),
        unitPrice: Number(sale.unit_price),
        amount: Number(sale.amount),
        vat: Number(sale.vat_amount),
        channel: sale.channel,
      })),
    stock: {
      qty: stockQty,
      min: minStock,
      value: stockQty * costPrice,
      status: stockStatusOf(stockQty, minStock),
      daysCover: dailyRate > 0 ? Math.round((stockQty / dailyRate) * 10) / 10 : null,
    },
    pricing: {
      cost: costPrice,
      sale: Number(product.sale_price),
      marginPerUnit: Number(product.sale_price) - costPrice,
      markup: costPrice > 0 ? pct(Number(product.sale_price) - costPrice, costPrice) : 0,
      potentialStockValue: stockQty * Number(product.sale_price),
    },
    asOf: today,
  };
}
