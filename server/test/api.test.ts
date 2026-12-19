/**
 * End-to-end API tests against a real MongoDB. They run only when
 * TEST_MONGODB_URI is set, and always in a throw-away database:
 *
 *   TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
 */
import { createHash } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const uri = process.env.TEST_MONGODB_URI;

// Set before `env.ts` loads: values already present win over server/.env, so a
// developer's real database and provider keys are never used by a test.
Object.assign(process.env, {
  NODE_ENV: "production",
  SEED_DEMO: "",
  MONGODB_URI: uri ?? "",
  MONGODB_DB: `bizvision_test_${Date.now()}`,
  AUTH_SECRET: "test-secret",
  COOKIE_SECURE: "false",
  PLATFORM_ADMIN_EMAILS: "expert@test.az",
  CRON_SECRET: "cron",
  EPOINT_PUBLIC_KEY: "public",
  EPOINT_PRIVATE_KEY: "private",
  SMTP_URL: "",
  AI_BASE_URL: "",
  AI_API_KEY: "",
  AI_EMBED_BASE_URL: "",
  AI_EMBED_API_KEY: "",
  TREND_PROVIDER: "none",
  TREND_API_KEY: "",
});

let server: Server;
let base = "";

class Client {
  cookie = "";

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const form = body instanceof FormData || body instanceof URLSearchParams;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { cookie: this.cookie, ...(body && !form ? { "content-type": "application/json" } : {}), ...headers },
      body: form ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    const cookie = response.headers.get("set-cookie");
    if (cookie) this.cookie = cookie.split(";")[0];
    const type = response.headers.get("content-type") ?? "";
    const data = type.includes("json") ? await response.json() : await response.arrayBuffer();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: response.status, data: data as any };
  }

  get = (path: string) => this.call("GET", path);
  post = (path: string, body: unknown = {}) => this.call("POST", path, body);

  upload(path: string, content: string, fields: Record<string, string> = {}) {
    const form = new FormData();
    form.append("file", new Blob([content]), "data.csv");
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    return this.call("POST", path, form);
  }
}

async function company(email: string, taxMode = "vat") {
  const client = new Client();
  const result = await client.post("/auth/register", {
    email, password: "Sirr12345", fullName: "Test Sahib", companyName: `Şirkət ${email}`, voen: "1301234561", taxMode, consent: true,
  });
  expect(result.status).toBe(201);
  return client;
}

const { todayIso, addDays } = await import("../src/lib/dates.js");
const today = todayIso();

describe.skipIf(!uri)("API", () => {
  beforeAll(async () => {
    const [{ bootstrapDatabase }, { createApp }] = await Promise.all([import("../src/bootstrap.js"), import("../src/app.js")]);
    const app = createApp(await bootstrapDatabase());
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  }, 60_000);

  afterAll(async () => {
    server?.close();
    const { closeMongo, getMongo } = await import("../src/lib/mongo.js");
    await (await getMongo())?.dropDatabase();
    await closeMongo();
  });

  it("registers a company and shows its nearest tax dates immediately", async () => {
    const owner = await company("new@test.az");
    const { status, data } = await owner.get("/dashboard");
    expect(status).toBe(200);
    expect(data.obligations.length).toBeGreaterThan(0);
    expect(data.setup).toEqual({ profile: false, products: false, sales: false, expenses: false, team: false });
    expect((await owner.post("/auth/register", {})).status).toBe(400);
  });

  it("keeps two simultaneous registrations of one e-mail to a single account", async () => {
    const body = { email: "race@test.az", password: "Sirr12345", fullName: "A B", companyName: "Race", voen: "1301234561", consent: true };
    const results = await Promise.all([new Client().post("/auth/register", body), new Client().post("/auth/register", body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("does not treat a company owner as platform admin", async () => {
    const owner = await company("owner@test.az");
    expect((await owner.get("/admin/overview")).status).toBe(403);
    expect((await owner.post("/tax/rules", {})).status).toBe(403);
    const rules = await owner.get("/tax/rules");
    expect((await owner.post(`/tax/rules/${rules.data.rules[0].id}/approve`)).status).toBe(403);
    expect((await owner.post("/contracts/templates", {})).status).toBe(403);
  });

  it("applies a tax rule only after the expert approves it", async () => {
    const owner = await company("rule@test.az", "simplified");
    const admin = await company("expert@test.az");
    await owner.post("/sales", { occurredOn: today, productName: "X", qty: 1, unitPrice: 1000 });
    const tax = async () => (await owner.get(`/tax/calendar?month=${today.slice(0, 7)}`)).data.obligations
      .find((row: { rule_code: string }) => row.rule_code === "SIMPLIFIED_QUARTERLY").amount_due;
    expect(await tax()).toBe(2000);

    const draft = await admin.post("/tax/rules", { code: "SIMPLIFIED_QUARTERLY", rate: 3, dueDay: 20, legalRef: "VM m. 220" });
    expect(draft.data).toMatchObject({ version: 2, status: "pending" });
    expect(await tax()).toBe(2000);
    await admin.post(`/tax/rules/${draft.data.id}/approve`);
    expect(await tax()).toBe(3000);
  });

  it("imports sales, links them to products and blocks the same file twice", async () => {
    const owner = await company("import@test.az");
    const csv = `Tarix;Məhsul;Miqdar;Qiymət;Müştəri\n${today};Drel;2;1 250,50;Araz\n${today};Lampa;1;10;\n05.13.2026;Səhv;1;5;\n${today};Pis;1;abc;`;

    const preview = await owner.upload("/imports/sales/preview", csv);
    expect(preview.data.mapping).toEqual({ date: 0, product: 1, qty: 2, price: 3, customer: 4 });

    const first = await owner.upload("/imports/sales", csv);
    expect(first.data).toMatchObject({ okCount: 2, errorCount: 2, createdProducts: 2 });
    expect(first.data.errors.map((e: { row: number }) => e.row)).toEqual([4, 5]);
    const sales = await owner.get("/sales");
    expect(sales.data).toMatchObject({ total: 2, totalAmount: 250100 + 1000 });

    expect((await owner.upload("/imports/sales", csv)).status).toBe(409);
    expect((await owner.upload("/imports/sales", csv, { force: "1" })).status).toBe(201);
    expect((await owner.get("/sales")).data.total).toBe(4);

    // Cost prices arrive later with the catalogue and flow into the margins.
    await owner.upload("/imports/products", "Məhsul;Maya dəyəri;Stok;Minimum stok\nDREL;1000;3;5");
    const inventory = (await owner.get("/inventory")).data.products;
    expect(inventory).toHaveLength(2);
    const drill = inventory.find((p: { name: string }) => p.name === "DREL");
    expect(drill).toMatchObject({ costPrice: 100000, stockStatus: "low", soldQty: 4, profit: 500200 - 400000 });
    expect(inventory.find((p: { name: string }) => p.name === "Lampa")).toMatchObject({ stockTracked: false, stockStatus: "ok" });

    const undone = await owner.call("DELETE", `/imports/${first.data.importId}`);
    expect(undone.data.removed).toBe(2);
    expect((await owner.get("/sales")).data.total).toBe(2);
  });

  it("reports a loss as a loss", async () => {
    const owner = await company("loss@test.az");
    await owner.post("/sales", { occurredOn: today, productName: "X", qty: 1, unitPrice: 100 });
    await owner.post("/expenses", { occurredOn: today, amount: 250 });
    const { summary } = (await owner.get("/analytics/summary")).data;
    expect(summary).toMatchObject({ revenue: 10000, expenses: 25000, taxEstimate: 0, netProfit: -15000 });
  });

  it("moves stock with a sale and restores it when the sale is deleted", async () => {
    const owner = await company("stock@test.az");
    await owner.post("/products", { name: "Çəkic", costPrice: 5, salePrice: 9, stockQty: 10 });
    const sale = await owner.post("/sales", { occurredOn: today, productName: "Çəkic", qty: 3, unitPrice: 9 });
    const stock = async () => (await owner.get("/products")).data.products[0].stock_qty;
    expect(await stock()).toBe(7);
    await owner.call("DELETE", `/sales/${sale.data.id}`);
    expect(await stock()).toBe(10);
  });

  it("numbers invoices without gaps or repeats", async () => {
    const owner = await company("invoice@test.az");
    const body = { buyerName: "Alıcı", buyerVoen: "1301234561", lines: [{ description: "Mal", qty: 1, unitPrice: 100 }] };
    const created = await Promise.all([1, 2, 3].map(() => owner.post("/invoices", body)));
    expect(created.map((r) => r.data.number).sort()).toEqual(["000001", "000002", "000003"]);
    expect(created[0].data).toMatchObject({ netTotal: 10000, vatTotal: 1800 });
    await owner.call("DELETE", `/invoices/${created[0].data.id}`);
    expect((await owner.post("/invoices", body)).data.number).toBe("000004");

    const pdf = await owner.get(`/invoices/${created[1].data.id}/pdf`);
    expect(Buffer.from(pdf.data).subarray(0, 4).toString()).toBe("%PDF");
    const xml = await owner.get(`/invoices/${created[1].data.id}/xml`);
    expect(Buffer.from(xml.data).toString()).toContain("1301234561");
  });

  it("creates a contract from the approved template and exports it", async () => {
    const owner = await company("contract@test.az");
    expect((await owner.post("/contracts", { templateCode: "service", amount: 10, subject: "Təmir" })).status).toBe(400);
    const party = await owner.post("/counterparties", { name: "Tərəf MMC", voen: "1301234561" });
    const contract = await owner.post("/contracts", { templateCode: "service", counterpartyId: party.data.id, amount: 1500, subject: "Təmir işləri" });
    expect(contract.data.body).toContain("Tərəf MMC");
    expect(contract.data.body).not.toContain("{{");
    expect((await owner.get(`/contracts/${contract.data.id}/docx`)).status).toBe(200);
    expect((await owner.get(`/contracts/${contract.data.id}/pdf`)).status).toBe(200);
  });

  it("isolates companies from each other", async () => {
    const a = await company("a@test.az");
    const b = await company("b@test.az");
    const product = await a.post("/products", { name: "Gizli", costPrice: 1 });
    const chat = await a.post("/ai/chat", { question: "Vergi nə qədərdir?" });
    expect(chat.status).toBe(200);

    expect((await b.get("/products")).data.total).toBe(0);
    expect((await b.get(`/products/${product.data.id}/stats`)).status).toBe(404);
    expect((await b.call("PUT", `/products/${product.data.id}`, { name: "Oğurluq" })).status).toBe(404);
    expect((await b.call("DELETE", `/products/${product.data.id}`)).status).toBe(404);
    expect((await b.post("/ai/chat", { question: "salam", conversationId: chat.data.conversationId })).status).toBe(404);
    expect((await b.get("/search?q=Gizli")).data.results).toEqual([]);
    expect((await a.get("/search?q=gizli")).data.results).toHaveLength(1);
  });

  it("limits API keys to business data", async () => {
    const owner = await company("key@test.az");
    const { key } = (await owner.post("/api-keys", { name: "1C" })).data;
    const api = (method: string, path: string, body?: unknown) => new Client().call(method, path, body, { authorization: `Bearer ${key}` });
    expect((await api("GET", "/products")).status).toBe(200);
    expect((await api("POST", "/sales", { occurredOn: today, productName: "ERP", unitPrice: 5 })).status).toBe(201);
    expect((await api("POST", "/team", {})).status).toBe(403);
    expect((await api("DELETE", "/compliance/account", { confirmation: "SİL" })).status).toBe(403);
  });

  it("refuses webhooks into the internal network", async () => {
    const owner = await company("hook@test.az");
    for (const url of ["http://example.com", "https://127.0.0.1/x", "https://169.254.169.254/latest", "https://[::1]/", "https://localhost"]) {
      expect((await owner.post("/webhooks", { url })).status, url).toBe(400);
    }
  });

  it("activates a plan only for a correctly signed payment", async () => {
    const owner = await company("pay@test.az");
    const { getDb } = await import("../src/db/client.js");
    const payments = (await getDb()).collection("payments");
    const { org } = (await owner.get("/auth/me")).data;
    await payments.insertOne({ id: "p", org_id: org.id, plan: "pro", amount: 9900, status: "pending", provider_ref: "order-1" });
    const data = Buffer.from(JSON.stringify({ order_id: "order-1", status: "success", amount: 99 })).toString("base64");
    const signature = createHash("sha1").update(`private${data}private`).digest("base64");
    const plan = async () => (await owner.get("/billing/subscription")).data.subscription.plan;

    expect((await new Client().post("/billing/webhook", { order_id: "order-1", status: "success" })).status).toBe(403);
    expect(await plan()).toBe("starter");
    const callback = new URLSearchParams({ data, signature });
    expect((await new Client().call("POST", "/billing/webhook", callback)).status).toBe(200);
    expect(await plan()).toBe("pro");
  });

  it("lists companies in the order they were joined, so their addresses stay the same", async () => {
    const owner = await company("twins@test.az");
    const ids = [(await owner.get("/auth/me")).data.org.id];
    for (const voen of ["2000000001", "2000000002", "2000000003", "2000000004"]) {
      expect((await owner.post("/orgs", { companyName: "Eyni Ad MMC", voen, taxMode: "vat", sector: "" })).status).toBeLessThan(300);
      const me = (await owner.get("/auth/me")).data;
      ids.push(me.org.id);
      expect(me.orgs.map((org: { id: string }) => org.id)).toEqual(ids);
    }
  });

  it("lets an accountant work in several companies", async () => {
    const owner = await company("client@test.az");
    const accountant = await company("accountant@test.az");
    const invite = { email: "accountant@test.az", fullName: "Mühasib", password: "Basqa12345", role: "accountant" };
    expect((await owner.post("/team", invite)).data.existingAccount).toBe(true);
    const me = (await accountant.get("/auth/me")).data;
    expect(me.orgs).toHaveLength(2);
    const other = me.orgs.find((org: { id: string }) => org.id !== me.org.id);
    await accountant.post("/orgs/switch", { orgId: other.id });
    const switched = (await accountant.get("/auth/me")).data;
    expect(switched).toMatchObject({ role: "accountant", org: { id: other.id } });
    expect((await accountant.post("/team", invite)).status).toBe(403);
    expect((await accountant.post("/orgs/switch", { orgId: "someone-else" })).status).toBe(404);
  });

  it("changes the password and signs out other devices", async () => {
    const owner = await company("pass@test.az");
    const phone = new Client();
    await phone.post("/auth/login", { email: "pass@test.az", password: "Sirr12345" });
    expect((await owner.post("/account/password", { currentPassword: "yanlis", newPassword: "Yeni12345" })).status).toBe(400);
    expect((await owner.post("/account/password", { currentPassword: "Sirr12345", newPassword: "Yeni12345" })).status).toBe(200);
    expect((await phone.get("/dashboard")).status).toBe(401);
    expect((await owner.get("/dashboard")).status).toBe(200);
    expect((await new Client().post("/auth/login", { email: "pass@test.az", password: "Sirr12345" })).status).toBe(401);
  });

  it("deletes every trace of a company and nothing else", async () => {
    const other = await company("stays@test.az");
    await other.post("/invoices", { buyerName: "Q", lines: [{ description: "Mal", qty: 1, unitPrice: 1 }] });
    const owner = await company("leaves@test.az");
    const { org } = (await owner.get("/auth/me")).data;
    await owner.post("/sales", { occurredOn: today, productName: "X", unitPrice: 1 });
    await owner.post("/invoices", { buyerName: "Q", lines: [{ description: "Mal", qty: 1, unitPrice: 1 }] });
    await owner.post("/ai/chat", { question: "salam" });
    expect((await owner.call("DELETE", "/compliance/account", { confirmation: "SİL" })).status).toBe(200);

    const { getMongo } = await import("../src/lib/mongo.js");
    const mongo = (await getMongo())!;
    for (const { name } of await mongo.listCollections().toArray()) {
      expect(await mongo.collection(name).countDocuments({ org_id: org.id }), name).toBe(0);
    }
    expect((await new Client().post("/auth/login", { email: "leaves@test.az", password: "Sirr12345" })).status).toBe(401);
    const { invoices } = (await other.get("/invoices")).data;
    expect((await other.get(`/invoices/${invoices[0].id}`)).data.lines).toHaveLength(1);
  });

  it("reminds once per deadline day from the protected cron endpoint", async () => {
    const owner = await company("cron@test.az");
    const { org } = (await owner.get("/auth/me")).data;
    const { getDb } = await import("../src/db/client.js");
    await (await getDb()).collection("tax_obligations").insertOne({
      id: "due", org_id: org.id, rule_code: "TEST", period_start: "2020-01-01", title: "Test vergisi",
      due_date: addDays(today, 7), amount_due: 500, status: "pending", computed: "{}",
    });
    expect((await new Client().get("/cron/daily")).status).toBe(403);
    const run = () => new Client().call("GET", "/cron/daily", undefined, { authorization: "Bearer cron" });
    expect((await run()).status).toBe(200);
    await run();
    const reminders = (await owner.get("/notifications")).data.notifications.filter((n: { body: string }) => n.body.includes("Test vergisi"));
    expect(reminders).toHaveLength(1);
  });

  it("survives many months of history in the yearly tax view", async () => {
    const owner = await company("history@test.az");
    const year = today.slice(0, 4);
    await owner.upload("/imports/sales", `Tarix,Məhsul,Qiymət\n${year}-01-10,A,100\n${year}-01-11,A,100`);
    const { data } = await owner.get("/tax/months");
    const january = data.months[0];
    expect(january.sales).toMatchObject({ net: 20000, vat: 3600, orders: 2 });
    expect(january.obligations.find((o: { ruleCode: string }) => o.ruleCode === "VAT_MONTHLY").amountDue).toBe(3600);
  });

  it("shows plans to visitors but nothing else about billing", async () => {
    const visitor = new Client();
    const plans = await visitor.get("/billing/plans");
    expect(plans.status).toBe(200);
    expect(plans.data.plans.length).toBe(3);
    expect((await visitor.get("/billing/subscription")).status).toBe(401);
  });
});
