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
  await db.query(
    `INSERT INTO ai_documents (id, org_id, title, source, category, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [documentId, input.orgId, input.title, input.source, input.category, nowIso()],
  );
  const chunks = chunkText(input.body);
  const vectors = await embed(chunks);
  for (let i = 0; i < chunks.length; i += 1) {
    await db.query(
      `INSERT INTO ai_chunks (id, document_id, org_id, ordinal, content, embedding, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [randomUUID(), documentId, input.orgId, i, chunks[i], JSON.stringify(vectors[i]), nowIso()],
    );
  }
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
  const rows = await db.query<{
    id: string;
    document_id: string;
    title: string;
    source: string;
    content: string;
    embedding: string;
  }>(
    `SELECT c.id, c.document_id, d.title, d.source, c.content, c.embedding
       FROM ai_chunks c
       JOIN ai_documents d ON d.id = c.document_id
      WHERE c.org_id = $1 OR c.org_id IS NULL`,
    [orgId],
  );
  if (!rows.length) return [];
  const queryVector = (await embed([query]))[0] ?? localEmbedding(query);
  return rows
    .map((row) => {
      let vector: number[] = [];
      try {
        vector = JSON.parse(row.embedding) as number[];
      } catch {
        vector = [];
      }
      return {
        id: row.id,
        documentId: row.document_id,
        title: row.title,
        source: row.source,
        content: row.content,
        score: Math.round(cosine(queryVector, vector) * 1000) / 1000,
      };
    })
    .sort((a, b) => b.score - a.score)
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
      ].join("\n"),
    },
    {
      role: "user" as const,
      content: `KONTEKST:\n${context || "(əlavə sənəd tapılmadı)"}\n\nFAKTLAR (sistem tərəfindən hesablanıb):\n${facts}\n\nSUAL: ${question}`,
    },
  ];

  const result = await chat(messages);
  if (!result.configured) {
    return { answer: "", citations: sources.map(toCitation), configured: false };
  }
  return { answer: result.content, citations: sources.map(toCitation), configured: true };
}

function toCitation(source: ChunkSource) {
  return {
    title: source.title,
    source: source.source,
    snippet: source.content.slice(0, 220),
  };
}

export { chunkText, localEmbedding };
