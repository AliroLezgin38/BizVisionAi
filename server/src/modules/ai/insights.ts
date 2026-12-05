/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/client.js";
import { addDays, todayIso, nowIso, monthRange } from "../../lib/dates.js";
import { inventoryOverview } from "../../lib/inventory.js";
import { analyticsSummary, getProfile } from "../../lib/store.js";
import { azn } from "../../lib/money.js";
import { isAiConfigured } from "../../env.js";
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

/** Derives demand signals from the organisation's own sales (last 30 vs prior 30 days). */
export async function collectSignals(db: Db, orgId: string): Promise<TrendSignal[]> {
  const today = todayIso();
  const from30 = addDays(today, -29);
  const from60 = addDays(today, -59);

  const products = await db.collection<any>("products").find({ org_id: orgId });
  const byId = new Map(products.map((p: any) => [p.id, p]));
  const sales = (await db.collection<any>("sales").find({ org_id: orgId })).filter((s: any) => s.status !== "cancelled");

  const groups = new Map<string, { current: number; previous: number }>();
  for (const sale of sales) {
    const category = String(byId.get(sale.product_id)?.category ?? "Digər");
    const row = groups.get(category) ?? { current: 0, previous: 0 };
    if (String(sale.occurred_on) >= from30) row.current += Number(sale.amount ?? 0);
    else if (String(sale.occurred_on) >= from60) row.previous += Number(sale.amount ?? 0);
    groups.set(category, row);
  }

  await db.collection("trend_signals").deleteMany({ org_id: orgId, source: "internal_sales" });

  const signals: TrendSignal[] = [];
  for (const [category, { current, previous }] of groups) {
    if (current === 0 && previous === 0) continue;
    const direction: TrendSignal["direction"] = current > previous * 1.05 ? "up" : current < previous * 0.95 ? "down" : "flat";
    const score = previous > 0 ? Math.max(1, Math.min(100, Math.round((current / previous) * 50))) : current > 0 ? 70 : 50;
    const signal: TrendSignal = {
      id: randomUUID(),
      org_id: orgId,
      category,
      keyword: category,
      source: "internal_sales",
      direction,
      score,
      captured_at: today,
      meta: JSON.stringify({ current30: current, previous30: previous }),
      created_at: nowIso(),
    };
    await db.collection("trend_signals").insertOne({ ...signal } as unknown as Record<string, unknown>);
    signals.push(signal);
  }
  return signals;
}

/** Deterministic product/stock recommendations derived from real inventory and sales rows. */
export async function generateRecommendations(db: Db, orgId: string): Promise<any[]> {
  const overview = await inventoryOverview(db, orgId);
  const created: any[] = [];

  // Re-running the engine must replace the pending list, not append to it.
  // Accepted/dismissed rows keep their history.
  await db.collection("recommendations").deleteMany({ org_id: orgId, status: "new" });

  const push = async (kind: string, productId: string | null, title: string, rationale: string, action: string, score: number) => {
    const row = {
      id: randomUUID(),
      org_id: orgId,
      kind,
      product_id: productId,
      title,
      rationale,
      action,
      sources: "inventory, sales",
      score,
      confidence: Math.min(95, 55 + Math.round(score / 3)),
      status: "new",
      created_at: nowIso(),
    };
    await db.collection("recommendations").insertOne(row);
    created.push(row);
  };

  for (const product of overview.products) {
    if (product.stockStatus === "out") {
      await push("stock", product.id, `${product.name} — stok bitib`, `Anbarda qalıq yoxdur; son 30 gündə ${product.soldQty30} ədəd satılıb.`, "Tədarükçü ilə təcili sifarişi təsdiqləyin və müştərilərə gözləmə müddətini bildirin.", 95);
    } else if (product.stockStatus === "low") {
      await push("stock", product.id, `${product.name} üçün ehtiyat azalır`, `Qalıq minimum həddə yaxındır (${product.stockQty} ədəd, min. ${product.minStock}).`, `Ən azı ${Math.max(1, product.soldQty30)} ədəd sifariş edin.`, 80);
    }
    if (product.margin < 15 && product.revenue30 > 0) {
      await push("price", product.id, `${product.name} — marja aşağıdır`, `Son 30 gündə gəlir ${azn(product.revenue30)}, marja ${product.margin}%.`, "Qiyməti 5–8% artırın və ya maya dəyərini yenidən danışıqlara çıxarın.", 70);
    }
    if (product.soldQty30 === 0 && product.stockQty > product.minStock * 2) {
      await push("product", product.id, `${product.name} satılmır`, `Son 30 gündə satış olmayıb, anbarda ${product.stockQty} ədəd qalıq var.`, "Endirim kampaniyası və ya paket təklifi ilə dövriyyəni sürətləndirin.", 55);
    }
  }

  created.sort((a, b) => b.score - a.score);
  return created.slice(0, 12);
}

/** Deterministic answer for the copilot; grounded in the organisation's own numbers. */
export async function answerQuestion(db: Db, orgId: string, question: string): Promise<{ answer: string; citations: { title: string; source: string }[] }> {
  const profile = await getProfile(db, orgId);
  const today = todayIso();
  const range = monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
  const summary = profile ? await analyticsSummary(db, orgId, profile, range.start, range.end) : null;
  const overview = await inventoryOverview(db, orgId);
  const obligations = (await db.collection<any>("tax_obligations").find({ org_id: orgId })).filter((o: any) => o.status !== "paid");

  const low = overview.products.filter((p) => p.stockStatus !== "ok").slice(0, 3);
  const top = [...overview.products].sort((a, b) => b.revenue30 - a.revenue30).slice(0, 3);
  const q = question.toLowerCase();
  const lines: string[] = [];

  if (q.includes("stok") || q.includes("risk")) {
    lines.push(low.length ? `Stok riski olan məhsullar: ${low.map((p) => `${p.name} (${p.stockQty} ədəd)`).join(", ")}.` : "Hazırda stok riski olan məhsul yoxdur.");
  } else if (q.includes("vergi") || q.includes("ödəniş")) {
    const total = obligations.reduce((sum: number, o: any) => sum + Number(o.amount_due ?? 0), 0);
    lines.push(obligations.length ? `${obligations.length} ödənilməmiş vergi öhdəliyi var, ümumi ${azn(total)}.` : "Ödənilməmiş vergi öhdəliyi yoxdur.");
  } else if (q.includes("marja") || q.includes("mənfəət")) {
    lines.push(summary ? `Cari ay üzrə xalis mənfəət ${azn(summary.netProfit)}, marja ${summary.margin}%.` : "Maliyyə xülasəsi üçün profil məlumatı çatmır.");
    if (low.length) lines.push(`Marjanı qorumaq üçün əvvəlcə ${low[0].name} üzrə maya dəyərini yoxlayın.`);
  } else {
    lines.push(summary ? `Cari ay üzrə gəlir ${azn(summary.revenue)}, xalis mənfəət ${azn(summary.netProfit)}, marja ${summary.margin}%.` : "Cari ay üzrə maliyyə məlumatı hələ yoxdur.");
  }

  if (top.length) {
    lines.push(`Ən çox gəlir gətirən məhsullar: ${top.map((p) => `${p.name} (${azn(p.revenue30)})`).join(", ")}.`);
  }

  const facts = lines.join(" ");
  const computed = [
    { title: "Satış və məhsul göstəriciləri", source: "sales, products" },
    { title: "Vergi öhdəlikləri", source: "tax_obligations" },
  ];

  // Without a model the computed figures are the answer. With AI configured the
  // model only rewrites/explains the same numbers plus retrieved knowledge chunks.
  if (!isAiConfigured) return { answer: facts, citations: computed };

  try {
    const grounded = await groundedAnswer(db, orgId, question, facts);
    if (!grounded.configured || !grounded.answer) return { answer: facts, citations: computed };
    const seen = new Set<string>();
    const citations = [...grounded.citations.map((c) => ({ title: c.title, source: c.source })), ...computed]
      .filter((c) => (seen.has(c.title) ? false : seen.add(c.title)));
    return { answer: grounded.answer, citations };
  } catch {
    // A provider outage must never break the assistant.
    return { answer: facts, citations: computed };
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
