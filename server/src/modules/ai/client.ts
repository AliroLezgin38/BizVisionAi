/**
 * Provider-neutral client for any OpenAI-compatible chat/embeddings API.
 * Point AI_BASE_URL at a locally hosted model to keep data inside Azerbaijan
 * (Law 998-IIIQ restricts cross-border transfer of personal data).
 */

import { createHash } from "node:crypto";
import { env, isAiConfigured, isEmbedConfigured } from "../../env.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatResult {
  content: string;
  model: string;
  configured: boolean;
}

export const AI_EMBED_DIM = 384;

/**
 * Deterministic local embeddings (hashed bag of character n-grams).
 * Used when no AI key is configured so semantic-ish search still works offline;
 * real embeddings are used automatically once the key is present.
 */
export function localEmbedding(text: string, dim = AI_EMBED_DIM): number[] {
  const vector = new Array<number>(dim).fill(0);
  const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
  const tokens = normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const grams: string[] = [];
  for (const token of tokens) {
    grams.push(`w:${token}`);
    const padded = ` ${token} `;
    for (let i = 0; i < padded.length - 2; i += 1) grams.push(`g:${padded.slice(i, i + 3)}`);
  }
  for (const gram of grams) {
    const hash = createHash("sha1").update(gram).digest();
    const index = hash.readUInt32BE(0) % dim;
    const sign = hash[4] % 2 === 0 ? 1 : -1;
    vector[index] += sign;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => Number((value / norm).toFixed(6)));
}

export function cosine(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 0;
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (!na || !nb) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

async function request<T>(baseUrl: string, apiKey: string, path: string, body: unknown, timeoutMs = 45_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`AI API ${res.status}: ${text.slice(0, 300)}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Set when the provider rejects /embeddings (chat-only providers such as Groq
 * do). Further calls use local vectors instead of repeating a failed request.
 */
let embeddingsUnsupported = false;

export function embeddingsAvailable(): boolean {
  return isEmbedConfigured && !embeddingsUnsupported;
}

export async function embed(texts: string[]): Promise<number[][]> {
  if (!isEmbedConfigured || embeddingsUnsupported) return texts.map((text) => localEmbedding(text));
  try {
    const data = await request<{ data: { embedding: number[] }[] }>(env.ai.embedBaseUrl, env.ai.embedApiKey, "/embeddings", {
      model: env.ai.embedModel,
      input: texts,
    });
    return data.data.map((item) => item.embedding);
  } catch (error) {
    // Only a definitive 4xx means the model cannot embed; transient failures retry next time.
    if (error instanceof Error && /^AI API 4\d\d/.test(error.message)) embeddingsUnsupported = true;
    return texts.map((text) => localEmbedding(text));
  }
}

export async function chat(messages: ChatMessage[], temperature = 0.2): Promise<ChatResult> {
  if (!isAiConfigured) {
    return { content: "", model: "unconfigured", configured: false };
  }
  const data = await request<{ choices: { message: { content: string } }[]; model: string }>(env.ai.baseUrl, env.ai.apiKey, "/chat/completions", {
    model: env.ai.chatModel,
    messages,
    temperature,
  });
  return {
    content: data.choices?.[0]?.message?.content?.trim() ?? "",
    model: data.model ?? env.ai.chatModel,
    configured: true,
  };
}

/** Streams a chat completion and yields text deltas. */
export async function* chatStream(messages: ChatMessage[], temperature = 0.2): AsyncGenerator<string> {
  if (!isAiConfigured) return;
  const res = await fetch(`${env.ai.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${env.ai.apiKey}`,
    },
    body: JSON.stringify({ model: env.ai.chatModel, messages, temperature, stream: true }),
  });
  if (!res.ok || !res.body) throw new Error(`AI API ${res.status}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return;
      try {
        const json = JSON.parse(payload) as { choices: { delta?: { content?: string } }[] };
        const delta = json.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch {
        // ignore malformed keep-alive frames
      }
    }
  }
}
