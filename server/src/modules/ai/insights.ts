/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/client.js";
import { addDays, formatAzDate, formatAzMonth, nowIso, todayIso } from "../../lib/dates.js";
import { inventoryOverview } from "../../lib/inventory.js";
import { analyticsSummary, getProfile, monthlySeries, refreshObligations, taxMonthsAround } from "../../lib/store.js";
import { azn } from "../../lib/money.js";
import { isAiConfigured, isTrendConfigured } from "../../env.js";
import { fetchMarketTrends } from "../trends/serpapi.js";
import { groundedAnswer } from "./rag.js";
import { chat } from "./client.js";

export interface TrendSignal {
  id: string;
  org_id: string;
  category: string;
  keyword: string;
  source: string;
  direction: "up" | "down" | "flat";
  score: number;
  captured_at: string;
  meta: string;
  created_at: string;
}

interface Growth {
  current: number;
  previous: number;
}

/** Last 30 days against the 30 days before, per product. */
async function productGrowth(db: Db, orgId: string): Promise<Map<string, Growth>> {
  const from30 = addDays(todayIso(), -29);
  const recent = { $gte: ["$occurred_on", from30] };
  const rows = await db.collection("sales").aggregate<Growth & { _id: string | null }>([
    { $match: { org_id: orgId, occurred_on: { $gte: addDays(from30, -30) }, status: { $ne: "cancelled" } } },
    {
      $group: {
        _id: "$product_id",
        current: { $sum: { $cond: [recent, "$amount", 0] } },
        previous: { $sum: { $cond: [recent, 0, "$amount"] } },
      },
    },
  ]);
  return new Map(rows.map((row) => [row._id ?? "", { current: row.current, previous: row.previous }]));
}

/**
 * Refreshes demand signals: the company's own sales per category, plus Google
 * Trends interest for its strongest categories and brands when a provider is set.
 */
export async function collectSignals(db: Db, orgId: string): Promise<TrendSignal[]> {
  const [products, growth] = await Promise.all([
    db.collection<{ id: string; category: string; brand: string }>("products").find(
      { org_id: orgId },
      { projection: { id: 1, category: 1, brand: 1 } },
    ),
    productGrowth(db, orgId),
  ]);
  const byId = new Map(products.map((row) => [row.id, row]));
  const categories = new Map<string, Growth>();
  const keywords = new Map<string, { category: string; revenue: number }>();
  for (const [productId, { current, previous }] of growth) {
    const product = byId.get(productId);
    const category = product?.category || "Digər";
    const row = categories.get(category) ?? { current: 0, previous: 0 };
    row.current += current;
    row.previous += previous;
    categories.set(category, row);
    for (const word of [product?.category, product?.brand]) {
      if (!word) continue;
      const known = keywords.get(word) ?? { category, revenue: 0 };
      known.revenue += current;
      keywords.set(word, known);
    }
  }

  const base = { org_id: orgId, captured_at: todayIso(), created_at: nowIso() };
  const signals: TrendSignal[] = [];
  for (const [category, { current, previous }] of categories) {
    if (current === 0 && previous === 0) continue;
    signals.push({
      ...base,
      id: randomUUID(),
      category,
      keyword: category,
      source: "internal_sales",
      direction: current > previous * 1.05 ? "up" : current < previous * 0.95 ? "down" : "flat",
      score: previous > 0 ? Math.max(1, Math.min(100, Math.round((current / previous) * 50))) : 70,
      meta: JSON.stringify({ current30: current, previous30: previous }),
    });
  }

  const refreshed = ["internal_sales"];
  if (isTrendConfigured && keywords.size) {
    const top = [...keywords.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 5).map(([word]) => word);
    try {
      for (const trend of await fetchMarketTrends(top)) {
        signals.push({
          ...base,
          id: randomUUID(),
          category: keywords.get(trend.keyword)?.category ?? trend.keyword,
          keyword: trend.keyword,
          source: "google_trends",
          direction: trend.direction,
          score: trend.score,
          meta: JSON.stringify({ recent: trend.recent, earlier: trend.earlier }),
        });
      }
      refreshed.push("google_trends");
    } catch (error) {
      // Keep the previous market signals when the provider is unavailable.
      console.error("[trends]", error instanceof Error ? error.message : error);
    }
  }

  await db.collection("trend_signals").deleteMany({ org_id: orgId, source: { $in: refreshed } });
  await db.collection<TrendSignal>("trend_signals").insertMany(signals);
  return signals;
}

/** Deterministic product/stock recommendations from inventory, sales and trend signals. */
export async function generateRecommendations(db: Db, orgId: string): Promise<any[]> {
  const [overview, signals] = await Promise.all([
    inventoryOverview(db, orgId),
    db.collection<TrendSignal>("trend_signals").find({ org_id: orgId }),
  ]);
  const created: any[] = [];
  const market = signals.filter((row) => row.source !== "internal_sales" && row.direction !== "flat");
  const marketFor = (product: { category: string; brand: string }) =>
    market.find((row) => row.keyword === product.brand || row.keyword === product.category);

  const push = (kind: string, productId: string | null, title: string, rationale: string, action: string, score: number) => {
    const row = {
      id: randomUUID(),
      org_id: orgId,
      kind,
      product_id: productId,
      title,
      rationale,
      action,
      sources: market.length ? "inventory, sales, trends" : "inventory, sales",
      score,
      confidence: Math.min(95, 55 + Math.round(score / 3)),
      status: "new",
      created_at: nowIso(),
    };
    created.push(row);
  };

  for (const product of overview.products) {
    const trend = marketFor(product);
    const trendNote = trend
      ? ` Bazarda «${trend.keyword}» üzrə maraq ${trend.direction === "up" ? "yüksəlir" : "azalır"} (${formatAzDate(trend.captured_at)}).`
      : "";
    const boost = trend?.direction === "up" ? 4 : 0;
    const unit = product.unit || "ədəd";

    // Stock is unknown for products created from a sales file until someone fills it in.
    if (product.stockTracked && product.stockStatus === "out" && product.soldQty90 > 0) {
      push("stock", product.id, `${product.name} — stok bitib`, `Anbarda qalıq yoxdur; son 30 gündə ${product.soldQty30} ${unit} satılıb.${trendNote}`, "Tədarükçü ilə təcili sifarişi təsdiqləyin və müştərilərə gözləmə müddətini bildirin.", 95 + boost);
    } else if (product.stockTracked && product.stockStatus === "low") {
      const target = Math.max(product.minStock * 2, Math.ceil(product.soldQty30 * (trend?.direction === "up" ? 1.2 : 1)));
      push("stock", product.id, `${product.name} üçün ehtiyat azalır`, `Qalıq minimum həddədir (${product.stockQty} ${unit}, min. ${product.minStock}); son 30 gündə ${product.soldQty30} ${unit} satılıb.${trendNote}`, `Ən azı ${Math.max(1, Math.ceil(target - product.stockQty))} ${unit} sifariş edin.`, 80 + boost);
    } else if (product.stockTracked && trend?.direction === "down" && product.daysCover !== null && product.daysCover > 60) {
      push("price", product.id, `${product.name} — tələb azalır`, `Stok ${Math.round(product.daysCover)} günlükdür.${trendNote}`, "5% endirim kampaniyası ilə artıq qalığı dövriyyəyə buraxın.", 65);
    }
    if (product.costPrice > 0 && product.margin < 15 && product.revenue30 > 0) {
      push("price", product.id, `${product.name} — marja aşağıdır`, `Son 30 gündə gəlir ${azn(product.revenue30)}, marja ${product.margin}%.`, "Qiyməti 5–8% artırın və ya maya dəyərini yenidən danışıqlara çıxarın.", 70);
    }
    if (product.stockTracked && product.soldQty30 === 0 && product.stockQty > 0 && product.stockQty > product.minStock * 2) {
      push("product", product.id, `${product.name} satılmır`, `Son 30 gündə satış olmayıb, anbarda ${product.stockQty} ${unit} qalıq var (${azn(product.stockValue)}).`, "Endirim kampaniyası və ya paket təklifi ilə dövriyyəni sürətləndirin.", 55);
    }
  }

  created.sort((a, b) => b.score - a.score);
  // A long tail of weak advice hides the important part.
  const kept = created.slice(0, 30);
  // Re-running replaces the pending list; accepted and dismissed rows are history.
  await db.collection("recommendations").deleteMany({ org_id: orgId, status: "new" });
  await db.collection("recommendations").insertMany(kept);
  return kept;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/**
 * Copilot answer grounded in the organisation's own numbers. Without a model the
 * computed figures are the answer; with one, the model explains the same facts.
 */
export async function answerQuestion(
  db: Db,
  orgId: string,
  question: string,
  history: ChatTurn[] = [],
): Promise<{ answer: string; citations: { title: string; source: string }[] }> {
  const profile = await getProfile(db, orgId);
  const today = todayIso();
  const month = today.slice(0, 7);
  const [summary, months, overview, obligations, signals] = await Promise.all([
    profile && analyticsSummary(db, orgId, profile, `${month}-01`, today),
    monthlySeries(db, orgId, 6),
    inventoryOverview(db, orgId),
    profile ? refreshObligations(db, orgId, profile, taxMonthsAround(month)) : [],
    db.collection<TrendSignal>("trend_signals").find({ org_id: orgId }, { sort: { captured_at: -1, score: -1 }, limit: 8 }),
  ]);
  const unpaid = obligations.filter((row) => row.status !== "paid" && row.amount_due > 0);
  const top = [...overview.products].filter((p) => p.revenue30 > 0).sort((a, b) => b.revenue30 - a.revenue30).slice(0, 5);
  const weak = overview.products.filter((p) => p.costPrice > 0 && p.revenue30 > 0).sort((a, b) => a.margin - b.margin).slice(0, 3);
  const low = overview.products.filter((p) => p.stockTracked && p.stockStatus !== "ok").slice(0, 8);

  const facts = {
    finance: summary
      ? `Cari ay (${formatAzDate(`${month}-01`)} – ${formatAzDate(today)}): gəlir ${azn(summary.revenue)} (əvvəlki dövrə nisbətən ${summary.change.revenue}%), maya dəyəri ${azn(summary.cogs)}, xərclər ${azn(summary.expenses)}, vergi təxmini ${azn(summary.taxEstimate)}, xalis mənfəət ${azn(summary.netProfit)}, marja ${summary.margin}%, ${summary.orders} satış.`
      : "Maliyyə xülasəsi üçün biznes profili doldurulmayıb.",
    months: months.length ? `Aylar üzrə: ${months.map((m) => `${formatAzMonth(`${m.month}-01`)} — satış ${azn(m.net)}, vergidən əvvəl mənfəət ${azn(m.profit)}`).join("; ")}.` : "",
    top: top.length
      ? `Son 30 gündə ən çox gəlir gətirən məhsullar: ${top.map((p) => `${p.name} (${azn(p.revenue30)}, marja ${p.margin}%)`).join(", ")}.`
      : "Son 30 gündə məhsul üzrə satış yoxdur.",
    weak: weak.length ? `Marjası ən aşağı məhsullar: ${weak.map((p) => `${p.name} (${p.margin}%)`).join(", ")}.` : "",
    stock: low.length
      ? `Stok riski olan məhsullar: ${low.map((p) => `${p.name} (${p.stockQty} ${p.unit}, min. ${p.minStock})`).join(", ")}.`
      : "Hazırda stok riski olan məhsul yoxdur.",
    tax: unpaid.length
      ? `${unpaid.length} ödənilməmiş vergi öhdəliyi var, cəmi ${azn(unpaid.reduce((sum, row) => sum + row.amount_due, 0))}: ${unpaid.slice(0, 6).map((row) => `${row.title} — ${formatAzDate(row.due_date)}, ${azn(row.amount_due)}${row.status === "overdue" ? " (gecikib)" : ""}`).join("; ")}.`
      : "Ödənilməmiş vergi öhdəliyi yoxdur.",
    trends: signals.length
      ? `Trend siqnalları: ${signals.map((row) => `${row.keyword} — ${row.direction === "up" ? "yüksəlir" : row.direction === "down" ? "azalır" : "sabit"} (${row.source === "internal_sales" ? "öz satışlarınız" : "bazar"})`).join("; ")}.`
      : "",
  };

  const q = question.toLocaleLowerCase("az");
  const asks = (...words: string[]) => words.some((word) => q.includes(word));
  const picked = [
    asks("stok", "anbar", "qalıq", "risk", "sifariş") && facts.stock,
    asks("vergi", "ödəniş", "ödənil", "bəyannamə", "ədv", "öhdəlik") && facts.tax,
    asks("marja", "mənfəət", "qazan") && `${facts.finance} ${facts.weak}`,
    asks("trend", "bazar", "tələb") && facts.trends,
    asks("məhsul", "satılan", "gəlir gətir") && facts.top,
    asks("ay üzrə", "dinamika", "müqayisə", "artım") && facts.months,
  ].filter(Boolean);
  const plain = (picked.length ? picked : [facts.finance, facts.top]).join("\n\n");

  const computed = [
    { title: "Satış və məhsul göstəriciləri", source: "satış və məhsul qeydləriniz" },
    { title: "Vergi öhdəlikləri", source: "vergi təqviminiz" },
  ];
  if (!isAiConfigured) return { answer: plain, citations: computed };
  try {
    const grounded = await groundedAnswer(db, orgId, question, Object.values(facts).filter(Boolean).join("\n"), history);
    if (!grounded.answer) return { answer: plain, citations: computed };
    // Numbered sources come first so [1], [2] in the text match the list.
    const seen = new Set<string>();
    const citations = [...grounded.citations.map((c) => ({ title: c.title, source: c.source })), ...computed];
    return { answer: grounded.answer, citations: citations.filter((c) => !seen.has(c.title) && seen.add(c.title)) };
  } catch (error) {
    // A provider outage must never break the assistant.
    console.error("[ai]", error instanceof Error ? error.message : error);
    return { answer: plain, citations: computed };
  }
}

export interface RecommendationRow {
  title?: string;
  rationale?: string;
  action?: string;
  score?: number;
  kind?: string;
}

/**
 * Explains one computed recommendation in prose. Every figure stays the one the
 * rules engine calculated; the model only phrases it and adds legal context.
 */
export async function explainRecommendation(
  db: Db,
  orgId: string,
  row: RecommendationRow,
): Promise<{ explanation: string; configured: boolean }> {
  const fallback = `${row.title ?? ""}\n\n${row.rationale ?? ""}\n\nTəklif olunan addım: ${row.action ?? ""}`;
  if (!isAiConfigured) return { explanation: fallback, configured: false };
  const facts = [
    row.title ? `Tövsiyə: ${row.title}` : "",
    row.rationale ? `Səbəb: ${row.rationale}` : "",
    row.action ? `Təklif olunan addım: ${row.action}` : "",
    row.score !== undefined ? `Prioritet balı: ${row.score}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  try {
    const grounded = await groundedAnswer(db, orgId, `Bu tövsiyəni izah et: ${row.title ?? ""}`, facts);
    if (!grounded.configured || !grounded.answer) return { explanation: fallback, configured: false };
    return { explanation: grounded.answer, configured: true };
  } catch {
    return { explanation: fallback, configured: false };
  }
}

/** One short model-written summary of a freshly generated recommendation batch. */
export async function summarizeRecommendations(rows: RecommendationRow[]): Promise<string> {
  if (!isAiConfigured || rows.length === 0) return "";
  const facts = rows
    .slice(0, 10)
    .map((row) => `- ${row.title ?? ""}: ${row.rationale ?? ""} (addım: ${row.action ?? ""})`)
    .join("\n");
  try {
    const result = await chat([
      {
        role: "system",
        content:
          "Sən BizVision AI adlı biznes analitikisən və Azərbaycan dilində yazırsan. " +
          "Yalnız verilən siyahıya əsaslan: rəqəmləri olduğu kimi saxla, yeni fakt uydurma, " +
          "başlıq və ya bölmə etiketi yazma. 3–4 cümləlik qısa xülasə ver.",
      },
      { role: "user", content: `Tövsiyələr:\n${facts}` },
    ]);
    return result.configured ? result.content.trim() : "";
  } catch {
    return "";
  }
}
