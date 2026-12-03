import { randomBytes, randomUUID, scrypt as scryptCb, createHash, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextFunction, Request, Response } from "express";
import type { Db } from "../db/client.js";
import { env } from "../env.js";
import { forbidden, unauthorized } from "./http.js";
import { nowIso } from "./dates.js";
import { recordAuditEvent } from "./mongo.js";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const SESSION_COOKIE = "bv_session";
const SESSION_DAYS = 14;

export type OrgRole = "owner" | "accountant" | "viewer" | "admin";

export interface AuthContext {
  userId: string;
  orgId: string;
  role: OrgRole;
  via: "session" | "api_key";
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
  await db.query(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [randomUUID(), userId, sha256(token), userAgent ?? null, expires.toISOString(), nowIso()],
  );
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
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

export async function destroySession(db: Db, token: string): Promise<void> {
  await db.query(`DELETE FROM sessions WHERE token_hash = $1`, [sha256(token)]);
}

export function getSessionToken(req: Request): string | undefined {
  const cookie = (req.cookies as Record<string, string> | undefined)?.[SESSION_COOKIE];
  if (cookie) return cookie;
  const header = req.header("authorization");
  if (header?.startsWith("Session ")) return header.slice(8).trim();
  return undefined;
}

async function resolveApiKey(db: Db, token: string): Promise<{ orgId: string; userId: string } | null> {
  const row = await db.one<{ id: string; org_id: string }>(
    `SELECT id, org_id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL`,
    [sha256(token)],
  );
  if (!row) return null;
  await db.query(`UPDATE api_keys SET last_used_at = $1 WHERE id = $2`, [nowIso(), row.id]);
  const owner = await db.one<{ user_id: string }>(
    `SELECT user_id FROM memberships WHERE org_id = $1 AND role = 'owner' LIMIT 1`,
    [row.org_id],
  );
  return { orgId: row.org_id, userId: owner?.user_id ?? "api" };
}

export async function authenticate(db: Db, req: Request): Promise<AuthContext | null> {
  const bearer = req.header("authorization");
  if (bearer?.startsWith("Bearer ")) {
    const token = bearer.slice(7).trim();
    const api = await resolveApiKey(db, token);
    if (api) {
      return { userId: api.userId, orgId: api.orgId, role: "owner", via: "api_key" };
    }
  }

  const token = getSessionToken(req);
  if (!token) return null;

  const row = await db.one<{
    session_id: string;
    user_id: string;
    email: string;
    full_name: string;
    expires_at: string;
    org_id: string | null;
    role: OrgRole | null;
  }>(
    `SELECT s.id AS session_id, u.id AS user_id, u.email, u.full_name, s.expires_at,
            m.org_id, m.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN memberships m ON m.user_id = u.id
      WHERE s.token_hash = $1
      ORDER BY m.created_at ASC
      LIMIT 1`,
    [sha256(token)],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.query(`DELETE FROM sessions WHERE id = $1`, [row.session_id]);
    return null;
  }
  if (!row.org_id) {
    return { userId: row.user_id, orgId: "", role: "owner", via: "session", sessionId: row.session_id, email: row.email, fullName: row.full_name };
  }
  return {
    userId: row.user_id,
    orgId: row.org_id,
    role: row.role ?? "owner",
    via: "session",
    sessionId: row.session_id,
    email: row.email,
    fullName: row.full_name,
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

const ROLE_RANK: Record<OrgRole, number> = { viewer: 1, accountant: 2, owner: 3, admin: 4 };

export function requireRole(req: Request, minimum: OrgRole): AuthContext & { orgId: string } {
  const auth = requireOrg(req);
  if (ROLE_RANK[auth.role] < ROLE_RANK[minimum]) {
    throw forbidden("Bu əməliyyat üçün kifayət qədər icazəniz yoxdur");
  }
  return auth;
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
    await db.query(
      `INSERT INTO audit_log (id, org_id, user_id, action, entity, entity_id, meta, ip, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        randomUUID(),
        req.auth?.orgId ?? null,
        req.auth?.userId ?? null,
        action,
        entity,
        entityId ?? null,
        JSON.stringify(meta),
        req.ip ?? null,
        nowIso(),
      ],
    );
  } catch {
    // Audit failures must never break the request they describe.
  }

  // Mirror to the document store (no-op when MongoDB is not configured).
  recordAuditEvent({
    id: randomUUID(),
    orgId: req.auth?.orgId ?? null,
    userId: req.auth?.userId ?? null,
    action,
    entity,
    entityId: entityId ?? null,
    meta,
    ip: req.ip ?? null,
    createdAt: nowIso(),
  });
}

export async function notify(
  db: Db,
  orgId: string,
  title: string,
  body: string,
  kind = "info",
  userId: string | null = null,
): Promise<void> {
  await db.query(
    `INSERT INTO notifications (id, org_id, user_id, kind, title, body, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [randomUUID(), orgId, userId, kind, title, body, nowIso()],
  );
}

export { SESSION_COOKIE, sha256, randomUUID };
