import { randomBytes, randomUUID, scrypt as scryptCb, createHash, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextFunction, Request, Response } from "express";
import type { Db } from "../db/client.js";
import { DEMO_EMAIL, env, isProduction } from "../env.js";
import { forbidden, unauthorized } from "./http.js";
import { nowIso } from "./dates.js";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const SESSION_COOKIE = "bv_session";
const SESSION_DAYS = 14;

export type OrgRole = "owner" | "accountant" | "viewer";

export interface AuthContext {
  userId: string;
  orgId: string;
  role: OrgRole;
  via: "session" | "api_key";
  /** May manage platform-wide content (tax rules, templates). Unrelated to the company role. */
  platformAdmin: boolean;
  memberships: { org_id: string; role: OrgRole }[];
  sessionId?: string;
  email?: string;
  fullName?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const derived = await scrypt(password, Buffer.from(saltB64, "base64"), 64);
  const expected = Buffer.from(hashB64, "base64");
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

function sha256(value: string): string {
  return createHash("sha256").update(`${value}${env.authSecret}`).digest("hex");
}

export async function createSession(
  db: Db,
  userId: string,
  userAgent: string | undefined,
): Promise<{ token: string; expiresAt: string }> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.collection("sessions").insertOne({
    id: randomUUID(),
    user_id: userId,
    token_hash: sha256(token),
    user_agent: userAgent ?? null,
    expires_at: expires.toISOString(),
    created_at: nowIso(),
  });
  return { token, expiresAt: expires.toISOString() };
}

export function setSessionCookie(res: Response, token: string, expiresAt: string): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.cookieSecure,
    expires: new Date(expiresAt),
    path: "/",
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: "/", httpOnly: true, sameSite: "lax", secure: env.cookieSecure });
}

export async function destroySession(db: Db, token: string): Promise<void> {
  await db.collection("sessions").deleteMany({ token_hash: sha256(token) });
}

export function getSessionToken(req: Request): string | undefined {
  const cookie = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  if (cookie) return cookie;
  const header = req.header("authorization");
  if (header?.startsWith("Session ")) return header.slice(8).trim();
  return undefined;
}

async function resolveApiKey(db: Db, token: string): Promise<AuthContext | null> {
  const row = await db
    .collection<{ id: string; org_id: string; last_used_at: string | null }>("api_keys")
    .findOne({ key_hash: sha256(token), revoked_at: null });
  if (!row) return null;
  const now = nowIso();
  // Minute precision is enough and saves a write on every call.
  if (row.last_used_at?.slice(0, 16) !== now.slice(0, 16)) {
    await db.collection("api_keys").updateOne({ id: row.id }, { $set: { last_used_at: now } });
  }
  // Keys exchange business data; managing team, billing, keys or deletion needs a signed-in owner.
  return { userId: `api:${row.id}`, orgId: row.org_id, role: "accountant", via: "api_key", platformAdmin: false, memberships: [] };
}

/**
 * The seeded demo login is public knowledge, so in production it is never a
 * platform admin even though its user row says so.
 */
function isPlatformAdmin(user: { email: string; role?: string }): boolean {
  if (env.platformAdmins.includes(user.email)) return true;
  return user.role === "admin" && !(isProduction && user.email === DEMO_EMAIL);
}

interface SessionRow {
  id: string;
  user_id: string;
  expires_at: string;
  org_id?: string;
  user: { id: string; email: string; full_name: string; role?: string }[];
  memberships: { org_id: string; role: OrgRole; created_at: string }[];
}

export async function authenticate(db: Db, req: Request): Promise<AuthContext | null> {
  const bearer = req.header("authorization");
  if (bearer?.startsWith("Bearer ")) {
    const api = await resolveApiKey(db, bearer.slice(7).trim());
    if (api) return api;
  }

  const token = getSessionToken(req);
  if (!token) return null;

  // Session, user and memberships in a single round trip: this runs on every request.
  const [session] = await db.collection("sessions").aggregate<SessionRow>([
    { $match: { token_hash: sha256(token) } },
    { $limit: 1 },
    { $lookup: { from: "users", localField: "user_id", foreignField: "id", as: "user" } },
    { $lookup: { from: "memberships", localField: "user_id", foreignField: "user_id", as: "memberships" } },
  ]);
  const user = session?.user[0];
  if (!session || !user) return null;
  if (session.expires_at < nowIso()) {
    await db.collection("sessions").deleteOne({ id: session.id });
    return null;
  }
  const memberships = session.memberships.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
  const active = memberships.find((row) => row.org_id === session.org_id) ?? memberships[0];
  return {
    userId: user.id,
    orgId: active?.org_id ?? "",
    role: active?.role ?? "viewer",
    via: "session",
    sessionId: session.id,
    email: user.email,
    fullName: user.full_name,
    platformAdmin: isPlatformAdmin(user),
    memberships: memberships.map(({ org_id, role }) => ({ org_id, role })),
  };
}

export function optionalAuthMiddleware(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const auth = await authenticate(db, req);
      if (auth) req.auth = auth;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function authMiddleware(db: Db) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const auth = await authenticate(db, req);
      if (!auth) throw unauthorized();
      req.auth = auth;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireOrg(req: Request): AuthContext & { orgId: string } {
  if (!req.auth) throw unauthorized();
  if (!req.auth.orgId) throw forbidden("Əvvəlcə biznes profili yaradılmalıdır");
  return req.auth as AuthContext & { orgId: string };
}

const ROLE_RANK: Record<OrgRole, number> = { viewer: 1, accountant: 2, owner: 3 };

export function requireRole(req: Request, minimum: OrgRole): AuthContext & { orgId: string } {
  const auth = requireOrg(req);
  if (ROLE_RANK[auth.role] < ROLE_RANK[minimum]) {
    throw forbidden("Bu əməliyyat üçün kifayət qədər icazəniz yoxdur");
  }
  return auth;
}

export function requirePlatformAdmin(req: Request): AuthContext {
  if (!req.auth) throw unauthorized();
  if (!req.auth.platformAdmin) throw forbidden("Bu bölmə yalnız platforma admini üçündür");
  return req.auth;
}

export async function audit(
  db: Db,
  req: Request,
  action: string,
  entity: string,
  entityId: string | null = null,
  meta: Record<string, unknown> = {},
): Promise<void> {
  try {
    await db.collection("audit_log").insertOne({
      id: randomUUID(),
      org_id: req.auth?.orgId ?? null,
      user_id: req.auth?.userId ?? null,
      action,
      entity,
      entity_id: entityId ?? null,
      meta: JSON.stringify(meta),
      ip: req.ip ?? null,
      created_at: nowIso(),
    });
  } catch {
    // Audit failures must never break the request they describe.
  }
}

export async function notify(
  db: Db,
  orgId: string,
  title: string,
  body: string,
  kind = "info",
  userId: string | null = null,
): Promise<void> {
  await db.collection("notifications").insertOne({
    id: randomUUID(),
    org_id: orgId,
    user_id: userId,
    kind,
    title,
    body,
    read_at: null,
    created_at: nowIso(),
  });
}

export { SESSION_COOKIE, sha256, randomUUID };
