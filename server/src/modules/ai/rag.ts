/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import type { Db } from "../../db/client.js";
import { nowIso } from "../../lib/dates.js";
import { chat, cosine, embed, localEmbedding } from "./client.js";

export interface ChunkSource {
  id: string;
  documentId: string;
  title: string;
  source: string;
  content: string;
  score: number;
}

/** Minimum cosine similarity for a knowledge chunk to be used as context. */
const MIN_RELEVANCE = 0.25;

function chunkText(text: string, maxChars = 900): string[] {
  const paragraphs = text
    .split(/\n\s*\n/g)
    .map((p) => p.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const paragraph of paragraphs) {
    if ((current + "\n\n" + paragraph).length > maxChars && current) {
      chunks.push(current.trim());
      current = paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export async function ingestDocument(
  db: Db,
  input: { orgId: string | null; title: string; source: string; category: string; body: string },
): Promise<{ documentId: string; chunks: number }> {
  const documentId = randomUUID();
  await db.collection("ai_documents").insertOne({ id: documentId, org_id: input.orgId, title: input.title, source: input.source, category: input.category, created_at: nowIso() });
  const chunks = chunkText(input.body);
  const vectors = await embed(chunks);
  await db.collection("ai_chunks").insertMany(
    chunks.map((content, ordinal) => ({
      id: randomUUID(), document_id: documentId, org_id: input.orgId, ordinal, content, embedding: JSON.stringify(vectors[ordinal]), created_at: nowIso(),
    })),
  );
  return { documentId, chunks: chunks.length };
}

/**
 * Retrieve the most relevant chunks for an organisation, always including the
 * shared knowledge base (org_id IS NULL).
 */
export async function retrieve(
  db: Db,
  orgId: string,
  query: string,
  limit = 5,
): Promise<ChunkSource[]> {
  const visible = { org_id: { $in: [orgId, null] } };
  const [chunkRows, docs, [embedded]] = await Promise.all([
    db.collection<any>("ai_chunks").find(visible),
    db.collection<any>("ai_documents").find(visible),
    embed([query]),
  ]);
  const docById = new Map(docs.map((d: any) => [d.id, d]));
  const rows = chunkRows.map((c: any) => {
    const d = docById.get(c.document_id);
    return { id: c.id, document_id: c.document_id, title: d?.title, source: d?.source, content: c.content, embedding: c.embedding };
  });
  if (!rows.length) return [];
  const queryVector = embedded ?? localEmbedding(query);
  // Chunks are embedded with whatever model was configured when they were ingested.
  // Compare each stored vector against an embedding of the same dimension so a
  // model switch (AI key added later) does not turn old local vectors into noise.
  const localQueryVector = localEmbedding(query);
  return rows
    .map((row) => {
      let vector: number[];
      try {
        vector = JSON.parse(row.embedding) as number[];
      } catch {
        vector = [];
      }
      const comparable =
        vector.length === queryVector.length
          ? queryVector
          : vector.length === localQueryVector.length
            ? localQueryVector
            : null;
      return {
        id: row.id,
        documentId: row.document_id,
        title: row.title,
        source: row.source,
        content: row.content,
        score: comparable ? Math.round(cosine(comparable, vector) * 1000) / 1000 : 0,
      };
    })
    .sort((a, b) => b.score - a.score)
    // Below this similarity the chunk is noise (locally hashed vectors score
    // unrelated texts around 0.10–0.15); citing it misleads the model.
    .filter((row) => row.score >= MIN_RELEVANCE)
    .slice(0, limit);
}

export interface GroundedAnswer {
  answer: string;
  citations: { title: string; source: string; snippet: string }[];
  configured: boolean;
}

/**
 * Answers strictly from retrieved context. The financial figures in the prompt
 * are computed by the deterministic engine; the model only explains them.
 */
export async function groundedAnswer(
  db: Db,
  orgId: string,
  question: string,
  facts: string,
  history: { role: "user" | "assistant"; content: string }[] = [],
): Promise<GroundedAnswer> {
  const sources = await retrieve(db, orgId, question, 5);
  const context = sources
    .map((s, i) => `[${i + 1}] ${s.title} (${s.source})\n${s.content}`)
    .join("\n\n");

  const messages = [
    {
      role: "system" as const,
      content: [
        "Sən BizVision AI adlı maliyyə və satış köməkçisisən və Azərbaycan dilində cavab verirsən.",
        "Qaydalar:",
        "1) Yalnız verilən KONTEKST və FAKTLAR-a əsaslan. Rəqəmləri özün uydurma.",
        "2) FAKTLAR bölməsindəki rəqəmləri olduğu kimi istifadə et; onları dəyişmə.",
        "3) Mənbələrə [1], [2] kimi istinad et.",
        "4) Vergi/hüquq məsələlərində qeyd et ki, məlumat məsləhət xarakteri daşıyır və ekspert təsdiqi lazımdır.",
        "5) Qısa, konkret və peşəkar ol. Maksimum 250 söz.",
        "6) «KONTEKST» və ya «FAKTLAR» kimi bölmə adlarını cavabda yazma; birbaşa cavabı ver.",
        "7) Əvvəlki mesajları yalnız söhbətin mövzusunu anlamaq üçün istifadə et; rəqəmləri həmişə son FAKTLAR-dan götür.",
      ].join("\n"),
    },
    ...history,
    {
      role: "user" as const,
      content: `KONTEKST:\n${context || "(əlavə sənəd tapılmadı)"}\n\nFAKTLAR (sistem tərəfindən hesablanıb):\n${facts}\n\nSUAL: ${question}`,
    },
  ];

  const result = await chat(messages);
  if (!result.configured) {
    return { answer: "", citations: sources.map(toCitation), configured: false };
  }
  return { answer: stripSectionLabels(result.content), citations: sources.map(toCitation), configured: true };
}

/** Small models sometimes echo the prompt's section headers back; drop them. */
function stripSectionLabels(text: string): string {
  const labels = "(?:KONTEKST|FAKTLAR|CONTEXT|FACTS)";
  return text
    .replace(new RegExp(`^\\s*\\[?\\s*${labels}\\s*\\]?\\s*:?\\s*$`, "gim"), "")
    .replace(new RegExp(`[\\[(]?\\s*(?:Mənbə|Source|Qeyd)\\s*[:\\-]\\s*${labels}\\s*[\\])]?`, "gi"), "")
    .replace(new RegExp(`\\[\\s*${labels}\\s*\\]`, "gi"), "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toCitation(source: ChunkSource) {
  return {
    title: source.title,
    source: source.source,
    snippet: source.content.slice(0, 220),
  };
}

/**
 * Chunks ingested before an embedding model was configured hold local hashed
 * vectors. Once a real model is available they are re-embedded so semantic
 * search uses the configured AI_EMBED_MODEL instead of the offline fallback.
 */
export async function reindexChunksIfNeeded(db: Db): Promise<number> {
  const rows = await db.collection<any>("ai_chunks").find({});
  if (!rows.length) return 0;
  const probe = (await embed(["probe"]))[0] ?? [];
  if (!probe.length) return 0;
  const stale = rows.filter((row: any) => {
    try {
      return (JSON.parse(row.embedding) as number[]).length !== probe.length;
    } catch {
      return true;
    }
  });
  if (!stale.length) return 0;
  const vectors = await embed(stale.map((row: any) => String(row.content)));
  for (let i = 0; i < stale.length; i += 1) {
    const vector = vectors[i];
    if (!vector || vector.length !== probe.length) continue;
    await db.collection("ai_chunks").updateOne({ id: stale[i].id }, { $set: { embedding: JSON.stringify(vector) } });
  }
  return stale.length;
}

export { chunkText, localEmbedding };
