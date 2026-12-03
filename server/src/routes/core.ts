import { Router } from "express";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, badRequest, notFound, forbidden, conflict, unauthorized } from "../lib/http.js";
import {
  hashPassword,
  verifyPassword,
  createSession,
  setSessionCookie,
  clearSessionCookie,
  destroySession,
  getSessionToken,
  requireOrg,
  requireRole,
  audit,
  randomUUID,
} from "../lib/auth.js";
import { nowIso, todayIso, monthRange } from "../lib/dates.js";
import { getProfile, getOrgName, ensureSubscription } from "../lib/store.js";

const VOEN = /^\d{10}$/;

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  phone: z.string().max(40).optional().default(""),
  companyName: z.string().min(2).max(200),
  voen: z.string().regex(VOEN, "VÖEN 10 rəqəmdən ibarət olmalıdır"),
  taxMode: z.enum(["vat", "simplified", "simplified_catering", "profit"]).default("vat"),
  sector: z.string().max(120).optional().default(""),
  consent: z.boolean().refine((v) => v, { message: "Fərdi məlumatların işlənməsinə razılıq lazımdır" }),
});

export function coreRoutes(db: Db): Router {
  const router = Router();

  router.post(
    "/auth/register",
    handler(async (req, res) => {
      const body = parse(registerSchema, req.body);
      const email = body.email.toLowerCase().trim();
      const existing = await db.one(`SELECT id FROM users WHERE email = $1`, [email]);
      if (existing) throw conflict("Bu e-poçt ilə hesab artıq mövcuddur");

      const userId = randomUUID();
      const orgId = randomUUID();
      const passwordHash = await hashPassword(body.password);
      await db.query(
        `INSERT INTO users (id, email, password_hash, full_name, phone, role, created_at)
         VALUES ($1,$2,$3,$4,$5,'user',$6)`,
        [userId, email, passwordHash, body.fullName, body.phone ?? "", nowIso()],
      );
      await db.query(`INSERT INTO organizations (id, name, created_by, created_at) VALUES ($1,$2,$3,$4)`, [
        orgId,
        body.companyName,
        userId,
        nowIso(),
      ]);
      await db.query(
        `INSERT INTO memberships (id, org_id, user_id, role, created_at) VALUES ($1,$2,$3,'owner',$4)`,
        [randomUUID(), orgId, userId, nowIso()],
      );
      await db.query(
        `INSERT INTO business_profiles
          (org_id, legal_name, voen, legal_form, tax_mode, sector, address, email, phone, currency, is_vat_payer, employees_count, monthly_payroll, updated_at)
         VALUES ($1,$2,$3,'MMC',$4,$5,'',$6,$7,'AZN',$8,0,0,$9)`,
        [
          orgId,
          body.companyName,
          body.voen,
          body.taxMode,
          body.sector ?? "",
          email,
          body.phone ?? "",
          body.taxMode === "vat" ? 1 : 0,
          nowIso(),
        ],
      );
      await ensureSubscription(db, orgId);
      await db.query(
        `INSERT INTO consents (id, org_id, user_id, kind, granted, version, created_at)
         VALUES ($1,$2,$3,'personal_data',1,'1.0',$4)`,
        [randomUUID(), orgId, userId, nowIso()],
      );
      await db.query(
        `INSERT INTO notifications (id, org_id, user_id, kind, title, body, created_at)
         VALUES ($1,$2,$3,'info','Xoş gəlmisiniz','Biznes profilinizi tamamlayın və satış məlumatlarını idxal edin.',$4)`,
        [randomUUID(), orgId, userId, nowIso()],
      );

      const session = await createSession(db, userId, req.header("user-agent"));
      setSessionCookie(res, session.token, session.expiresAt);
      res.status(201).json({ user: { id: userId, email, fullName: body.fullName }, orgId });
    }),
  );

  router.post(
    "/auth/login",
    handler(async (req, res) => {
      const body = parse(
        z.object({ email: z.string().email(), password: z.string().min(1) }),
        req.body,
      );
      const user = await db.one<{ id: string; email: string; password_hash: string; full_name: string }>(
        `SELECT id, email, password_hash, full_name FROM users WHERE email = $1`,
        [body.email.toLowerCase().trim()],
      );
      if (!user || !(await verifyPassword(body.password, user.password_hash))) {
        throw unauthorized("E-poçt və ya şifrə yanlışdır");
      }
      const session = await createSession(db, user.id, req.header("user-agent"));
      setSessionCookie(res, session.token, session.expiresAt);
      res.json({ user: { id: user.id, email: user.email, fullName: user.full_name } });
    }),
  );

  router.post(
    "/auth/logout",
    handler(async (req, res) => {
      const token = getSessionToken(req);
      if (token) await destroySession(db, token);
      clearSessionCookie(res);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/auth/me",
    handler(async (req, res) => {
      // Anonymous visitors get an empty 200 so the client can render the login screen quietly.
      if (!req.auth) {
        res.json({ user: null, org: null, profile: null, role: null, subscription: null });
        return;
      }
      const org = req.auth.orgId
        ? await db.one<{ id: string; name: string }>(`SELECT id, name FROM organizations WHERE id = $1`, [
            req.auth.orgId,
          ])
        : null;
      const profile = req.auth.orgId ? await getProfile(db, req.auth.orgId) : null;
      const subscription = req.auth.orgId
        ? await db.one<{ plan: string; status: string }>(
            `SELECT plan, status FROM subscriptions WHERE org_id = $1`,
            [req.auth.orgId],
          )
        : null;
      const user = await db.one<{ id: string; email: string; full_name: string; phone: string; role: string }>(
        `SELECT id, email, full_name, phone, role FROM users WHERE id = $1`,
        [req.auth.userId],
      );
      res.json({
        user,
        org,
        profile,
        role: req.auth.role,
        subscription,
      });
    }),
  );

  router.put(
    "/profile",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      requireRole(req, "accountant");
      const body = parse(
        z.object({
          legalName: z.string().min(2).max(200),
          voen: z.string().regex(VOEN, "VÖEN 10 rəqəmdən ibarət olmalıdır"),
          legalForm: z.string().max(60).default("MMC"),
          taxMode: z.enum(["vat", "simplified", "simplified_catering", "profit"]),
          sector: z.string().max(120).default(""),
          address: z.string().max(300).default(""),
          email: z.string().email().or(z.literal("")),
          phone: z.string().max(40).default(""),
          employeesCount: z.number().int().min(0).max(10000),
          monthlyPayroll: z.number().min(0).max(1_000_000),
        }),
        req.body,
      );
      await db.query(
        `UPDATE business_profiles SET legal_name=$1, voen=$2, legal_form=$3, tax_mode=$4, sector=$5,
            address=$6, email=$7, phone=$8, is_vat_payer=$9, employees_count=$10, monthly_payroll=$11, updated_at=$12
          WHERE org_id=$13`,
        [
          body.legalName,
          body.voen,
          body.legalForm,
          body.taxMode,
          body.sector,
          body.address,
          body.email,
          body.phone,
          body.taxMode === "vat" ? 1 : 0,
          body.employeesCount,
          Math.round(body.monthlyPayroll * 100),
          nowIso(),
          auth.orgId,
        ],
      );
      await db.query(`UPDATE organizations SET name = $1 WHERE id = $2`, [body.legalName, auth.orgId]);
      await audit(db, req, "profile.update", "business_profile", auth.orgId);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/team",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT m.id, m.role, m.created_at, u.id AS user_id, u.email, u.full_name
           FROM memberships m JOIN users u ON u.id = m.user_id
          WHERE m.org_id = $1 ORDER BY m.created_at ASC`,
        [auth.orgId],
      );
      res.json({ members: rows });
    }),
  );

  router.post(
    "/team",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(
        z.object({
          email: z.string().email(),
          fullName: z.string().min(2).max(120),
          password: z.string().min(8).max(128),
          role: z.enum(["owner", "accountant", "viewer"]).default("viewer"),
        }),
        req.body,
      );
      const email = body.email.toLowerCase().trim();
      let user = await db.one<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
      if (!user) {
        const id = randomUUID();
        await db.query(
          `INSERT INTO users (id, email, password_hash, full_name, phone, role, created_at)
           VALUES ($1,$2,$3,$4,'','user',$5)`,
          [id, email, await hashPassword(body.password), body.fullName, nowIso()],
        );
        user = { id };
      }
      const existing = await db.one(`SELECT id FROM memberships WHERE org_id = $1 AND user_id = $2`, [
        auth.orgId,
        user.id,
      ]);
      if (existing) throw conflict("Bu istifadəçi artıq komandadadır");
      await db.query(
        `INSERT INTO memberships (id, org_id, user_id, role, created_at) VALUES ($1,$2,$3,$4,$5)`,
        [randomUUID(), auth.orgId, user.id, body.role, nowIso()],
      );
      await audit(db, req, "team.invite", "membership", user.id, { role: body.role });
      res.status(201).json({ ok: true });
    }),
  );

  router.patch(
    "/team/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(z.object({ role: z.enum(["owner", "accountant", "viewer"]) }), req.body);
      const member = await db.one<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM memberships WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!member) throw notFound("Komanda üzvü tapılmadı");
      if (member.user_id === auth.userId && body.role !== "owner") {
        throw forbidden("Öz sahib rolunuzu dəyişə bilməzsiniz");
      }
      await db.query(`UPDATE memberships SET role = $1 WHERE id = $2`, [body.role, member.id]);
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/team/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const member = await db.one<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM memberships WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!member) throw notFound("Komanda üzvü tapılmadı");
      if (member.user_id === auth.userId) throw badRequest("Özünüzü komandadan çıxara bilməzsiniz");
      await db.query(`DELETE FROM memberships WHERE id = $1`, [member.id]);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/notifications",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.query(
        `SELECT * FROM notifications WHERE org_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [auth.orgId],
      );
      res.json({ notifications: rows });
    }),
  );

  router.patch(
    "/notifications/:id",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      await db.query(`UPDATE notifications SET read_at = $1 WHERE id = $2 AND org_id = $3`, [
        nowIso(),
        req.params.id,
        auth.orgId,
      ]);
      res.json({ ok: true });
    }),
  );

  router.post(
    "/notifications/read-all",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      await db.query(`UPDATE notifications SET read_at = $1 WHERE org_id = $2 AND read_at IS NULL`, [
        nowIso(),
        auth.orgId,
      ]);
      res.json({ ok: true });
    }),
  );

  router.post(
    "/feedback",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const body = parse(z.object({ page: z.string().max(120), message: z.string().min(2).max(2000) }), req.body);
      await db.query(
        `INSERT INTO feedback (id, org_id, user_id, page, message, created_at) VALUES ($1,$2,$3,$4,$5,$6)`,
        [randomUUID(), auth.orgId, auth.userId, body.page, body.message, nowIso()],
      );
      res.status(201).json({ ok: true });
    }),
  );

  router.get(
    "/compliance/audit",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const rows = await db.query(
        `SELECT * FROM audit_log WHERE org_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [auth.orgId],
      );
      res.json({ entries: rows });
    }),
  );

  router.get(
    "/compliance/export",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const orgId = auth.orgId;
      const [profile, products, sales, expenses, invoices, contracts, counterparties, obligations, signals] =
        await Promise.all([
          getProfile(db, orgId),
          db.query(`SELECT * FROM products WHERE org_id = $1`, [orgId]),
          db.query(`SELECT * FROM sales WHERE org_id = $1`, [orgId]),
          db.query(`SELECT * FROM expenses WHERE org_id = $1`, [orgId]),
          db.query(`SELECT * FROM invoices WHERE org_id = $1`, [orgId]),
          db.query(`SELECT * FROM contracts WHERE org_id = $1`, [orgId]),
          db.query(`SELECT * FROM counterparties WHERE org_id = $1`, [orgId]),
          db.query(`SELECT * FROM tax_obligations WHERE org_id = $1`, [orgId]),
          db.query(`SELECT * FROM trend_signals WHERE org_id = $1`, [orgId]),
        ]);
      await audit(db, req, "data.export", "organization", orgId);
      res.setHeader("content-disposition", `attachment; filename="bizvision-export-${todayIso()}.json"`);
      res.json({
        exportedAt: nowIso(),
        organization: { id: orgId, name: await getOrgName(db, orgId) },
        profile,
        products,
        sales,
        expenses,
        invoices,
        contracts,
        counterparties,
        taxObligations: obligations,
        trendSignals: signals,
      });
    }),
  );

  router.delete(
    "/compliance/account",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(z.object({ confirmation: z.literal("SİL") }), req.body);
      await audit(db, req, "account.delete", "organization", auth.orgId);
      await db.query(`DELETE FROM organizations WHERE id = $1`, [auth.orgId]);
      await db.query(`DELETE FROM users WHERE id = $1`, [auth.userId]);
      clearSessionCookie(res);
      res.json({ ok: true, deleted: body.confirmation });
    }),
  );

  router.get(
    "/dashboard",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const today = todayIso();
      const { start, end } = monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
      const [obligations, recent] = await Promise.all([
        db.query(
          `SELECT * FROM tax_obligations WHERE org_id = $1 AND status <> 'paid' ORDER BY due_date ASC LIMIT 3`,
          [auth.orgId],
        ),
        db.query(
          `SELECT id, occurred_on, customer_name, product_name, amount, status, channel
             FROM sales WHERE org_id = $1 ORDER BY occurred_on DESC, created_at DESC LIMIT 5`,
          [auth.orgId],
        ),
      ]);
      res.json({ profile, period: { from: start, to: end }, obligations, recentSales: recent });
    }),
  );

  return router;
}
