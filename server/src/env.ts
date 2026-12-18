import { config as loadEnv } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Load server/.env regardless of the working directory the process was started
// from (src/env.ts and dist/env.js both sit one level below the server root),
// then fall back to a .env in the current directory without overriding it.
loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), "..", ".env"), quiet: true });
loadEnv({ quiet: true });

function bool(value: string | undefined, fallback = false): boolean {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Trims a value and drops wrapping quotes people paste from `.env` files. */
function str(value: string | undefined): string {
  const trimmed = value?.trim() ?? "";
  const quoted =
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")));
  return quoted ? trimmed.slice(1, -1).trim() : trimmed;
}

/**
 * Public origin of this deployment. An explicit APP_ORIGIN always wins; on
 * Vercel the platform-provided host is used so cookies, CORS and payment
 * redirects point at the deployed domain without extra configuration.
 */
function defaultAppOrigin(): string {
  const explicit = process.env.APP_ORIGIN?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const host = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "").trim();
  if (host) return `https://${host.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  return "http://localhost:5173";
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: int(process.env.PORT, 8787),
  // Serverless deploys run with NODE_ENV=production; set SEED_DEMO=true when the
  // demo organization (demo@bizvision.az) should be created there as well.
  seedDemo: bool(process.env.SEED_DEMO, false),
  appOrigin: defaultAppOrigin(),
  authSecret: process.env.AUTH_SECRET ?? "dev-only-insecure-secret-change-me-please",
  // Deployments serve over HTTPS, so the session cookie is Secure by default there.
  cookieSecure: bool(process.env.COOKIE_SECURE, Boolean(process.env.VERCEL)),
  /** Comma-separated e-mails that may manage tax rules, templates and feedback. */
  platformAdmins: str(process.env.PLATFORM_ADMIN_EMAILS).toLowerCase().split(/[\s,;]+/).filter(Boolean),
  /** Shared secret Vercel Cron sends as `Authorization: Bearer …`. */
  cronSecret: str(process.env.CRON_SECRET),
  mongoUri: str(process.env.MONGODB_URI),
  mongoDb: str(process.env.MONGODB_DB) || "bizvision",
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
  smtpUrl: str(process.env.SMTP_URL),
  mailFrom: str(process.env.MAIL_FROM) || "no-reply@bizvision.az",
  epoint: {
    publicKey: str(process.env.EPOINT_PUBLIC_KEY),
    privateKey: str(process.env.EPOINT_PRIVATE_KEY),
    baseUrl: process.env.EPOINT_BASE_URL ?? "https://epoint.az/api/1",
  },
  pdfFontPath: process.env.PDF_FONT_PATH ?? "",
};

export const DEMO_EMAIL = "demo@bizvision.az";
export const isProduction = env.nodeEnv === "production";
/** The public demo account only exists where demo data is seeded. */
export const isDemoEnabled = !isProduction || env.seedDemo;
export const isTrendConfigured = env.trend.provider === "serpapi" && Boolean(env.trend.apiKey);

if (isProduction && !process.env.AUTH_SECRET) {
  console.error("[env] AUTH_SECRET təyin olunmayıb — sessiya və API açarı heşləri zəif sirr ilə qorunur.");
}

export const isAiConfigured = Boolean(env.ai.baseUrl && env.ai.apiKey);
export const isEmbedConfigured = Boolean(env.ai.embedBaseUrl && env.ai.embedApiKey);
export const isBillingConfigured = Boolean(env.epoint.publicKey && env.epoint.privateKey);
export const isMailConfigured = Boolean(env.smtpUrl);
