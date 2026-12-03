import { randomUUID } from "node:crypto";
import type { Db } from "./client.js";
import { hashPassword } from "../lib/auth.js";
import { addDays, nowIso, todayIso } from "../lib/dates.js";
import { seedOrgContent } from "./demo-data.js";
import { seedTaxRules } from "../routes/tax.js";
import { seedContractTemplates } from "../routes/documents.js";
import { ingestDocument } from "../modules/ai/rag.js";

const KNOWLEDGE: { title: string; source: string; category: string; body: string }[] = [
  {
    title: "ƏDV — dərəcə, qeydiyyat həddi və son tarixlər",
    source: "Vergi Məcəlləsi m. 155, 173, 177-178 (2026)",
    category: "tax",
    body: `Əlavə dəyər vergisinin standart dərəcəsi 18 faizdir. Sıfır dərəcə və azadolma halları Vergi Məcəlləsinin 164 və 165-ci maddələrində göstərilib.
ƏDV qeydiyyatı üçün əsas hədd: ardıcıl 12 ay ərzində vergi tutulan əməliyyatların həcmi 200 000 AZN-dən çox olduqda qeydiyyat tələb olunur (m. 155.1).
ƏDV bəyannaməsi hesabat ayından sonrakı ayın 20-dək təqdim edilir və həmin müddətdə ödənilir (m. 177-178).
Çıxış ƏDV-si satış üzrə hesablanır; giriş ƏDV-si yalnız müvafiq qaimə-faktura və təsdiq edilmiş əməliyyatlar olduqda əvəzləşdirilir.`,
  },
  {
    title: "Sadələşdirilmiş vergi və mənfəət vergisi",
    source: "Vergi Məcəlləsi m. 105, 149-152, 218-220 (2026)",
    category: "tax",
    body: `Sadələşdirilmiş vergi dərəcəsi dövriyyədən 2 faizdir. Ticarət və iaşə fəaliyyəti üzrə 8 faiz tətbiq olunur; 2026-2028-ci illərdə iaşə xidmətlərinin nağdsız (POS) ödənişləri üzrə 6 faiz dərəcə tətbiq edilir.
Sadələşdirilmiş vergi rüblük bəyannamə ilə hesabat dövründən sonrakı ayın 20-dək bəyan edilir və ödənilir.
Mənfəət vergisinin dərəcəsi 20 faizdir. İllik bəyannamə növbəti ilin 31 martına qədər verilir; rüblük avans ödənişləri rübdən sonrakı ayın 15-dək aparılır.
Mikro sahibkarlıq subyektləri üçün mənfəətin 75 faizi vergidən azaddır (m. 106.1.20) — tətbiq üçün şərtlər ayrıca yoxlanılmalıdır.`,
  },
  {
    title: "Əməkhaqqı üzrə vergi və sosial ödənişlər",
    source: "VM m. 101.1-1.1; Sosial sığorta, işsizlik və tibbi sığorta qanunları (2026)",
    category: "tax",
    body: `Özəl neft-qaz sektorundan kənar işəgötürənlərdə əməkhaqqı üzrə gəlir vergisi: 2 500 AZN-dək 3 faiz; 2 500-8 000 AZN aralığında 75 AZN + 10 faiz; 8 000 AZN-dən yuxarı 625 AZN + 14 faiz. Aylıq gəliri 2 500 AZN-dən çox olmayan işçiyə əsas iş yerində 200 AZN güzəşt tətbiq olunur.
Sosial sığorta (işçi): 200 AZN-dək 3 faiz, yuxarı hissədən 10 faiz. Sosial sığorta (işəgötürən): 200 AZN-dək 22 faiz, 200-8 000 AZN aralığında 15 faiz, 8 000 AZN-dən yuxarı 11 faiz.
İşsizlik sığortası: işçi və işəgötürən hər biri 0,5 faiz. İcbari tibbi sığorta: 2 500 AZN-dək 2 faiz, yuxarı hissədən 0,5 faiz (hər iki tərəf).
Bu ödənişlər əməkhaqqı ödənişi ilə eyni vaxtda, lakin növbəti ayın 15-dən gec olmayaraq ödənilir.`,
  },
  {
    title: "Elektron qaimə-faktura (e-qaimə) tələbləri",
    source: "Vergi Məcəlləsi m. 71-1; NK 89 saylı Qərar",
    category: "invoice",
    body: `Elektron qaimə-faktura 2018-ci il yanvarın 1-dən bütün vergi ödəyiciləri üçün məcburidir. Qaimə Azərbaycan dilində tərtib edilir, gücləndirilmiş elektron imza (ASAN İmza və ya SİMA) ilə imzalanır və İnternet Vergi İdarəsinin e-qaimə sisteminə göndərilir; seriya və nömrəni sistem verir, alıcı 5 gün ərzində təsdiqləyir (sükut təsdiq sayılır).
Məcburi rekvizitlər: verilmə tarixi, seriya və nömrə, qaimənin növü, göndərən və qəbul edənin VÖEN-i və tam adı, əsas, əlavə qeydlər, sıra nömrəsi, malın (işin, xidmətin) adı və kodu, ölçü vahidi, miqdarı, vahid qiyməti, cəmi məbləğ, ƏDV-siz dəyər, ƏDV-yə cəlb olunan məbləğ, ƏDV məbləği, yekun məbləğ (rəqəm və yazı ilə), imza edən məsul şəxslər.
2026-cı ildən beynəlxalq daşıma xidmətləri üzrə qaimə daşımanın başlanıldığı vaxtadək, müntəzəm və daimi göstərilən xidmətlər üzrə isə hər təqvim ayı üçün xidmətin göstərilməsinə başlanıldığı vaxt təqdim edilir (m. 71-1.1.3-2).
Avans ödənişi alındığı gün avans qaiməsi tərtib edilir.`,
  },
  {
    title: "Müqavilələrin tərtibi və elektron qaimə ilə əlaqəsi",
    source: "Mülki Məcəllə m. 389, 570, 588",
    category: "contract",
    body: `Müqavilə tərəflərin adı, VÖEN-i, predmeti, qiyməti, ödəniş qaydası, icra müddəti, məsuliyyət və mübahisələrin həlli qaydasını əks etdirməlidir.
Malın təqdimi və xidmətin göstərilməsi elektron qaimə-faktura ilə rəsmiləşdirilir; müqavilədə qaimənin təqdim edilmə qaydası göstərilməlidir.
Xidmət müqavilələrində müntəzəm xidmətlər üçün aylıq qaimə təqdimi qeyd olunmalıdır.
AI tərəfindən hazırlanan müqavilə layihəsi hüquqi məsləhət deyil; imzalamazdan əvvəl hüquqşünas yoxlaması tələb olunur.`,
  },
];

export async function seedKnowledge(db: Db): Promise<void> {
  const existing = await db.one<{ count: number }>(
    `SELECT COUNT(*) AS count FROM ai_documents WHERE org_id IS NULL`,
  );
  if (Number(existing?.count ?? 0) > 0) return;
  for (const doc of KNOWLEDGE) {
    await ingestDocument(db, { orgId: null, ...doc });
  }
}

interface SeedResult {
  email: string;
  password: string;
  orgId: string;
  userId: string;
}

export async function seedDemo(db: Db): Promise<SeedResult | null> {
  const existing = await db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM organizations`);
  if (Number(existing?.count ?? 0) > 0) return null;

  const email = "demo@bizvision.az";
  const password = "Demo1234";
  const userId = randomUUID();
  const orgId = randomUUID();

  await db.query(
    `INSERT INTO users (id, email, password_hash, full_name, phone, role, email_verified, created_at)
     VALUES ($1,$2,$3,$4,$5,'admin',1,$6)`,
    [userId, email, await hashPassword(password), "Elvin Məmmədov", "+994 50 123 45 67", nowIso()],
  );
  await db.query(`INSERT INTO organizations (id, name, created_by, created_at) VALUES ($1,$2,$3,$4)`, [
    orgId,
    "Caspian Retail MMC",
    userId,
    nowIso(),
  ]);
  await db.query(
    `INSERT INTO memberships (id, org_id, user_id, role, created_at) VALUES ($1,$2,$3,'owner',$4)`,
    [randomUUID(), orgId, userId, nowIso()],
  );
  await db.query(
    `INSERT INTO business_profiles (org_id, legal_name, voen, legal_form, tax_mode, sector, address, email, phone,
        currency, is_vat_payer, employees_count, monthly_payroll, updated_at)
     VALUES ($1,$2,$3,'MMC','vat','Pərakəndə satış','Azərbaycan, Bakı şəhəri, Nizami küçəsi 42',$4,$5,'AZN',1,6,420000,$6)`,
    [orgId, "Caspian Retail MMC", "1301234561", email, "+994 50 123 45 67", nowIso()],
  );
  await db.query(
    `INSERT INTO subscriptions (id, org_id, plan, status, provider, current_period_end, created_at, updated_at)
     VALUES ($1,$2,'pro','trialing','none',$3,$4,$4)`,
    [randomUUID(), orgId, addDays(todayIso(), 14), nowIso()],
  );
  await db.query(
    `INSERT INTO consents (id, org_id, user_id, kind, granted, version, created_at)
     VALUES ($1,$2,$3,'personal_data',1,'1.0',$4)`,
    [randomUUID(), orgId, userId, nowIso()],
  );

  await seedOrgContent(db, { orgId, userId });

  return { email, password, orgId, userId };
}

/**
 * Makes sure the demo organization has content, including databases that were
 * seeded before the richer generator existed.
 */
export async function ensureDemoContent(db: Db): Promise<{ orgId: string; userId: string } | null> {
  const row = await db.one<{ org_id: string; user_id: string }>(
    `SELECT m.org_id, m.user_id
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE u.email = 'demo@bizvision.az'
      LIMIT 1`,
  );
  if (!row) return null;

  const count = await db.one<{ count: number }>(
    `SELECT COUNT(*) AS count FROM sales WHERE org_id = $1`,
    [row.org_id],
  );
  if (Number(count?.count ?? 0) === 0) {
    await seedOrgContent(db, { orgId: row.org_id, userId: row.user_id });
  }
  return { orgId: row.org_id, userId: row.user_id };
}
