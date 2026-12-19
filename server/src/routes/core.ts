import { Router, type Request } from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { DEMO_EMAIL, env, isMailConfigured } from "../env.js";
import { handler, parse, badRequest, notFound, forbidden, conflict, unauthorized, unavailable } from "../lib/http.js";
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
  sha256,
  randomUUID,
  type AuthContext,
} from "../lib/auth.js";
import { nowIso, todayIso } from "../lib/dates.js";
import { analyticsSummary, getOrgName, getProfile, monthlySeries, refreshObligations, taxMonthsAround } from "../lib/store.js";
import { createOrganization, deleteOrganization } from "../lib/orgs.js";
import { sendMail } from "../lib/mailer.js";
import { searchRegex } from "../lib/util.js";

const voenSchema = z.string().regex(/^\d{10}$/, "VÖEN 10 rəqəmdən ibarət olmalıdır");
const emailSchema = z.string().trim().toLowerCase().max(200).email("E-poçt ünvanı düzgün deyil");
const passwordSchema = z
  .string()
  .min(8, "Şifrə ən azı 8 simvol olmalıdır")
  .max(128, "Şifrə çox uzundur")
  .regex(/\p{L}/u, "Şifrədə ən azı bir hərf olmalıdır")
  .regex(/\d/, "Şifrədə ən azı bir rəqəm olmalıdır");
const taxModeSchema = z.enum(["vat", "simplified", "simplified_catering", "profit"]);

const companySchema = z.object({
  companyName: z.string().trim().min(2, "Şirkətin adını yazın").max(200),
  voen: voenSchema,
  taxMode: taxModeSchema.default("vat"),
  sector: z.string().trim().max(120).default(""),
});

const registerSchema = companySchema.extend({
  email: emailSchema,
  password: passwordSchema,
  fullName: z.string().trim().min(2, "Ad və soyadı yazın").max(120),
  phone: z.string().trim().max(40).default(""),
  consent: z.boolean().refine((v) => v, "Fərdi məlumatların işlənməsinə razılıq lazımdır"),
});

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string;
}

interface MembershipRow {
  id: string;
  user_id: string;
  role: string;
  created_at: string;
}

const RESET_MINUTES = 60;
const EMAIL_TAKEN = "Bu e-poçt ilə hesab artıq mövcuddur";

/** Account-level actions need a person signed in, not an API key. */
function requireSession(req: Request): AuthContext {
  if (!req.auth) throw unauthorized();
  if (req.auth.via !== "session") throw forbidden("Bu əməliyyat yalnız hesaba daxil olduqda mümkündür");
  return req.auth;
}

export function coreRoutes(db: Db): Router {
  const router = Router();
  const users = db.collection<UserRow>("users");
  const memberships = db.collection<MembershipRow>("memberships");

  async function createUser(input: { email: string; password: string; fullName: string; phone: string }): Promise<string> {
    const id = randomUUID();
    try {
      await db.collection("users").insertOne({
        id,
        email: input.email,
        password_hash: await hashPassword(input.password),
        full_name: input.fullName,
        phone: input.phone,
        role: "user",
        created_at: nowIso(),
      });
    } catch (error) {
      // Two simultaneous submissions: the unique index keeps only one.
      if ((error as { code?: number }).code === 11000) throw conflict(EMAIL_TAKEN);
      throw error;
    }
    return id;
  }

  // ---------------- Sign-in ----------------
  router.post(
    "/auth/register",
    handler(async (req, res) => {
      const body = parse(registerSchema, req.body);
      if (await users.findOne({ email: body.email })) throw conflict(EMAIL_TAKEN);
      const userId = await createUser(body);
      const orgId = await createOrganization(db, userId, body);
      const session = await createSession(db, userId, req.header("user-agent"));
      setSessionCookie(res, session.token, session.expiresAt);
      res.status(201).json({ user: { id: userId, email: body.email, fullName: body.fullName }, orgId });
    }),
  );

  router.post(
    "/auth/login",
    handler(async (req, res) => {
      const body = parse(z.object({ email: emailSchema, password: z.string().min(1).max(128) }), req.body);
      const user = await users.findOne({ email: body.email });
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

  router.post(
    "/auth/forgot",
    handler(async (req, res) => {
      const { email } = parse(z.object({ email: emailSchema }), req.body);
      if (!isMailConfigured) throw unavailable("E-poçt xidməti qoşulmayıb. Şifrəni bərpa etmək üçün dəstək ilə əlaqə saxlayın.");
      const user = email === DEMO_EMAIL ? null : await users.findOne({ email });
      if (user) {
        const token = randomBytes(32).toString("base64url");
        const resets = db.collection("password_resets");
        await resets.deleteMany({ user_id: user.id });
        await resets.insertOne({
          token_hash: sha256(token),
          user_id: user.id,
          expires_at: new Date(Date.now() + RESET_MINUTES * 60_000).toISOString(),
        });
        await sendMail(
          email,
          "BizVision AI — şifrənin bərpası",
          [
            `Salam, ${user.full_name}.`,
            `Yeni şifrə təyin etmək üçün keçiddən istifadə edin. Keçid ${RESET_MINUTES} dəqiqə etibarlıdır.`,
            "Bu sorğunu siz göndərməmisinizsə, məktubu nəzərə almayın.",
          ],
          { label: "Yeni şifrə təyin et", url: `${env.appOrigin}/reset-password?token=${token}` },
        );
      }
      // Same answer either way, so the form cannot be used to probe accounts.
      res.json({ ok: true });
    }),
  );

  router.post(
    "/auth/reset",
    handler(async (req, res) => {
      const body = parse(z.object({ token: z.string().min(20).max(200), password: passwordSchema }), req.body);
      const reset = await db
        .collection<{ user_id: string; expires_at: string }>("password_resets")
        .findOneAndDelete({ token_hash: sha256(body.token) });
      if (!reset || reset.expires_at < nowIso()) throw badRequest("Keçidin vaxtı bitib və ya artıq istifadə olunub");
      await users.updateOne({ id: reset.user_id }, { $set: { password_hash: await hashPassword(body.password) } });
      await db.collection("sessions").deleteMany({ user_id: reset.user_id });
      res.json({ ok: true });
    }),
  );

  router.get(
    "/auth/me",
    handler(async (req, res) => {
      const auth = req.auth;
      if (!auth || auth.via !== "session") {
        res.json({ user: null, org: null, orgs: [], profile: null, role: null, subscription: null, platformAdmin: false, unread: 0 });
        return;
      }
      const orgIds = auth.memberships.map((row) => row.org_id);
      const [user, orgs, profile, subscription, unread] = await Promise.all([
        users.findOne({ id: auth.userId }),
        db.collection<{ id: string; name: string }>("organizations").find({ id: { $in: orgIds } }, { projection: { id: 1, name: 1 } }),
        getProfile(db, auth.orgId),
        db.collection("subscriptions").findOne({ org_id: auth.orgId }),
        db.collection("notifications").countDocuments({ org_id: auth.orgId, read_at: null }),
      ]);
      // In the order the person joined them: addresses of same-name companies depend on it (src/lib/orgPath.ts).
      orgs.sort((a, b) => orgIds.indexOf(a.id) - orgIds.indexOf(b.id));
      res.json({
        user: user && { id: user.id, email: user.email, full_name: user.full_name, phone: user.phone },
        org: orgs.find((org) => org.id === auth.orgId) ?? null,
        orgs,
        profile,
        role: auth.role,
        subscription,
        platformAdmin: auth.platformAdmin,
        unread,
      });
    }),
  );

  router.post(
    "/account/password",
    handler(async (req, res) => {
      const auth = requireSession(req);
      const body = parse(z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema }), req.body);
      if (auth.email === DEMO_EMAIL) throw forbidden("Demo hesabın şifrəsi dəyişdirilmir");
      const user = await users.findOne({ id: auth.userId });
      if (!user || !(await verifyPassword(body.currentPassword, user.password_hash))) throw badRequest("Cari şifrə yanlışdır");
      await users.updateOne({ id: user.id }, { $set: { password_hash: await hashPassword(body.newPassword) } });
      // Sign out every other device.
      await db.collection("sessions").deleteMany({ user_id: user.id, id: { $ne: auth.sessionId } });
      await audit(db, req, "account.password", "user", user.id);
      res.json({ ok: true });
    }),
  );

  // ---------------- Companies ----------------
  const activateOrg = (auth: AuthContext, orgId: string) =>
    db.collection("sessions").updateOne({ id: auth.sessionId }, { $set: { org_id: orgId } });

  router.post(
    "/orgs",
    handler(async (req, res) => {
      const auth = requireSession(req);
      if (auth.email === DEMO_EMAIL) throw forbidden("Demo hesabda yeni şirkət yaradılmır — pulsuz qeydiyyatdan keçin");
      const body = parse(companySchema, req.body);
      const orgId = await createOrganization(db, auth.userId, { ...body, email: auth.email ?? "", phone: "" });
      await activateOrg(auth, orgId);
      res.status(201).json({ orgId });
    }),
  );

  router.post(
    "/orgs/switch",
    handler(async (req, res) => {
      const auth = requireSession(req);
      const { orgId } = parse(z.object({ orgId: z.string().min(1).max(80) }), req.body);
      if (!auth.memberships.some((row) => row.org_id === orgId)) throw notFound("Şirkət tapılmadı");
      await activateOrg(auth, orgId);
      res.json({ ok: true });
    }),
  );

  router.put(
    "/profile",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          legalName: z.string().trim().min(2).max(200),
          voen: voenSchema,
          legalForm: z.string().max(60).default("MMC"),
          taxMode: taxModeSchema,
          sector: z.string().trim().max(120).default(""),
          address: z.string().trim().max(300).default(""),
          email: emailSchema.or(z.literal("")),
          phone: z.string().trim().max(40).default(""),
          employeesCount: z.number().int().min(0).max(10000),
          monthlyPayroll: z.number().min(0).max(100_000_000),
        }),
        req.body,
      );
      await Promise.all([
        db.collection("business_profiles").updateOne(
          { org_id: auth.orgId },
          {
            $set: {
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
            },
          },
        ),
        db.collection("organizations").updateOne({ id: auth.orgId }, { $set: { name: body.legalName } }),
        audit(db, req, "profile.update", "business_profile", auth.orgId),
      ]);
      res.json({ ok: true });
    }),
  );

  router.patch(
    "/profile/reminders",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const { email } = parse(z.object({ email: z.boolean() }), req.body);
      await db.collection("business_profiles").updateOne({ org_id: auth.orgId }, { $set: { email_reminders: email } });
      res.json({ ok: true });
    }),
  );

  // ---------------- Team ----------------
  router.get(
    "/team",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const rows = await memberships.find({ org_id: auth.orgId }, { sort: { created_at: 1 } });
      const people = await users.find(
        { id: { $in: rows.map((row) => row.user_id) } },
        { projection: { id: 1, email: 1, full_name: 1 } },
      );
      const byId = new Map(people.map((row) => [row.id, row]));
      res.json({
        members: rows.map((row) => ({
          id: row.id,
          role: row.role,
          created_at: row.created_at,
          user_id: row.user_id,
          email: byId.get(row.user_id)?.email ?? "",
          full_name: byId.get(row.user_id)?.full_name ?? "—",
        })),
      });
    }),
  );

  router.post(
    "/team",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const body = parse(
        z.object({
          email: emailSchema,
          fullName: z.string().trim().min(2).max(120),
          password: passwordSchema,
          role: z.enum(["accountant", "viewer"]).default("viewer"),
        }),
        req.body,
      );
      const existing = await users.findOne({ email: body.email });
      if (existing && (await memberships.findOne({ org_id: auth.orgId, user_id: existing.id }))) {
        throw conflict("Bu istifadəçi artıq komandadadır");
      }
      const userId = existing?.id ?? (await createUser({ ...body, phone: "" }));
      await db.collection("memberships").insertOne({
        id: randomUUID(),
        org_id: auth.orgId,
        user_id: userId,
        role: body.role,
        created_at: nowIso(),
      });
      await audit(db, req, "team.invite", "membership", userId, { role: body.role });
      // An existing account keeps its own password; the one typed here is ignored.
      res.status(201).json({ ok: true, existingAccount: Boolean(existing) });
    }),
  );

  async function memberOf(req: Request, orgId: string) {
    const member = await memberships.findOne({ id: req.params.id, org_id: orgId });
    if (!member) throw notFound("Komanda üzvü tapılmadı");
    return member;
  }

  router.patch(
    "/team/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const { role } = parse(z.object({ role: z.enum(["owner", "accountant", "viewer"]) }), req.body);
      const member = await memberOf(req, auth.orgId);
      if (member.user_id === auth.userId && role !== "owner") throw forbidden("Öz sahib rolunuzu dəyişə bilməzsiniz");
      await memberships.updateOne({ id: member.id }, { $set: { role } });
      await audit(db, req, "team.role", "membership", member.user_id, { role });
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/team/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const member = await memberOf(req, auth.orgId);
      if (member.user_id === auth.userId) throw badRequest("Özünüzü komandadan çıxara bilməzsiniz");
      await memberships.deleteOne({ id: member.id });
      await audit(db, req, "team.remove", "membership", member.user_id);
      res.json({ ok: true });
    }),
  );

  // ---------------- Notifications and feedback ----------------
  router.get(
    "/notifications",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const notifications = await db
        .collection("notifications")
        .find({ org_id: auth.orgId }, { sort: { created_at: -1 }, limit: 50 });
      res.json({ notifications });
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
      const body = parse(z.object({ page: z.string().max(120), message: z.string().trim().min(2).max(2000) }), req.body);
      await db.collection("feedback").insertOne({
        id: randomUUID(),
        org_id: auth.orgId,
        user_id: auth.userId,
        page: body.page,
        message: body.message,
        created_at: nowIso(),
      });
      res.status(201).json({ ok: true });
    }),
  );

  // ---------------- Search ----------------
  router.get(
    "/search",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const query = String(req.query.q ?? "").trim();
      if (query.length < 2) {
        res.json({ results: [] });
        return;
      }
      const rx = searchRegex(query);
      const find = (collection: string, ...fields: string[]) =>
        db
          .collection<Record<string, string>>(collection)
          .find({ org_id: auth.orgId, $or: fields.map((field) => ({ [field]: rx })) }, { limit: 5 });
      const [products, contracts, invoices, parties] = await Promise.all([
        find("products", "name", "sku"),
        find("contracts", "number", "title", "counterparty_name"),
        find("invoices", "number", "counterparty_name"),
        find("counterparties", "name", "voen"),
      ]);
      res.json({
        results: [
          ...products.map((row) => ({ id: row.id, type: "Məhsul", title: row.name, subtitle: row.sku, to: `/inventory?q=${encodeURIComponent(row.name)}` })),
          ...contracts.map((row) => ({ id: row.id, type: "Müqavilə", title: row.number, subtitle: row.counterparty_name || row.title, to: `/contracts?open=${row.id}` })),
          ...invoices.map((row) => ({ id: row.id, type: "Qaimə", title: `${row.series}-${row.number}`, subtitle: row.counterparty_name, to: `/invoices?open=${row.id}` })),
          ...parties.map((row) => ({ id: row.id, type: "Kontragent", title: row.name, subtitle: row.voen, to: "/counterparties" })),
        ],
      });
    }),
  );

  // ---------------- Compliance ----------------
  router.get(
    "/compliance/audit",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      const entries = await db.collection("audit_log").find({ org_id: auth.orgId }, { sort: { created_at: -1 }, limit: 100 });
      res.json({ entries });
    }),
  );

  router.get(
    "/compliance/export",
    handler(async (req, res) => {
      const { orgId } = requireRole(req, "owner");
      const all = (collection: string) => db.collection<{ id: string }>(collection).find({ org_id: orgId });
      const [name, profile, products, sales, expenses, invoices, contracts, counterparties, taxObligations, trendSignals, recommendations] =
        await Promise.all([
          getOrgName(db, orgId),
          getProfile(db, orgId),
          all("products"),
          all("sales"),
          all("expenses"),
          all("invoices"),
          all("contracts"),
          all("counterparties"),
          all("tax_obligations"),
          all("trend_signals"),
          all("recommendations"),
        ]);
      const invoiceLines = await db.collection("invoice_lines").find({ invoice_id: { $in: invoices.map((row) => row.id) } });
      await audit(db, req, "data.export", "organization", orgId);
      res.setHeader("content-disposition", `attachment; filename="bizvision-export-${todayIso()}.json"`);
      res.json({
        exportedAt: nowIso(),
        organization: { id: orgId, name },
        profile,
        products,
        sales,
        expenses,
        invoices,
        invoiceLines,
        contracts,
        counterparties,
        taxObligations,
        trendSignals,
        recommendations,
      });
    }),
  );

  router.delete(
    "/compliance/account",
    handler(async (req, res) => {
      const auth = requireRole(req, "owner");
      parse(z.object({ confirmation: z.literal("SİL") }), req.body);
      if (auth.email === DEMO_EMAIL) throw forbidden("Demo hesab silinmir");
      await deleteOrganization(db, auth.orgId);
      const stillSignedIn = auth.memberships.length > 1;
      if (!stillSignedIn) clearSessionCookie(res);
      res.json({ ok: true, stillSignedIn });
    }),
  );

  // ---------------- Dashboard ----------------
  /** Everything the home page needs, so it loads with a single request. */
  router.get(
    "/dashboard",
    handler(async (req, res) => {
      const { orgId } = requireOrg(req);
      const profile = await getProfile(db, orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const today = todayIso();
      const month = today.slice(0, 7);
      const period = { from: `${month}-01`, to: today };
      const has = async (collection: string, filter = {}) =>
        (await db.collection(collection).find({ org_id: orgId, ...filter }, { limit: 1, projection: { id: 1 } })).length > 0;

      const [summary, months, obligations, recentSales, recommendations, pricedProducts, expenses, team] = await Promise.all([
        analyticsSummary(db, orgId, profile, period.from, period.to),
        monthlySeries(db, orgId, 6),
        refreshObligations(db, orgId, profile, taxMonthsAround(month)),
        db.collection("sales").find(
          { org_id: orgId },
          {
            sort: { occurred_on: -1, created_at: -1 },
            limit: 5,
            projection: { id: 1, occurred_on: 1, customer_name: 1, product_name: 1, amount: 1, status: 1 },
          },
        ),
        db.collection("recommendations").find({ org_id: orgId, status: "new" }, { sort: { score: -1 }, limit: 1 }),
        has("products", { cost_price: { $gt: 0 } }),
        has("expenses"),
        db.collection("memberships").countDocuments({ org_id: orgId }),
      ]);
      const unpaid = obligations.filter((row) => row.status !== "paid");

      res.json({
        period,
        summary,
        months,
        obligations: unpaid.filter((row) => row.due_date >= today).slice(0, 3),
        overdue: unpaid.filter((row) => row.due_date < today && row.amount_due > 0).length,
        recentSales,
        topRecommendation: recommendations[0] ?? null,
        setup: {
          profile: Boolean(profile.address && profile.sector),
          products: pricedProducts,
          sales: recentSales.length > 0,
          expenses,
          team: team > 1,
        },
      });
    }),
  );

  return router;
}
