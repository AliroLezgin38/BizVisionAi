/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router, type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso } from "../lib/dates.js";
import { env, isAiConfigured, isEmbedConfigured, isTrendConfigured } from "../env.js";
import { fireWebhooks } from "../lib/util.js";
import {
  answerQuestion,
  collectSignals,
  explainRecommendation,
  generateRecommendations,
  summarizeRecommendations,
  type ChatTurn,
} from "../modules/ai/insights.js";

export const DEFAULT_SUGGESTIONS = [
  "Bu ay ən çox gəlir gətirən məhsullar hansılardır?",
  "Vergi öhdəliklərim nə qədərdir və nə vaxt ödənilməlidir?",
  "Marjamı necə artıra bilərəm?",
  "Hansı məhsulda stok riski var?",
];

/** Keeps one account from exhausting the model quota (per server instance). */
const aiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.userId ?? "anonymous",
  message: { error: "Çox sayda sorğu göndərdiniz. Bir dəqiqədən sonra yenidən yoxlayın.", code: "rate_limited" },
});

export function aiRoutes(db: Db): Router {
  const router = Router();
  const conversations = db.collection<{ id: string; title: string; created_at: string }>("ai_conversations");
  const messages = db.collection<{ role: "user" | "assistant"; content: string; citations: string; created_at: string }>("ai_messages");
  const knowledge = (orgId: string) => ({ org_id: { $in: [orgId, null] } });

  router.get("/ai/status", handler(async (req, res) => {
    const { orgId } = requireOrg(req);
    const [documents, chunks] = await Promise.all([
      db.collection("ai_documents").countDocuments(knowledge(orgId)),
      db.collection("ai_chunks").countDocuments(knowledge(orgId)),
    ]);
    res.json({
      documents,
      chunks,
      configured: isAiConfigured,
      model: isAiConfigured ? env.ai.chatModel : null,
      embedModel: env.ai.embedModel,
      embedConfigured: isEmbedConfigured,
      trendProvider: isTrendConfigured ? "google_trends" : null,
      dataResidencyNote: "Rəqəmlər sistemdə hesablanır; xarici modelə yalnız aqreqasiya olunmuş göstəricilər göndərilir.",
    });
  }));

  router.get("/ai/suggestions", handler(async (_req, res) => {
    const rows = await db.collection<{ text: string }>("ai_suggestions").find({}, { sort: { sort_order: 1 } });
    res.json({ suggestions: rows.map((row) => row.text) });
  }));

  router.get("/ai/documents", handler(async (req, res) => {
    const { orgId } = requireOrg(req);
    const [documents, counts] = await Promise.all([
      db.collection<{ id: string }>("ai_documents").find(
        knowledge(orgId),
        { sort: { title: 1 }, projection: { id: 1, title: 1, source: 1, category: 1 } },
      ),
      db.collection("ai_chunks").aggregate<{ _id: string; count: number }>([
        { $match: knowledge(orgId) },
        { $group: { _id: "$document_id", count: { $sum: 1 } } },
      ]),
    ]);
    const chunks = new Map(counts.map((row) => [row._id, row.count]));
    res.json({ documents: documents.map((row) => ({ ...row, chunks: chunks.get(row.id) ?? 0 })) });
  }));

  router.get("/ai/conversations", handler(async (req, res) => {
    const auth = requireOrg(req);
    res.json({ conversations: await conversations.find({ org_id: auth.orgId, user_id: auth.userId }, { sort: { created_at: -1 }, limit: 30 }) });
  }));

  /** Conversations are private to the person who started them. */
  async function ownConversation(req: Request, id: string) {
    const auth = requireOrg(req);
    const row = await conversations.findOne({ id, org_id: auth.orgId, user_id: auth.userId });
    if (!row) throw notFound("Söhbət tapılmadı");
    return row;
  }

  router.get("/ai/conversations/:id/messages", handler(async (req, res) => {
    const { id } = await ownConversation(req, String(req.params.id));
    const rows = await messages.find({ conversation_id: id }, { sort: { created_at: 1 } });
    res.json({ messages: rows.map((row) => ({ role: row.role, content: row.content, citations: JSON.parse(row.citations || "[]") })) });
  }));

  router.delete("/ai/conversations/:id", handler(async (req, res) => {
    const { id } = await ownConversation(req, String(req.params.id));
    await Promise.all([messages.deleteMany({ conversation_id: id }), conversations.deleteOne({ id })]);
    res.json({ ok: true });
  }));

  router.post("/ai/chat", aiLimiter, handler(async (req, res) => {
    const auth = requireOrg(req);
    const body = parse(z.object({
      question: z.string().trim().min(1).max(2000),
      conversationId: z.string().max(80).nullable().optional(),
    }), req.body);
    const askedAt = nowIso();
    let conversationId = body.conversationId ?? "";
    let history: ChatTurn[] = [];
    if (conversationId) {
      await ownConversation(req, conversationId);
      const recent = await messages.find({ conversation_id: conversationId }, { sort: { created_at: -1 }, limit: 6 });
      history = recent.reverse().map(({ role, content }) => ({ role, content: content.slice(0, 1500) }));
    } else {
      conversationId = randomUUID();
      await db.collection("ai_conversations").insertOne({
        id: conversationId, org_id: auth.orgId, user_id: auth.userId, title: body.question.slice(0, 80), created_at: askedAt,
      });
    }
    const { answer, citations } = await answerQuestion(db, auth.orgId, body.question, history);
    await db.collection("ai_messages").insertMany([
      { id: randomUUID(), conversation_id: conversationId, role: "user", content: body.question, citations: "[]", created_at: askedAt },
      { id: randomUUID(), conversation_id: conversationId, role: "assistant", content: answer, citations: JSON.stringify(citations), created_at: nowIso() },
    ]);
    res.json({ conversationId, answer, citations });
  }));

  // ---------------- Trend signals ----------------
  router.get("/trends/signals", handler(async (req, res) => {
    const auth = requireOrg(req);
    const signals = await db.collection("trend_signals").find({ org_id: auth.orgId }, { sort: { captured_at: -1, score: -1 }, limit: 200 });
    res.json({ signals, provider: isTrendConfigured ? "Google Trends (AZ)" : "daxili satış" });
  }));

  router.post("/trends/refresh", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const signals = await collectSignals(db, auth.orgId);
    await audit(db, req, "trends.refresh", "trend_signal", null, { collected: signals.length });
    res.json({ collected: signals.length, signals });
  }));

  router.post("/trends/import", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({
      signals: z.array(z.object({
        keyword: z.string().trim().min(1).max(120),
        category: z.string().trim().max(120).default(""),
        direction: z.enum(["up", "down", "flat"]).default("flat"),
        score: z.number().min(0).max(100).default(50),
      })).min(1).max(100),
    }), req.body);
    await db.collection("trend_signals").insertMany(body.signals.map((signal) => ({
      id: randomUUID(), org_id: auth.orgId, ...signal, source: "manual", captured_at: todayIso(), meta: "{}", created_at: nowIso(),
    })));
    res.status(201).json({ imported: body.signals.length });
  }));

  // ---------------- Recommendations ----------------
  const listRecommendations = handler(async (req, res) => {
    const auth = requireOrg(req);
    const recommendations = await db.collection("recommendations").find({ org_id: auth.orgId }, { sort: { score: -1 }, limit: 300 });
    res.json({ recommendations });
  });
  router.get("/recommendations", listRecommendations);
  router.get("/ai/recommendations", listRecommendations);

  router.post("/recommendations/generate", aiLimiter, handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const generated = await generateRecommendations(db, auth.orgId);
    const [summary] = await Promise.all([
      summarizeRecommendations(generated),
      fireWebhooks(db, auth.orgId, "recommendation.generated", { count: generated.length }),
    ]);
    await audit(db, req, "recommendations.generate", "recommendation", null, { count: generated.length });
    res.json({ generated: generated.length, recommendations: generated, summary, aiConfigured: isAiConfigured });
  }));

  const patchRecommendation = handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({ status: z.enum(["new", "accepted", "dismissed"]) }), req.body);
    const updated = await db
      .collection("recommendations")
      .updateOne({ id: req.params.id, org_id: auth.orgId }, { $set: { status: body.status, decided_at: nowIso() } });
    if (!updated) throw notFound("Tövsiyə tapılmadı");
    res.json({ ok: true });
  });
  router.patch("/recommendations/:id", patchRecommendation);
  router.patch("/ai/recommendations/:id", patchRecommendation);

  router.post("/recommendations/:id/explain", aiLimiter, handler(async (req, res) => {
    const auth = requireOrg(req);
    const row = await db.collection<any>("recommendations").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!row) throw notFound("Tövsiyə tapılmadı");
    const result = await explainRecommendation(db, auth.orgId, row);
    res.json(result);
  }));

  return router;
}

export async function seedAiSuggestions(db: Db): Promise<void> {
  await db.collection("ai_suggestions").bulkWrite(
    DEFAULT_SUGGESTIONS.map((text, index) => ({
      updateOne: {
        filter: { text },
        update: { $setOnInsert: { id: randomUUID(), text, sort_order: index, created_at: nowIso() } },
        upsert: true,
      },
    })),
  );
}
