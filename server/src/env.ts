import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Load server/.env regardless of the working directory the process was started
// from (src/env.ts and dist/env.js both sit one level below the server root),
// then fall back to a .env in the current directory without overriding it.
loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), "..", ".env") });
loadEnv();

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: int(process.env.PORT, 8787),
  // Serverless deploys run with NODE_ENV=production; set SEED_DEMO=true when the
  // demo organization (demo@bizvision.az) should be created there as well.
  seedDemo: bool(process.env.SEED_DEMO, false),
  appOrigin: process.env.APP_ORIGIN ?? "http://localhost:5173",
  authSecret: process.env.AUTH_SECRET ?? "dev-only-insecure-secret-change-me-please",
  cookieSecure: bool(process.env.COOKIE_SECURE, false),
  mongoUri: process.env.MONGODB_URI?.trim() ?? "",
  mongoDb: process.env.MONGODB_DB?.trim() || "bizvision",
  ai: {
    baseUrl: (process.env.AI_BASE_URL ?? "").replace(/\/+$/, ""),
    apiKey: process.env.AI_API_KEY ?? "",
    chatModel: process.env.AI_CHAT_MODEL ?? "gpt-4o-mini",
    // Chat and embeddings can live on different providers (e.g. Groq for chat,
    // Google Gemini for embeddings); both default to the main AI settings.
    embedBaseUrl: (process.env.AI_EMBED_BASE_URL?.trim() || process.env.AI_BASE_URL || "").replace(/\/+$/, ""),
    embedApiKey: process.env.AI_EMBED_API_KEY?.trim() || process.env.AI_API_KEY || "",
    embedModel: process.env.AI_EMBED_MODEL ?? "text-embedding-3-small",
  },
  trend: {
    provider: (process.env.TREND_PROVIDER ?? "none").toLowerCase(),
    apiKey: process.env.TREND_API_KEY ?? "",
  },
  smtpUrl: process.env.SMTP_URL ?? "",
  mailFrom: process.env.MAIL_FROM ?? "no-reply@bizvision.az",
  epoint: {
    publicKey: process.env.EPOINT_PUBLIC_KEY ?? "",
    privateKey: process.env.EPOINT_PRIVATE_KEY ?? "",
    baseUrl: process.env.EPOINT_BASE_URL ?? "https://epoint.az/api/1",
  },
  voenAutocheck: bool(process.env.VOEN_AUTOCHECK, false),
  pdfFontPath: process.env.PDF_FONT_PATH ?? "",
};

export const isAiConfigured = Boolean(env.ai.baseUrl && env.ai.apiKey);
export const isEmbedConfigured = Boolean(env.ai.embedBaseUrl && env.ai.embedApiKey);
export const isBillingConfigured = Boolean(env.epoint.publicKey && env.epoint.privateKey);
export const isMailConfigured = Boolean(env.smtpUrl);
