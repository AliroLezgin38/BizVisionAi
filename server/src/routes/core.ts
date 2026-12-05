/* eslint-disable @typescript-eslint/no-explicit-any */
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
      const existing = await db.collection("users").findOne({ email });
      if (existing) throw conflict("Bu e-poçt ilə hesab artıq mövcuddur");

      const userId = randomUUID();
      const orgId = randomUUID();
      const passwordHash = await hashPassword(body.password);
      await db.collection("users").insertOne({
        id: userId,
        email,
        password_hash: passwordHash,
        full_name: body.fullName,
        phone: body.phone ?? "",
        role: "user",
        created_at: nowIso(),
      });
      await db.collection("organizations").insertOne({ id: orgId, name: body.companyName, created_by: userId, created_at: nowIso() });
      await db.collection("memberships").insertOne({ id: randomUUID(), org_id: orgId, user_id: userId, role: "owner", created_at: nowIso() });
      await db.collection("business_profiles").insertOne({
        org_id: orgId,
        legal_name: body.companyName,
        voen: body.voen,
        legal_form: "MMC",
        tax_mode: body.taxMode,
        sector: body.sector ?? "",
        address: "",
        email,
        phone: body.phone ?? "",
        currency: "AZN",
        is_vat_payer: body.taxMode === "vat" ? 1 : 0,
        employees_count: 0,
        monthly_payroll: 0,
        updated_at: nowIso(),
      });
      await ensureSubscription(db, orgId);
      await db.collection("consents").insertOne({ id: randomUUID(), org_id: orgId, user_id: userId, kind: "personal_data", granted: 1, version: "1.0", created_at: nowIso() });
      await db.collection("notifications").insertOne({
        id: randomUUID(),
        org_id: orgId,
        user_id: userId,
        kind: "info",
        title: "Xoş gəlmisiniz",
        body: "Biznes profilinizi tamamlayın və satış məlumatlarını idxal edin.",
        created_at: nowIso(),
      });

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
      const user = await db.collection<{ id: string; email: string; password_hash: string; full_name: string }>("users").findOne({ email: body.email.toLowerCase().trim() });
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
      if (!req.auth) {
        res.json({ user: null, org: null, profile: null, role: null, subscription: null });
        return;
      }
      const org = req.auth.orgId
        ? await db.collection<{ id: string; name: string }>("organizations").findOne({ id: req.auth.orgId })
        : null;
      const profile = req.auth.orgId ? await getProfile(db, req.auth.orgId) : null;
      const subscription = req.auth.orgId
        ? await db.collection<{ plan: string; status: string }>("subscriptions").findOne({ org_id: req.auth.orgId })
        : null;
      const user = await db.collection<{ id: string; email: string; full_name: string; phone: string; role: string }>("users").findOne({ id: req.auth.userId });
      res.json({ user, org, profile, role: req.auth.role, subscription });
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
      await db.collection("business_profiles").updateOne(
        { org_id: auth.orgId },
        { $set: {
          legal_name: body.legalName,
          voen: body.voen,
          legal_form: body.legalForm,
          tax_mode: body.taxMode,
          sector: body.sector,
          address: body.address,
          email: body.email,
          phone: body.phone,
          is_vat_payer: body.taxMode === "vat" ? 1 : 0,
          employees_count: body.employeesCount,
          monthly_payroll: Math.round(body.monthlyPayroll * 100),
          updated_at: nowIso(),
        } },
      );
      await db.collection("organizations").updateOne({ id: auth.orgId }, { $set: { name: body.legalName } });
      await audit(db, req, "profile.update", "business_profile", auth.orgId);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/team",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const memberships = await db.collection<any>("memberships").find({ org_id: auth.orgId });
      memberships.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
      const members = [];
      for (const m of memberships) {
        const u = await db.collection<any>("users").findOne({ id: m.user_id });
        members.push({ id: m.id, role: m.role, created_at: m.created_at, user_id: m.user_id, email: u?.email, full_name: u?.full_name });
      }
      res.json({ members });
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
      let user = await db.collection<{ id: string }>("users").findOne({ email });
      if (!user) {
        const id = randomUUID();
        await db.collection("users").insertOne({ id, email, password_hash: await hashPassword(body.password), full_name: body.fullName, phone: "", role: "user", created_at: nowIso() });
        user = { id };
      }
      const existing = await db.collection("memberships").findOne({ org_id: auth.orgId, user_id: user.id });
      if (existing) throw conflict("Bu istifadəçi artıq komandadadır");
      await db.collection("memberships").insertOne({ id: randomUUID(), org_id: auth.orgId, user_id: user.id, role: body.role, created_at: nowIso() });
      await audit(db, req, "team.invite", "membership", user.id, { role: body.role });
      res.status(201).json({ ok: true });
    }),
  );

  router.patch(
    "/team/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(z.object({ role: z.enum(["owner", "accountant", "viewer"]) }), req.body);
      const member = await db.collection<any>("memberships").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!member) throw notFound("Komanda üzvü tapılmadı");
      if (member.user_id === auth.userId && body.role !== "owner") {
        throw forbidden("Öz sahib rolunuzu dəyişə bilməzsiniz");
      }
      await db.collection("memberships").updateOne({ id: member.id }, { $set: { role: body.role } });
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/team/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const member = await db.collection<any>("memberships").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!member) throw notFound("Komanda üzvü tapılmadı");
      if (member.user_id === auth.userId) throw badRequest("Özünüzü komandadan çıxara bilməzsiniz");
      await db.collection("memberships").deleteOne({ id: member.id });
      res.json({ ok: true });
    }),
  );

  router.get(
    "/notifications",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await db.collection<any>("notifications").find({ org_id: auth.orgId });
      rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      res.json({ notifications: rows.slice(0, 50) });
    }),
  );

  router.patch(
    "/notifications/:id",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      await db.collection("notifications").updateOne({ id: req.params.id, org_id: auth.orgId }, { $set: { read_at: nowIso() } });
      res.json({ ok: true });
    }),
  );

  router.post(
    "/notifications/read-all",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      await db.collection("notifications").updateMany({ org_id: auth.orgId, read_at: null }, { $set: { read_at: nowIso() } });
      res.json({ ok: true });
    }),
  );

  router.post(
    "/feedback",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const body = parse(z.object({ page: z.string().max(120), message: z.string().min(2).max(2000) }), req.body);
      await db.collection("feedback").insertOne({ id: randomUUID(), org_id: auth.orgId, user_id: auth.userId, page: body.page, message: body.message, created_at: nowIso() });
      res.status(201).json({ ok: true });
    }),
  );

  router.get(
    "/compliance/audit",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const rows = await db.collection<any>("audit_log").find({ org_id: auth.orgId });
      rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      res.json({ entries: rows.slice(0, 100) });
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
          db.collection("products").find({ org_id: orgId }),
          db.collection("sales").find({ org_id: orgId }),
          db.collection("expenses").find({ org_id: orgId }),
          db.collection("invoices").find({ org_id: orgId }),
          db.collection("contracts").find({ org_id: orgId }),
          db.collection("counterparties").find({ org_id: orgId }),
          db.collection("tax_obligations").find({ org_id: orgId }),
          db.collection("trend_signals").find({ org_id: orgId }),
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
      await db.collection("organizations").deleteMany({ id: auth.orgId });
      await db.collection("users").deleteMany({ id: auth.userId });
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
      const obligationsRaw = await db.collection<any>("tax_obligations").find({ org_id: auth.orgId });
      const obligations = obligationsRaw.filter((o: any) => o.status !== "paid").sort((a: any, b: any) => (a.due_date < b.due_date ? -1 : 1)).slice(0, 3);
      const salesRaw = await db.collection<any>("sales").find({ org_id: auth.orgId });
      salesRaw.sort((a: any, b: any) => (a.occurred_on < b.occurred_on ? 1 : a.occurred_on > b.occurred_on ? -1 : (a.created_at < b.created_at ? 1 : -1)));
      const recent = salesRaw.slice(0, 5).map((s: any) => ({ id: s.id, occurred_on: s.occurred_on, customer_name: s.customer_name, product_name: s.product_name, amount: s.amount, status: s.status, channel: s.channel }));
      res.json({ profile, period: { from: start, to: end }, obligations, recentSales: recent });
    }),
  );

  return router;
}
