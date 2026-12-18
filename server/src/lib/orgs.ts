import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.js";
import { nowIso } from "./dates.js";

export interface NewOrganization {
  companyName: string;
  voen: string;
  taxMode: string;
  sector: string;
  email: string;
  phone: string;
}

/** Creates a company workspace with the given user as its owner. */
export async function createOrganization(db: Db, userId: string, input: NewOrganization): Promise<string> {
  const orgId = randomUUID();
  const now = nowIso();
  await db.collection("organizations").insertOne({ id: orgId, name: input.companyName, created_by: userId, created_at: now });
  await Promise.all([
    db.collection("business_profiles").insertOne({
      org_id: orgId,
      legal_name: input.companyName,
      voen: input.voen,
      legal_form: "MMC",
      tax_mode: input.taxMode,
      sector: input.sector,
      address: "",
      email: input.email,
      phone: input.phone,
      currency: "AZN",
      is_vat_payer: input.taxMode === "vat" ? 1 : 0,
      employees_count: 0,
      monthly_payroll: 0,
      updated_at: now,
    }),
    db.collection("subscriptions").insertOne({
      id: randomUUID(), org_id: orgId, plan: "starter", status: "trialing", provider: "none", created_at: now, updated_at: now,
    }),
    db.collection("consents").insertOne({
      id: randomUUID(), org_id: orgId, user_id: userId, kind: "personal_data", granted: 1, version: "1.0", created_at: now,
    }),
    db.collection("notifications").insertOne({
      id: randomUUID(), org_id: orgId, user_id: userId, kind: "info", title: "Xoş gəlmisiniz",
      body: "Məhsul kataloqunuzu və satış fayllarınızı yükləyin — analitika və vergi təqvimi avtomatik hesablanacaq.",
      read_at: null, created_at: now,
    }),
  ]);
  // Last, so a half-created company is never reachable.
  await db.collection("memberships").insertOne({ id: randomUUID(), org_id: orgId, user_id: userId, role: "owner", created_at: now });
  return orgId;
}

/** Collections whose rows belong to exactly one organisation through `org_id`. */
export const ORG_COLLECTIONS = [
  "business_profiles", "subscriptions", "payments", "consents", "products", "sales", "expenses", "imports", "invoices",
  "contracts", "counterparties", "tax_obligations", "trend_signals", "recommendations", "notifications", "api_keys",
  "webhooks", "integrations", "ai_documents", "ai_chunks", "ai_conversations", "feedback", "audit_log", "audit_events",
] as const;

/** Irreversibly removes a company, its data and accounts that belonged only to it. */
export async function deleteOrganization(db: Db, orgId: string): Promise<void> {
  const ids = async (collection: string) =>
    (await db.collection<{ id: string }>(collection).find({ org_id: orgId }, { projection: { id: 1 } })).map((row) => row.id);
  const [invoiceIds, conversationIds, members] = await Promise.all([
    ids("invoices"),
    ids("ai_conversations"),
    db.collection<{ user_id: string }>("memberships").find({ org_id: orgId }, { projection: { user_id: 1 } }),
  ]);
  await Promise.all([
    db.collection("invoice_lines").deleteMany({ invoice_id: { $in: invoiceIds } }),
    db.collection("ai_messages").deleteMany({ conversation_id: { $in: conversationIds } }),
    db.collection("counters").deleteMany({ key: { $regex: `^(invoice|contract):${orgId}:` } }),
  ]);
  await Promise.all(
    // The old mirror collection stored the organisation as `orgId`.
    ORG_COLLECTIONS.map((name) => db.collection(name).deleteMany(name === "audit_events" ? { orgId } : { org_id: orgId })),
  );
  await db.collection("memberships").deleteMany({ org_id: orgId });
  await db.collection("organizations").deleteMany({ id: orgId });

  const userIds = members.map((row) => row.user_id);
  const elsewhere = await db.collection<{ user_id: string }>("memberships").find({ user_id: { $in: userIds } }, { projection: { user_id: 1 } });
  const keep = new Set(elsewhere.map((row) => row.user_id));
  const orphaned = userIds.filter((id) => !keep.has(id));
  await Promise.all([
    db.collection("sessions").deleteMany({ user_id: { $in: orphaned } }),
    db.collection("users").deleteMany({ id: { $in: orphaned } }),
  ]);
}
