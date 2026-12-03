import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound, badRequest, unavailable } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso, monthRange, yearOf, monthOf, addDays, formatAzMonth } from "../lib/dates.js";
import { sqliteSafe } from "../lib/util.js";
import { formatQepik, percent } from "../lib/money.js";
import { analyticsSummary, byProduct, getProfile, listSales, monthlySeries } from "../lib/store.js";
import { chat, chatStream, localEmbedding } from "../modules/ai/client.js";
import { groundedAnswer, ingestDocument, retrieve } from "../modules/ai/rag.js";
import { env, isAiConfigured } from "../env.js";

interface SignalInput {
  category: string;
  keyword: string;
  direction: "up" | "down" | "flat";
  score: number;
  source: string;
  meta?: Record<string, unknown>;
}

async function buildFacts(db: Db, orgId: string): Promise<string> {
  const profile = await getProfile(db, orgId);
  if (!profile) return "";
  const today = todayIso();
  const range = monthRange(yearOf(today), monthOf(today));
  const summary = await analyticsSummary(db, orgId, profile, range.start, today);
  const series = await monthlySeries(db, orgId, 6);
  const products = await byProduct(db, orgId, addDays(today, -90), today);
  const obligations = await db.query<{ title: string; due_date: string; amount_due: number; status: string }>(
    `SELECT title, due_date, amount_due, status FROM tax_obligations
      WHERE org_id = $1 AND status <> 'paid' ORDER BY due_date ASC LIMIT 5`,
    [orgId],
  );
  const signals = await db.query<{ keyword: string; direction: string; score: number; category: string }>(
    `SELECT keyword, direction, score, category FROM trend_signals WHERE org_id = $1 ORDER BY captured_at DESC LIMIT 5`,
    [orgId],
  );

  return [
    `Şirkət: ${profile.legal_name} (VÖEN ${profile.voen}), vergi rejimi: ${profile.tax_mode}.`,
    `Cari ay (${formatAzMonth(today)}): gəlir ${formatQepik(summary.revenue)} AZN, ƏDV ${formatQepik(summary.vat)} AZN, xalis mənfəət ${formatQepik(summary.netProfit)} AZN, marja ${summary.margin}%.`,
    `Aylıq dinamika: ${series.map((m) => `${m.month}: gəlir ${formatQepik(m.net)}`).join("; ")}.`,
    `Ən güclü məhsullar: ${products
      .slice(0, 5)
      .map((p) => `${p.name} (gəlir ${formatQepik(p.revenue)}, marja ${p.margin}%, qalıq ${p.stockQty ?? "bilinmir"})`)
      .join("; ")}.`,
    obligations.length
      ? `Yaxınlaşan öhdəliklər: ${obligations
          .map((o) => `${o.title} ${o.due_date} tarixində ${formatQepik(Number(o.amount_due))} AZN`)
          .join("; ")}.`
      : "Yaxınlaşan vergi öhdəliyi yoxdur.",
    signals.length
      ? `Trend siqnalları: ${signals.map((s) => `${s.keyword} (${s.direction}, bal ${s.score})`).join("; ")}.`
      : "Trend siqnalı hələ toplanmayıb.",
  ].join("\n");
}

function deterministicInsight(facts: string): string {
  return [
    "AI modeli hələ qoşulmayıb, ona görə yalnız sistemdə hesablanmış göstəriciləri göstərirəm:",
    facts,
    "Model qoşulduqdan sonra bu rəqəmlər əsasında izah və tövsiyə verəcəyəm.",
  ].join("\n\n");
}

export function aiRoutes(db: Db): Router {
  const router = Router();

  router.get(
    "/ai/status",
    handler(async (req, res) => {
      requireOrg(req);
      const documents = await db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM ai_documents`);
      const chunks = await db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM ai_chunks`);
      res.json({
        configured: isAiConfigured,
        model: isAiConfigured ? env.ai.chatModel : null,
        embedModel: isAiConfigured ? env.ai.embedModel : "local-hash-384",
        documents: Number(documents?.count ?? 0),
        chunks: Number(chunks?.count ?? 0),
        dataResidencyNote: isAiConfigured
          ? `Məlumat ${new URL(env.ai.baseUrl).host} ünvanına göndərilir. Fərdi məlumatların xaricə ötürülməsi üçün AI_BASE_URL-i ölkə daxilindəki modelə yönəldin.`
          : "Xarici model qoşulmayıb; bütün hesablamalar lokal aparılır.",
      });
    }),
  );

  router.get(
    "/ai/conversations",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT id, title, created_at FROM ai_conversations WHERE org_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [auth.orgId],
      );
      res.json({ conversations: rows });
    }),
  );

  router.get(
    "/ai/conversations/:id",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const conversation = await db.one(
        `SELECT * FROM ai_conversations WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!conversation) throw notFound("Söhbət tapılmadı");
      const messages = await db.query(`SELECT * FROM ai_messages WHERE conversation_id = $1 ORDER BY created_at`, [
        req.params.id,
      ]);
      res.json({ conversation, messages });
    }),
  );

  router.post(
    "/ai/chat",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const body = parse(
        z.object({
          question: z.string().min(2).max(2000),
          conversationId: z.string().optional(),
          stream: z.boolean().optional().default(false),
        }),
        req.body,
      );
      const facts = await buildFacts(db, auth.orgId);
      const sources = await retrieve(db, auth.orgId, body.question, 4);

      let conversationId = body.conversationId;
      if (conversationId) {
        const exists = await db.one(`SELECT id FROM ai_conversations WHERE id = $1 AND org_id = $2`, [
          conversationId,
          auth.orgId,
        ]);
        if (!exists) conversationId = undefined;
      }
      if (!conversationId) {
        conversationId = randomUUID();
        await db.query(
          `INSERT INTO ai_conversations (id, org_id, user_id, title, created_at) VALUES ($1,$2,$3,$4,$5)`,
          [conversationId, auth.orgId, auth.userId, body.question.slice(0, 60), nowIso()],
        );
      }

      await db.query(
        `INSERT INTO ai_messages (id, conversation_id, role, content, created_at) VALUES ($1,$2,'user',$3,$4)`,
        [randomUUID(), conversationId, body.question, nowIso()],
      );

      const citations = sources.map((source) => ({
        title: source.title,
        source: source.source,
        snippet: source.content.slice(0, 220),
      }));

      if (!isAiConfigured) {
        const answer = deterministicInsight(facts);
        await db.query(
          `INSERT INTO ai_messages (id, conversation_id, role, content, citations, created_at)
           VALUES ($1,$2,'assistant',$3,$4,$5)`,
          [randomUUID(), conversationId, answer, JSON.stringify(citations), nowIso()],
        );
        res.json({ configured: false, conversationId, answer, citations, facts });
        return;
      }

      if (body.stream) {
        res.setHeader("content-type", "text/event-stream; charset=utf-8");
        res.setHeader("cache-control", "no-cache, no-transform");
        res.setHeader("connection", "keep-alive");
        res.write(`event: meta\ndata: ${JSON.stringify({ conversationId, citations })}\n\n`);
        let full = "";
        try {
          const prompt = [
            {
              role: "system" as const,
              content:
                "Sən BizVision AI maliyyə köməkçisisən, Azərbaycan dilində cavab verirsən. Yalnız verilən FAKTLAR və KONTEKSTə əsaslan, rəqəmləri uydurma, mənbələrə [1],[2] kimi istinad et, 250 sözdən çox yazma.",
            },
            {
              role: "user" as const,
              content: `KONTEKST:\n${sources.map((s, i) => `[${i + 1}] ${s.title}: ${s.content}`).join("\n") || "(yoxdur)"}\n\nFAKTLAR:\n${facts}\n\nSUAL: ${body.question}`,
            },
          ];
          for await (const delta of chatStream(prompt)) {
            full += delta;
            res.write(`event: delta\ndata: ${JSON.stringify({ text: delta })}\n\n`);
          }
          res.write(`event: done\ndata: ${JSON.stringify({ conversationId })}\n\n`);
        } catch (error) {
          res.write(`event: error\ndata: ${JSON.stringify({ message: String(error) })}\n\n`);
        } finally {
          if (full) {
            await db.query(
              `INSERT INTO ai_messages (id, conversation_id, role, content, citations, created_at)
               VALUES ($1,$2,'assistant',$3,$4,$5)`,
              [randomUUID(), conversationId, full, JSON.stringify(citations), nowIso()],
            );
          }
          res.end();
        }
        return;
      }

      const result = await groundedAnswer(db, auth.orgId, body.question, facts);
      const answer = result.answer || deterministicInsight(facts);
      await db.query(
        `INSERT INTO ai_messages (id, conversation_id, role, content, citations, created_at)
         VALUES ($1,$2,'assistant',$3,$4,$5)`,
        [randomUUID(), conversationId, answer, JSON.stringify(citations), nowIso()],
      );
      res.json({ configured: true, conversationId, answer, citations, facts });
    }),
  );

  router.post(
    "/ai/ingest",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          title: z.string().min(2).max(200),
          source: z.string().max(200).default("Daxili sənəd"),
          category: z.string().max(60).default("general"),
          body: z.string().min(20).max(200_000),
          scope: z.enum(["org", "global"]).default("org"),
        }),
        req.body,
      );
      if (body.scope === "global") requireRole(req, "admin");
      const result = await ingestDocument(db, {
        orgId: body.scope === "global" ? null : auth.orgId,
        title: body.title,
        source: body.source,
        category: body.category,
        body: body.body,
      });
      res.status(201).json(result);
    }),
  );

  router.get(
    "/ai/documents",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT id, title, source, category, created_at, (SELECT COUNT(*) FROM ai_chunks c WHERE c.document_id = d.id) AS chunks
           FROM ai_documents d WHERE org_id = $1 OR org_id IS NULL ORDER BY created_at DESC LIMIT 50`,
        [auth.orgId],
      );
      res.json({ documents: rows });
    }),
  );

  // ---------------- Trends ----------------
  router.get(
    "/trends/signals",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT * FROM trend_signals WHERE org_id = $1 ORDER BY captured_at DESC LIMIT 60`,
        [auth.orgId],
      );
      res.json({ signals: rows, provider: env.trend.provider });
    }),
  );

  router.post(
    "/trends/refresh",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const signals = await collectSignals(db, auth.orgId);
      await audit(db, req, "trends.refresh", "trend_signal", null, { count: signals.length });
      res.json({ collected: signals.length, signals });
    }),
  );

  router.post(
    "/trends/import",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          signals: z
            .array(
              z.object({
                category: z.string().max(80).default(""),
                keyword: z.string().min(1).max(120),
                direction: z.enum(["up", "down", "flat"]).default("up"),
                score: z.number().min(0).max(100).default(50),
              }),
            )
            .min(1),
        }),
        req.body,
      );
      for (const signal of body.signals) {
        await db.query(
          `INSERT INTO trend_signals (id, org_id, category, keyword, source, direction, score, captured_at, meta)
           VALUES ($1,$2,$3,$4,'manual',$5,$6,$7,'{}')`,
          [randomUUID(), auth.orgId, signal.category, signal.keyword, signal.direction, signal.score, nowIso()],
        );
      }
      res.status(201).json({ imported: body.signals.length });
    }),
  );

  // ---------------- Recommendations ----------------
  router.get(
    "/recommendations",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT * FROM recommendations WHERE org_id = $1 ORDER BY score DESC, created_at DESC LIMIT 40`,
        [auth.orgId],
      );
      res.json({ recommendations: rows });
    }),
  );

  router.post(
    "/recommendations/generate",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const generated = await generateRecommendations(db, auth.orgId);
      await audit(db, req, "recommendations.generate", "recommendation", null, { count: generated.length });
      res.json({ generated: generated.length, recommendations: generated });
    }),
  );

  router.patch(
    "/recommendations/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(z.object({ status: z.enum(["new", "accepted", "dismissed"]) }), req.body);
      const row = await db.one(`SELECT id FROM recommendations WHERE id = $1 AND org_id = $2`, [
        req.params.id,
        auth.orgId,
      ]);
      if (!row) throw notFound("Tövsiyə tapılmadı");
      await db.query(`UPDATE recommendations SET status = $1 WHERE id = $2`, [body.status, req.params.id]);
      res.json({ ok: true });
    }),
  );

  router.post(
    "/recommendations/:id/explain",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const row = await db.one<{ title: string; rationale: string; action: string; sources: string }>(
        `SELECT title, rationale, action, sources FROM recommendations WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!row) throw notFound("Tövsiyə tapılmadı");
      const facts = await buildFacts(db, auth.orgId);
      if (!isAiConfigured) {
        res.json({
          configured: false,
          explanation: `${row.title}\n\n${row.rationale}\n\nTəklif olunan addım: ${row.action}`,
        });
        return;
      }
      const result = await chat([
        {
          role: "system",
          content:
            "Sən BizVision AI maliyyə köməkçisisən. Azərbaycan dilində, 3-4 cümlə ilə, yalnız verilən fakta əsaslanaraq tövsiyəni izah et. Yeni rəqəm uydurma.",
        },
        {
          role: "user",
          content: `FAKTLAR:\n${facts}\n\nTÖVSİYƏ: ${row.title}\nSƏBƏB: ${row.rationale}\nADDIM: ${row.action}`,
        },
      ]);
      res.json({ configured: true, explanation: result.content });
    }),
  );

  return router;
}

/** Deterministic scoring engine — the LLM only narrates, never invents numbers. */
export async function generateRecommendations(db: Db, orgId: string) {
  const profile = await getProfile(db, orgId);
  if (!profile) return [];
  const today = todayIso();
  const from = addDays(today, -90);
  const products = await byProduct(db, orgId, from, today);
  const signals = await db.query<{ keyword: string; direction: string; score: number; category: string }>(
    `SELECT keyword, direction, score, category FROM trend_signals WHERE org_id = $1 ORDER BY captured_at DESC LIMIT 40`,
    [orgId],
  );

  const signalFor = (category: string, name: string) => {
    const needle = sqliteSafe(`${category} ${name}`.toLowerCase());
    return signals.find((signal) => {
      const haystack = `${signal.category} ${signal.keyword}`.toLowerCase();
      return haystack.includes(needle.split(" ")[0] ?? "") || needle.includes(signal.keyword.toLowerCase());
    });
  };

  const drafts: {
    kind: string;
    productId: string | null;
    title: string;
    rationale: string;
    action: string;
    sources: unknown;
    score: number;
    confidence: number;
  }[] = [];

  for (const product of products.slice(0, 25)) {
    const days = 90;
    const velocity = product.qty / days;
    const stock = product.stockQty ?? 0;
    const daysLeft = velocity > 0 ? stock / velocity : 999;
    const signal = signalFor(product.category, product.name);

    const minStock = product.minStock ?? 0;
    if (stock <= minStock || daysLeft < 14) {
      const suggestedQty = Math.max(Math.ceil(velocity * 30), Math.ceil(minStock * 2), 1);
      const urgency = stock <= 0 ? 95 : daysLeft < 7 ? 88 : 72;
      drafts.push({
        kind: "stock",
        productId: product.productId,
        title: `${product.name}: stok əmri lazımdır`,
        rationale: `Son 90 gündə ${product.qty} ədəd satılıb (gündə ~${velocity.toFixed(2)}). Qalıq ${stock} ədəd, minimum ${minStock}. ${daysLeft < 14 ? `Mövcud tempdə ${Math.max(1, Math.floor(daysLeft))} günə tükənir.` : "Qalıq minimum həddə çatıb."}`,
        action: `Növbəti 30 gün üçün təxminən ${suggestedQty} ədəd sifariş edin.`,
        sources: [],
        score: urgency,
        confidence: 0.9,
      });
    }

    if (signal?.direction === "up" && product.margin < 35) {
      const increase = product.margin < 20 ? 7 : 5;
      const newPrice = product.salePrice ? Math.round(product.salePrice * (1 + increase / 100)) : null;
      drafts.push({
        kind: "price",
        productId: product.productId,
        title: `${product.name}: qiymət fürsəti`,
        rationale: `Kateqoriyada tələb yüksəlir ("${signal.keyword}", bal ${signal.score}), marja isə ${product.margin}%-dir.`,
        action: newPrice
          ? `Qiyməti ${increase}% artırmağı nəzərdən keçirin (təxmini ${formatQepik(newPrice)} AZN).`
          : `Qiyməti ${increase}% artırmağı nəzərdən keçirin.`,
        sources: [signal.keyword],
        score: 68 + Math.round(signal.score / 5),
        confidence: 0.72,
      });
    }

    if (product.margin < 22 && product.revenue > 0) {
      drafts.push({
        kind: "supplier",
        productId: product.productId,
        title: `${product.name}: tədarükçü ilə yenidən danışıq`,
        rationale: `Marja ${product.margin}%-dir və maya dəyəri gəlirin böyük hissəsini tutur.`,
        action: "Alternativ tədarükçü təklifi alın və ya topdansatış qiymətində endirim müzakirə edin.",
        sources: [],
        score: 55,
        confidence: 0.6,
      });
    }
  }

  const categories = new Set(products.map((p) => p.category).filter(Boolean));
  for (const signal of signals.filter((s) => s.direction === "up")) {
    if (signal.category && !categories.has(signal.category)) {
      drafts.push({
        kind: "product",
        productId: null,
        title: `Yeni kateqoriya imkanı: ${signal.keyword}`,
        rationale: `Bazarda "${signal.keyword}" üzrə tələb yüksəlir (bal ${signal.score}), lakin bu kateqoriyada satışınız yoxdur.`,
        action: "Pilot olaraq kiçik partiya ilə sınaqdan keçirin.",
        sources: [signal.keyword],
        score: 60,
        confidence: 0.55,
      });
    }
  }

  await db.query(`DELETE FROM recommendations WHERE org_id = $1 AND status = 'new'`, [orgId]);
  const inserted: Record<string, unknown>[] = [];
  for (const draft of drafts.slice(0, 30)) {
    const id = randomUUID();
    await db.query(
      `INSERT INTO recommendations (id, org_id, kind, product_id, title, rationale, action, sources, score, confidence, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'new',$11)`,
      [
        id,
        orgId,
        draft.kind,
        draft.productId,
        draft.title,
        draft.rationale,
        draft.action,
        JSON.stringify(draft.sources),
        draft.score,
        draft.confidence,
        nowIso(),
      ],
    );
    inserted.push({ id, ...draft });
  }
  return inserted;
}

/** Collects trend signals from the configured provider, or derives them from internal sales. */
export async function collectSignals(db: Db, orgId: string): Promise<SignalInput[]> {
  const collected: SignalInput[] = [];

  if (env.trend.provider === "serpapi" && env.trend.apiKey) {
    const rows = await db.query<{ category: string }>(
      `SELECT DISTINCT category FROM products WHERE org_id = $1 AND category <> '' LIMIT 5`,
      [orgId],
    );
    for (const row of rows) {
      try {
        const url = `https://serpapi.com/search.json?engine=google_trends&q=${encodeURIComponent(row.category)}&data_type=TIMESERIES&api_key=${env.trend.apiKey}`;
        const res = await fetch(url);
        if (!res.ok) continue;
        const data = (await res.json()) as {
          interest_over_time?: { timeline_data?: { values?: { extracted_value?: number }[] }[] };
        };
        const points = (data.interest_over_time?.timeline_data ?? [])
          .flatMap((entry) => entry.values ?? [])
          .map((value) => value.extracted_value ?? 0);
        if (points.length < 4) continue;
        const half = Math.floor(points.length / 2);
        const first = points.slice(0, half).reduce((a, b) => a + b, 0) / half;
        const second = points.slice(half).reduce((a, b) => a + b, 0) / (points.length - half);
        const change = first ? ((second - first) / first) * 100 : 0;
        collected.push({
          category: row.category,
          keyword: row.category,
          direction: change > 5 ? "up" : change < -5 ? "down" : "flat",
          score: Math.min(100, Math.round(Math.abs(change))),
          source: "google_trends",
          meta: { change: Math.round(change * 10) / 10 },
        });
      } catch {
        // A single failing keyword must not abort the refresh.
      }
    }
  }

  if (!collected.length) {
    const rows = await db.query<{ category: string; recent: number; previous: number }>(
      `SELECT COALESCE(NULLIF(p.category, ''), 'digər') AS category,
              SUM(CASE WHEN s.occurred_on >= $2 THEN s.amount ELSE 0 END) AS recent,
              SUM(CASE WHEN s.occurred_on < $2 THEN s.amount ELSE 0 END) AS previous
         FROM sales s LEFT JOIN products p ON p.id = s.product_id
        WHERE s.org_id = $1 AND s.occurred_on >= $3 AND s.status <> 'cancelled'
        GROUP BY COALESCE(NULLIF(p.category, ''), 'digər')`,
      [orgId, addDays(todayIso(), -30), addDays(todayIso(), -60)],
    );
    for (const row of rows) {
      const recent = Number(row.recent);
      const previous = Number(row.previous);
      if (recent === 0 && previous === 0) continue;
      const change = previous ? ((recent - previous) / previous) * 100 : 100;
      collected.push({
        category: row.category,
        keyword: row.category,
        direction: change > 5 ? "up" : change < -5 ? "down" : "flat",
        score: Math.min(100, Math.round(Math.abs(change))),
        source: "internal_sales",
        meta: { change: Math.round(change * 10) / 10, recent, previous },
      });
    }
  }

  for (const signal of collected) {
    await db.query(
      `INSERT INTO trend_signals (id, org_id, category, keyword, source, direction, score, captured_at, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        randomUUID(),
        orgId,
        signal.category,
        signal.keyword,
        signal.source,
        signal.direction,
        signal.score,
        nowIso(),
        JSON.stringify(signal.meta ?? {}),
      ],
    );
  }
  return collected;
}

export { localEmbedding, unavailable, badRequest, percent, listSales, chat };
