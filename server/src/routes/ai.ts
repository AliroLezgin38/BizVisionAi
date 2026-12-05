/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso } from "../lib/dates.js";
import { env, isAiConfigured, isEmbedConfigured } from "../env.js";
import {
  answerQuestion,
  collectSignals as collectInsightSignals,
  explainRecommendation,
  generateRecommendations as generateInsightRecommendations,
  summarizeRecommendations,
} from "../modules/ai/insights.js";

export const DEFAULT_SUGGESTIONS = [
  "Bu ay ən çox gəlir gətirən məhsullar hansılardır?",
  "Vergi öhdəliklərim nə qədərdir və nə vaxt ödənilməlidir?",
  "Marjamı necə artıra bilərəm?",
  "Hansı məhsulda stok riski var?",
];

export function aiRoutes(db: Db): Router {
  const router = Router();

  router.get("/ai/status", handler(async (req, res) => {
    requireOrg(req);
    const documents = await db.collection("ai_documents").countDocuments({});
    const chunks = await db.collection("ai_chunks").countDocuments({});
    res.json({
      documents,
      chunks,
      configured: isAiConfigured,
      model: isAiConfigured ? env.ai.chatModel : null,
      embedModel: env.ai.embedModel,
      embedConfigured: isEmbedConfigured,
      dataResidencyNote: "Rəqəmlər sistemdə hesablanır; xarici modelə yalnız aqreqasiya olunmuş göstəricilər göndərilir.",
    });
  }));

  router.get("/ai/suggestions", handler(async (_req, res) => {
    const rows = await db.collection<any>("ai_suggestions").find({});
    rows.sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    res.json({ suggestions: rows.map((r: any) => r.text) });
  }));

  router.get("/ai/documents", handler(async (req, res) => {
    const auth = requireOrg(req);
    const rows = await db.collection<any>("ai_documents").find({ org_id: auth.orgId });
    res.json({ documents: rows.map((r: any) => ({ id: r.id, title: r.title, source: r.source, category: r.category, chunks: 0 })) });
  }));

  router.get("/ai/conversations", handler(async (req, res) => {
    const auth = requireOrg(req);
    const rows = (await db.collection<any>("ai_conversations").find({ org_id: auth.orgId })).sort((a: any, b: any) => (a.created_at < b.created_at ? 1 : -1));
    res.json({ conversations: rows });
  }));

  router.post("/ai/conversations", handler(async (req, res) => {
    const auth = requireOrg(req);
    const id = randomUUID();
    await db.collection("ai_conversations").insertOne({ id, org_id: auth.orgId, user_id: auth.userId, title: "Yeni söhbət", created_at: nowIso() });
    res.status(201).json({ id });
  }));

  router.get("/ai/conversations/:id/messages", handler(async (req, res) => {
    const auth = requireOrg(req);
    const conv = await db.collection<any>("ai_conversations").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!conv) throw notFound("Söhbət tapılmadı");
    const messages = (await db.collection<any>("ai_messages").find({ conversation_id: req.params.id })).sort((a: any, b: any) => (a.created_at < b.created_at ? -1 : 1));
    res.json({ messages });
  }));

  router.post("/ai/conversations/:id/messages", handler(async (req, res) => {
    const auth = requireOrg(req);
    const body = parse(z.object({ content: z.string().min(1) }), req.body);
    const conv = await db.collection<any>("ai_conversations").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!conv) throw notFound("Söhbət tapılmadı");
    const userMsgId = randomUUID();
    await db.collection("ai_messages").insertOne({ id: userMsgId, conversation_id: req.params.id, role: "user", content: body.content, citations: "[]", created_at: nowIso() });
    const answer = await answerQuestion(db, auth.orgId, body.content);
    const assistantMsgId = randomUUID();
    await db.collection("ai_messages").insertOne({ id: assistantMsgId, conversation_id: req.params.id, role: "assistant", content: answer.answer, citations: JSON.stringify(answer.citations), created_at: nowIso() });
    res.json({ userMessageId: userMsgId, assistantMessageId: assistantMsgId, content: answer.answer });
  }));

  router.post("/ai/chat", handler(async (req, res) => {
    const auth = requireOrg(req);
    const body = parse(z.object({
      question: z.string().min(1),
      conversationId: z.string().nullable().optional(),
    }), req.body);
    let conversationId = body.conversationId ?? null;
    if (!conversationId) {
      conversationId = randomUUID();
      await db.collection("ai_conversations").insertOne({
        id: conversationId, org_id: auth.orgId, user_id: auth.userId,
        title: body.question.slice(0, 80), created_at: nowIso(),
      });
    }
    await db.collection("ai_messages").insertOne({
      id: randomUUID(), conversation_id: conversationId, role: "user",
      content: body.question, citations: "[]", created_at: nowIso(),
    });
    const answer = await answerQuestion(db, auth.orgId, body.question);
    await db.collection("ai_messages").insertOne({
      id: randomUUID(), conversation_id: conversationId, role: "assistant",
      content: answer.answer, citations: JSON.stringify(answer.citations), created_at: nowIso(),
    });
    res.json({ conversationId, answer: answer.answer, citations: answer.citations });
  }));

  // ---------------- Trend signals ----------------
  router.get("/trends/signals", handler(async (req, res) => {
    const auth = requireOrg(req);
    const rows = await db.collection<any>("trend_signals").find({ org_id: auth.orgId });
    rows.sort((a: any, b: any) => (String(a.captured_at) < String(b.captured_at) ? 1 : -1));
    res.json({ signals: rows, provider: "internal_sales" });
  }));

  router.post("/trends/refresh", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const signals = await collectInsightSignals(db, auth.orgId);
    await audit(db, req, "trends.refresh", "trend_signal", null, { collected: signals.length });
    res.json({ collected: signals.length, signals });
  }));

  router.post("/trends/import", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({
      signals: z.array(z.object({
        keyword: z.string().min(1),
        category: z.string().default(""),
        direction: z.enum(["up", "down", "flat"]).default("flat"),
        score: z.number().min(0).max(100).default(50),
      })).min(1),
    }), req.body);
    for (const signal of body.signals) {
      await db.collection("trend_signals").insertOne({
        id: randomUUID(), org_id: auth.orgId, category: signal.category, keyword: signal.keyword,
        source: "manual", direction: signal.direction, score: signal.score,
        captured_at: todayIso(), meta: "{}", created_at: nowIso(),
      });
    }
    res.status(201).json({ imported: body.signals.length });
  }));

  // ---------------- Recommendations ----------------
  const listRecommendations = handler(async (req, res) => {
    const auth = requireOrg(req);
    const rows = (await db.collection<any>("recommendations").find({ org_id: auth.orgId }))
      .sort((a: any, b: any) => (b.score ?? 0) - (a.score ?? 0));
    res.json({ recommendations: rows });
  });
  router.get("/recommendations", listRecommendations);
  router.get("/ai/recommendations", listRecommendations);

  router.post("/recommendations/generate", handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const generated = await generateInsightRecommendations(db, auth.orgId);
    const summary = await summarizeRecommendations(generated);
    await audit(db, req, "recommendations.generate", "recommendation", null, { count: generated.length });
    res.json({ generated: generated.length, recommendations: generated, summary, aiConfigured: isAiConfigured });
  }));

  const patchRecommendation = handler(async (req, res) => {
    const auth = requireRole(req, "accountant");
    const body = parse(z.object({ status: z.enum(["new", "accepted", "dismissed"]) }), req.body);
    const row = await db.collection<any>("recommendations").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!row) throw notFound("Tövsiyə tapılmadı");
    await db.collection("recommendations").updateOne({ id: row.id }, { $set: { status: body.status } });
    res.json({ ok: true });
  });
  router.patch("/recommendations/:id", patchRecommendation);
  router.patch("/ai/recommendations/:id", patchRecommendation);

  router.post("/recommendations/:id/explain", handler(async (req, res) => {
    const auth = requireOrg(req);
    const row = await db.collection<any>("recommendations").findOne({ id: req.params.id, org_id: auth.orgId });
    if (!row) throw notFound("Tövsiyə tapılmadı");
    const result = await explainRecommendation(db, auth.orgId, row);
    res.json(result);
  }));

  return router;
}

export async function collectSignals(db: Db, orgId: string): Promise<any[]> {
  return collectInsightSignals(db, orgId);
}

export async function generateRecommendations(db: Db, orgId: string): Promise<any[]> {
  return generateInsightRecommendations(db, orgId);
}

export async function seedAiSuggestions(db: Db): Promise<void> {
  const count = await db.collection("ai_suggestions").countDocuments({});
  if (count > 0) return;
  for (let i = 0; i < DEFAULT_SUGGESTIONS.length; i += 1) {
    await db.collection("ai_suggestions").insertOne({ id: randomUUID(), text: DEFAULT_SUGGESTIONS[i], sort_order: i, created_at: nowIso() });
  }
}
