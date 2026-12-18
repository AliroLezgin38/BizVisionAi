/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { getReference } from "../db/reference.js";
import { handler, parse, notFound, badRequest, conflict, pageParams } from "../lib/http.js";
import { requireOrg, requirePlatformAdmin, requireRole, audit } from "../lib/auth.js";
import { fireWebhooks } from "../lib/util.js";
import { nowIso, todayIso, formatAzDate, isValidIso } from "../lib/dates.js";
import { percent, toQepik, formatQepik } from "../lib/money.js";
import { getProfile, nextContractNumber, nextInvoiceNumber } from "../lib/store.js";
import {
  buildInvoiceXml,
  invoiceXmlFilename,
  reconcileInvoice,
  SCHEMA_NOTE,
  INVOICE_KINDS,
  type InvoiceXmlInput,
} from "../modules/invoices/xml.js";

export const DEFAULT_TEMPLATES = [
  {
    code: "sale_goods",
    name: "Satış müqaviləsi (malların təqdim edilməsi)",
    legalRef: "Mülki Məcəllə m. 389, 570",
    body: `# SATIŞ MÜQAVİLƏSİ № {{muqavile_nomresi}}

**Tarix:** {{tarix}}
**Yer:** {{yer}}

**SATICI:** {{satici}} (VÖEN: {{satici_voen}}), ünvan: {{satici_unvan}}
**ALICI:** {{alici}} (VÖEN: {{alici_voen}}), ünvan: {{alici_unvan}}

## 1. Müqavilənin predmeti
1.1. Satıcı aşağıdakı malı alıcıya təqdim etməyi, alıcı isə qəbul edib ödəniş etməyi öhdəsinə götürür: {{predmet}}.
1.2. Malın miqdarı, çeşidi və keyfiyyəti tərəflərin razılaşdırdığı spesifikasiyaya uyğun müəyyən edilir.

## 2. Qiymət və ödəniş qaydası
2.1. Müqavilənin ümumi məbləği {{mebleg}} AZN təşkil edir{{edv_qeyd}}.
2.2. Ödəniş {{odenis_seraiti}} qaydasında həyata keçirilir.
2.3. Ödəniş bank köçürməsi ilə aparılır; hər ödəniş üzrə tərəflər elektron qaimə-faktura ilə rəsmiləşdirmə aparırlar.

## 3. Təqdimat müddəti
3.1. Mal {{muddet}} ərzində təqdim edilir.
3.2. Təqdimat tarixi tərəflərin imzaladığı təhvil-təslim aktı ilə təsdiqlənir.

## 4. Tərəflərin hüquq və vəzifələri
4.1. Satıcı malı müqavilədə göstərilən keyfiyyətdə təqdim etməyə borcludur.
4.2. Alıcı malı qəbul etdikdən sonra müəyyən edilmiş müddətdə ödənişi həyata keçirməyə borcludur.

## 5. Məsuliyyət
5.1. Öhdəliklərin icra edilməməsi halında tərəflər Azərbaycan Respublikasının Mülki Məcəlləsinə uyğun məsuliyyət daşıyırlar.
5.2. Gecikdirilmiş ödəniş üçün hər gün üçün {{gecikme_faiz}}% faiz tətbiq olunur.

## 6. Mübahisələrin həlli
6.1. Mübahisələr ilk növbədə danışıqlar yolu ilə həll edilir.
6.2. Razılıq əldə olunmadıqda mübahisə Azərbaycan Respublikasının məhkəmələrində baxılır.

## 7. Müqavilənin qüvvəyə minməsi
7.1. Müqavilə imzalandığı andan qüvvəyə minir və hər iki tərəf üçün məcburidir.
7.2. Müqavilə iki nüsxədə, Azərbaycan dilində tərtib olunur.

**SATICI:** ____________________  **ALICI:** ____________________`,
  },
  {
    code: "service",
    name: "Xidmət müqaviləsi",
    legalRef: "Mülki Məcəllə m. 389, 588",
    body: `# XİDMƏT MÜQAVİLƏSİ № {{muqavile_nomresi}}

**Tarix:** {{tarix}}
**Yer:** {{yer}}

**İCRAÇI:** {{satici}} (VÖEN: {{satici_voen}}), ünvan: {{satici_unvan}}
**SİFARİŞÇİ:** {{alici}} (VÖEN: {{alici_voen}}), ünvan: {{alici_unvan}}

## 1. Müqavilənin predmeti
1.1. İcraçı sifarişçiyə aşağıdakı xidmətləri göstərməyi öhdəsinə götürür: {{predmet}}.
1.2. Xidmətin həcmi və keyfiyyət tələbləri tərəflərin razılaşdırdığı texniki tapşırıqla müəyyən edilir.

## 2. Xidmətin qiyməti və ödəniş
2.1. Xidmətin ümumi dəyəri {{mebleg}} AZN təşkil edir{{edv_qeyd}}.
2.2. Ödəniş {{odenis_seraiti}} qaydasında aparılır.
2.3. Xidmət göstərildikdən sonra tərəflər akt imzalayır və elektron qaimə-faktura təqdim olunur.

## 3. Müddət
3.1. Xidmət {{muddet}} ərzində göstərilir.
3.2. Müntəzəm və daimi əsasda göstərilən xidmətlər üzrə elektron qaimə-faktura hər təqvim ayı üçün xidmətin göstərilməsinə başlanıldığı vaxt təqdim edilir (VM m. 71-1.1.3-2).

## 4. Tərəflərin öhdəlikləri
4.1. İcraçı xidməti peşəkar səviyyədə göstərməyə borcludur.
4.2. Sifarişçi zəruri məlumat və sənədləri vaxtında təqdim etməyə borcludur.

## 5. Məxfilik
5.1. Tərəflər müqavilə çərçivəsində əldə edilən məlumatların məxfiliyini qoruyurlar.

## 6. Məsuliyyət və mübahisələr
6.1. Tərəflər Azərbaycan Respublikasının qanunvericiliyinə uyğun məsuliyyət daşıyırlar.
6.2. Mübahisələr məhkəmə qaydasında həll olunur.

**İCRAÇI:** ____________________  **SİFARİŞÇİ:** ____________________`,
  },
  {
    code: "supply",
    name: "Təchizat müqaviləsi",
    legalRef: "Mülki Məcəllə m. 389, 570",
    body: `# TƏCHİZAT MÜQAVİLƏSİ № {{muqavile_nomresi}}

**Tarix:** {{tarix}}
**Yer:** {{yer}}

**TƏCHİZATÇI:** {{satici}} (VÖEN: {{satici_voen}}), ünvan: {{satici_unvan}}
**ALICI:** {{alici}} (VÖEN: {{alici_voen}}), ünvan: {{alici_unvan}}

## 1. Predmet
1.1. Təchizatçı alıcıya müntəzəm olaraq aşağıdakı malları təchiz etməyi öhdəsinə götürür: {{predmet}}.
1.2. Malların çeşidi, miqdarı və təchizat qrafiki əlavə razılaşmalarla müəyyən edilir.

## 2. Qiymət və ödəniş
2.1. Müqavilənin məbləği {{mebleg}} AZN təşkil edir{{edv_qeyd}}.
2.2. Ödəniş {{odenis_seraiti}} qaydasında həyata keçirilir.

## 3. Təchizat qaydası
3.1. Təchizat {{muddet}} ərzində aparılır.
3.2. Hər təchizat partiyası təhvil-təslim aktı və elektron qaimə-faktura ilə rəsmiləşdirilir.

## 4. Keyfiyyət
4.1. Mallar Azərbaycan Respublikasının texniki tənzimləmə tələblərinə uyğun olmalıdır.
4.2. Uyğunsuz mal 10 iş günü ərzində dəyişdirilir.

## 5. Məsuliyyət
5.1. Təchizatın gecikdirilməsi halında təchizatçı hər gün üçün müqavilə məbləğinin {{gecikme_faiz}}%-i həcmində penya ödəyir.
5.2. Digər məsələlər üzrə tərəflər AR Mülki Məcəlləsinə uyğun məsuliyyət daşıyırlar.

**TƏCHİZATÇI:** ____________________  **ALICI:** ____________________`,
  },
];

interface TemplateRow {
  id: string;
  code: string;
  name: string;
  body_md: string;
  status: string;
  version: number;
  legal_ref: string;
}

export function fillTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (_match, key: string) => values[key] ?? `{{${key}}}`);
}

export function documentsRoutes(db: Db): Router {
  const router = Router();

  // ---------------- Contract templates ----------------
  const templates = db.collection<TemplateRow>("contract_templates");

  /** The newest approved version; a pending draft never replaces it. */
  const approvedTemplate = (code: string) => templates.findOne({ code, status: "approved" }, { sort: { version: -1 } });

  router.get(
    "/contracts/templates",
    handler(async (req, res) => {
      requireOrg(req);
      const rows = await templates.find(
        { status: "approved" },
        { sort: { name: 1, version: -1 }, projection: { id: 1, code: 1, name: 1, status: 1, version: 1, legal_ref: 1, updated_at: 1 } },
      );
      const newest = new Map<string, TemplateRow>();
      for (const row of rows) if ((newest.get(row.code)?.version ?? 0) < row.version) newest.set(row.code, row);
      res.json({ templates: [...newest.values()], variables: await getReference(db, "contract_variables") });
    }),
  );

  router.get(
    "/contracts/templates/:code",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const code = String(req.params.code);
      const template = auth.platformAdmin
        ? await templates.findOne({ code }, { sort: { version: -1 } })
        : await approvedTemplate(code);
      if (!template) throw notFound("Şablon tapılmadı");
      res.json({ template, variables: await getReference(db, "contract_variables") });
    }),
  );

  router.post(
    "/contracts/templates",
    handler(async (req, res) => {
      const auth = requirePlatformAdmin(req);
      const body = parse(
        z.object({
          code: z.string().regex(/^[a-z0-9_]{2,60}$/, "Kod kiçik latın hərfləri, rəqəm və _ ola bilər"),
          name: z.string().trim().min(2).max(200),
          body: z.string().min(20, "Şablon mətni çox qısadır").max(60_000),
          legalRef: z.string().trim().max(200).default(""),
        }),
        req.body,
      );
      const variables = await getReference<string>(db, "contract_variables");
      const unknown = [...body.body.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map((match) => match[1]).filter((name) => !variables.includes(name));
      if (unknown.length) throw badRequest(`Naməlum dəyişən: ${[...new Set(unknown)].join(", ")}`);
      const latest = await templates.findOne({ code: body.code }, { sort: { version: -1 } });
      const version = (latest?.version ?? 0) + 1;
      const id = randomUUID();
      await db.collection("contract_templates").insertOne({
        id, code: body.code, name: body.name, body_md: body.body, variables: JSON.stringify(variables),
        status: "pending", version, legal_ref: body.legalRef, created_by: auth.userId, updated_at: nowIso(),
      });
      await audit(db, req, "template.create", "contract_template", id, { code: body.code, version });
      res.status(201).json({ id, version, status: "pending" });
    }),
  );

  router.post(
    "/contracts/templates/:id/approve",
    handler(async (req, res) => {
      const auth = requirePlatformAdmin(req);
      const id = String(req.params.id);
      const updated = await templates.updateOne({ id }, { $set: { status: "approved", approved_by: auth.userId, approved_at: nowIso() } });
      if (!updated) throw notFound("Şablon tapılmadı");
      await audit(db, req, "template.approve", "contract_template", id);
      res.json({ ok: true });
    }),
  );

  // ---------------- Contracts ----------------
  router.get(
    "/contracts",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const filter = { org_id: auth.orgId };
      const [contracts, total] = await Promise.all([
        db.collection("contracts").find(filter, {
          sort: { created_at: -1 },
          skip: offset,
          limit,
          projection: { id: 1, number: 1, title: 1, counterparty_name: 1, amount: 1, status: 1, created_at: 1 },
        }),
        db.collection("contracts").countDocuments(filter),
      ]);
      res.json({ contracts, total });
    }),
  );

  router.post(
    "/contracts",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          templateCode: z.string().min(2).max(60),
          counterpartyId: z.string().min(1, "Qarşı tərəfi seçin"),
          counterpartyAddress: z.string().trim().max(300).default(""),
          amount: z.number().min(0.01, "Müqavilənin məbləğini yazın").max(1e10),
          subject: z.string().trim().min(3, "Müqavilənin predmetini yazın").max(400),
          paymentTerms: z.string().trim().min(2, "Ödəniş şərtini yazın").max(200).default("bank köçürməsi ilə 10 bank günü ərzində"),
          term: z.string().trim().min(1, "Müddəti yazın").max(200).default("30 təqvim günü"),
          place: z.string().trim().max(80).default("Bakı"),
        }),
        req.body,
      );
      const [profile, template, counterparty] = await Promise.all([
        getProfile(db, auth.orgId),
        approvedTemplate(body.templateCode),
        db.collection<{ name: string; voen: string }>("counterparties").findOne({ id: body.counterpartyId, org_id: auth.orgId }),
      ]);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      if (!template) throw badRequest("Təsdiqlənmiş şablon tapılmadı");
      if (!counterparty) throw badRequest("Qarşı tərəfi seçin");

      const number = await nextContractNumber(db, auth.orgId);
      const amount = toQepik(body.amount);
      const values: Record<string, string> = {
        muqavile_nomresi: number,
        tarix: formatAzDate(todayIso()),
        yer: body.place || "Bakı",
        satici: profile.legal_name,
        satici_voen: profile.voen,
        satici_unvan: profile.address || "—",
        alici: counterparty.name,
        alici_voen: counterparty.voen,
        alici_unvan: body.counterpartyAddress || "—",
        predmet: body.subject,
        mebleg: formatQepik(amount),
        edv_qeyd: profile.tax_mode === "vat" ? " (ƏDV daxil)" : " (ƏDV-siz: satıcı ƏDV ödəyicisi deyil)",
        odenis_seraiti: body.paymentTerms,
        muddet: body.term,
        gecikme_faiz: "0.1",
      };
      const rendered = fillTemplate(template.body_md, values);
      const id = randomUUID();
      await db.collection("contracts").insertOne({
        id,
        org_id: auth.orgId,
        template_id: template.id,
        number,
        title: template.name,
        counterparty_id: body.counterpartyId,
        counterparty_name: counterparty.name,
        amount,
        variables: JSON.stringify(values),
        body_md: rendered,
        status: "draft",
        created_by: auth.userId,
        created_at: nowIso(),
      });
      await audit(db, req, "contract.create", "contract", id, { template: template.code });
      res.status(201).json({ id, number, title: template.name, body: rendered });
    }),
  );

  router.get(
    "/contracts/:id",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const row = await db.collection<any>("contracts").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!row) throw notFound("Müqavilə tapılmadı");
      res.json({ contract: row });
    }),
  );

  router.patch(
    "/contracts/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(z.object({ status: z.enum(["draft", "pending", "signed"]) }), req.body);
      const updated = await db
        .collection("contracts")
        .updateOne({ id: req.params.id, org_id: auth.orgId }, { $set: { status: body.status } });
      if (!updated) throw notFound("Müqavilə tapılmadı");
      await audit(db, req, "contract.status", "contract", String(req.params.id), body);
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/contracts/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const removed = await db.collection("contracts").deleteMany({ id: req.params.id, org_id: auth.orgId, status: { $ne: "signed" } });
      if (!removed) throw badRequest("Müqavilə tapılmadı və ya artıq imzalanıb — imzalanmış müqavilə silinmir");
      await audit(db, req, "contract.delete", "contract", String(req.params.id));
      res.json({ ok: true });
    }),
  );

  router.get(
    "/contracts/:id/pdf",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const r = await db.collection<any>("contracts").findOne({ id: req.params.id, org_id: auth.orgId });
      const row = r ? { title: r.title, number: r.number, body_md: r.body_md, created_at: r.created_at } : null;
      if (!row) throw notFound("Müqavilə tapılmadı");
      const { PdfBuilder } = await import("../lib/pdf.js");
      const pdf = new PdfBuilder();
      pdf.text(row.title, 15, "#111A36");
      pdf.text(`${row.number} · ${formatAzDate(row.created_at.slice(0, 10))}`, 9, "#6B7385");
      pdf.doc.moveDown(1);
      for (const block of row.body_md.split("\n")) {
        const line = block.trim();
        if (!line) {
          pdf.doc.moveDown(0.4);
          continue;
        }
        if (line.startsWith("# ")) pdf.text(line.slice(2), 14, "#111A36");
        else if (line.startsWith("## ")) pdf.text(line.slice(3), 11, "#111A36");
        else pdf.text(line.replace(/\*\*/g, ""), 9.5, "#141B34");
      }
      const buffer = await pdf.toBuffer();
      res.setHeader("content-type", "application/pdf");
      res.setHeader("content-disposition", `attachment; filename="${row.number}.pdf"`);
      res.send(buffer);
    }),
  );

  router.get(
    "/contracts/:id/docx",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const r2 = await db.collection<any>("contracts").findOne({ id: req.params.id, org_id: auth.orgId });
      const row = r2 ? { title: r2.title, number: r2.number, body_md: r2.body_md } : null;
      if (!row) throw notFound("Müqavilə tapılmadı");
      const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
      const paragraphs: InstanceType<typeof Paragraph>[] = [new Paragraph({ text: row.title, heading: HeadingLevel.HEADING_1 })];
      for (const block of row.body_md.split("\n")) {
        const line = block.replace(/\*\*/g, "").trimEnd();
        if (!line) {
          paragraphs.push(new Paragraph({ text: "" }));
          continue;
        }
        if (line.startsWith("## ")) {
          paragraphs.push(new Paragraph({ text: line.slice(3), heading: HeadingLevel.HEADING_2 }));
        } else if (line.startsWith("# ")) {
          paragraphs.push(new Paragraph({ text: line.slice(2), heading: HeadingLevel.HEADING_1 }));
        } else {
          paragraphs.push(new Paragraph({ children: [new TextRun({ text: line, size: 22 })] }));
        }
      }
      const doc = new Document({ sections: [{ properties: {}, children: paragraphs }] });
      const buffer = await Packer.toBuffer(doc);
      res.setHeader("content-type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      res.setHeader("content-disposition", `attachment; filename="${row.number}.docx"`);
      res.send(buffer);
    }),
  );

  // ---------------- Invoices / e-qaimə ----------------
  router.get(
    "/invoices",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const filter = { org_id: auth.orgId };
      // Cancelled invoices are listed but not counted.
      const counted = (field: string) => ({ $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 0, field] } });
      const [invoices, [totals]] = await Promise.all([
        db.collection("invoices").find(filter, {
          sort: { created_at: -1, number: -1 },
          skip: offset,
          limit,
          projection: {
            id: 1, kind: 1, series: 1, number: 1, issued_at: 1, counterparty_name: 1, counterparty_voen: 1,
            net_total: 1, vat_total: 1, gross_total: 1, status: 1,
          },
        }),
        db.collection("invoices").aggregate<{ count: number; gross: number; vat: number }>([
          { $match: filter },
          { $group: { _id: null, count: { $sum: 1 }, gross: counted("$gross_total"), vat: counted("$vat_total") } },
        ]),
      ]);
      res.json({
        invoices,
        total: totals?.count ?? 0,
        totals: { gross: totals?.gross ?? 0, vat: totals?.vat ?? 0 },
        kinds: INVOICE_KINDS,
      });
    }),
  );

  router.post(
    "/invoices",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          kind: z.enum(["default", "advance", "credit"]).default("default"),
          counterpartyId: z.string().optional(),
          buyerName: z.string().max(200).default(""),
          buyerVoen: z.string().regex(/^(\d{10})?$/, "Alıcının VÖEN-i 10 rəqəmdən ibarət olmalıdır").default(""),
          issuedAt: z.string().refine(isValidIso, "Tarix düzgün deyil").optional(),
          operationDate: z.string().refine(isValidIso, "Tarix düzgün deyil").optional(),
          note: z.string().max(500).default(""),
          basis: z.string().max(200).default(""),
          originalInvoiceRef: z.string().max(120).optional(),
          lines: z
            .array(
              z.object({
                description: z.string().min(1).max(300),
                code: z.string().max(40).default(""),
                unit: z.string().max(30).default("ədəd"),
                qty: z.number().min(0.001),
                unitPrice: z.number().min(0),
                vatRate: z.number().min(0).max(100).optional(),
              }),
            )
            .min(1, "Ən azı bir sətir əlavə edin")
            .max(200),
        }),
        req.body,
      );
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      if (!profile.voen) throw badRequest("Satıcı VÖEN-i profilə daxil edilməlidir");

      const cpDoc = body.counterpartyId ? await db.collection<any>("counterparties").findOne({ id: body.counterpartyId, org_id: auth.orgId }) : null;
      const counterparty = cpDoc ? { name: cpDoc.name, voen: cpDoc.voen } : null;
      const buyerName = counterparty?.name ?? body.buyerName;
      const buyerVoen = counterparty?.voen ?? body.buyerVoen;
      if (!buyerName) throw badRequest("Alıcının adı göstərilməlidir");

      const invoiceId = randomUUID();
      const series = "BVA";
      const number = await nextInvoiceNumber(db, auth.orgId, series);

      const prepared = body.lines.map((line, index) => {
        const vatRate = line.vatRate ?? (profile.tax_mode === "vat" ? 18 : 0);
        const net = toQepik(line.qty * line.unitPrice);
        const vat = percent(net, vatRate);
        return {
          ordinal: index + 1,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: line.qty,
          unitPrice: toQepik(line.unitPrice),
          net,
          vatRate,
          vat,
          gross: net + vat,
        };
      });
      const netTotal = prepared.reduce((sum, line) => sum + line.net, 0);
      const vatTotal = prepared.reduce((sum, line) => sum + line.vat, 0);

      const issuedAt = body.issuedAt ?? todayIso();
      await db.collection("invoices").insertOne({
        id: invoiceId,
        org_id: auth.orgId,
        kind: body.kind,
        series,
        number,
        issued_at: issuedAt,
        operation_date: body.operationDate ?? issuedAt,
        counterparty_id: body.counterpartyId ?? null,
        counterparty_name: buyerName,
        counterparty_voen: buyerVoen,
        currency: "AZN",
        note: body.note,
        net_total: netTotal,
        vat_total: vatTotal,
        gross_total: netTotal + vatTotal,
        status: "draft",
        created_by: auth.userId,
        created_at: nowIso(),
      });

      await db.collection("invoice_lines").insertMany(
        prepared.map((line) => ({
          id: randomUUID(),
          invoice_id: invoiceId,
          ordinal: line.ordinal,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: line.qty,
          unit_price: line.unitPrice,
          net: line.net,
          vat_rate: line.vatRate,
          vat_amount: line.vat,
          gross: line.gross,
        })),
      );
      await Promise.all([
        audit(db, req, "invoice.create", "invoice", invoiceId, { number, gross: netTotal + vatTotal }),
        fireWebhooks(db, auth.orgId, "invoice.created", { id: invoiceId, series, number, net: netTotal, vat: vatTotal, gross: netTotal + vatTotal }),
      ]);
      res.status(201).json({ id: invoiceId, number, netTotal, vatTotal, grossTotal: netTotal + vatTotal });
    }),
  );

  router.get(
    "/invoices/:id",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const invoice = await db.collection<any>("invoices").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!invoice) throw notFound("Qaimə tapılmadı");
      const lines = (await db.collection<any>("invoice_lines").find({ invoice_id: req.params.id })).sort((a: any, b: any) => (a.ordinal - b.ordinal));
      res.json({ invoice, lines, schemaNote: SCHEMA_NOTE });
    }),
  );

  router.patch(
    "/invoices/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({ status: z.enum(["draft", "issued", "confirmed", "cancelled"]) }),
        req.body,
      );
      const invoice = await db.collection<any>("invoices").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!invoice) throw notFound("Qaimə tapılmadı");
      const allowed: Record<string, string[]> = { draft: ["issued", "cancelled"], issued: ["confirmed", "cancelled"], confirmed: ["cancelled"] };
      if (!allowed[invoice.status]?.includes(body.status)) throw badRequest("Qaimənin statusu bu ardıcıllıqla dəyişdirilə bilməz");
      await db.collection("invoices").updateOne({ id: invoice.id, org_id: auth.orgId }, { $set: { status: body.status } });
      await audit(db, req, "invoice.status", "invoice", invoice.id, body);
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/invoices/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const invoice = await db.collection<any>("invoices").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!invoice) throw notFound("Qaimə tapılmadı");
      if (invoice.status !== "draft") throw badRequest("Yalnız qaralama silinir; verilmiş qaiməni ləğv edin");
      await Promise.all([
        db.collection("invoices").deleteMany({ id: invoice.id, org_id: auth.orgId }),
        db.collection("invoice_lines").deleteMany({ invoice_id: invoice.id }),
        audit(db, req, "invoice.delete", "invoice", invoice.id, { number: invoice.number }),
      ]);
      res.json({ ok: true });
    }),
  );

  async function loadInvoice(orgId: string, id: string) {
    const invoice = await db.collection<any>("invoices").findOne({ id, org_id: orgId });
    if (!invoice) throw notFound("Qaimə tapılmadı");
    const lines = (await db.collection<any>("invoice_lines").find({ invoice_id: id })).sort((a: any, b: any) => a.ordinal - b.ordinal);
    const profile = await getProfile(db, orgId);
    if (!profile) throw notFound("Biznes profili tapılmadı");
    return { invoice, lines, profile };
  }

  router.get(
    "/invoices/:id/xml",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { invoice, lines, profile } = await loadInvoice(auth.orgId, String(req.params.id));
      const input: InvoiceXmlInput = {
        kind: invoice.kind,
        series: invoice.series,
        number: invoice.number,
        issuedAt: invoice.issued_at,
        operationDate: invoice.operation_date,
        currency: invoice.currency,
        note: invoice.note,
        seller: { name: profile.legal_name, voen: profile.voen, address: profile.address },
        buyer: { name: invoice.counterparty_name, voen: invoice.counterparty_voen, address: "" },
        lines: lines.map((line) => ({
          ordinal: line.ordinal,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: Number(line.qty),
          unitPrice: Number(line.unit_price),
          net: Number(line.net),
          vatRate: Number(line.vat_rate),
          vatAmount: Number(line.vat_amount),
          gross: Number(line.gross),
        })),
        netTotal: Number(invoice.net_total),
        vatTotal: Number(invoice.vat_total),
        grossTotal: Number(invoice.gross_total),
        director: profile.legal_name,
      };

      // Never export figures that disagree with the stored rows.
      const mismatches = reconcileInvoice(input);
      if (mismatches.length) {
        throw conflict("Qaimənin məbləğləri uyğunlaşmır — XML ixracı dayandırıldı", { mismatches });
      }

      const xml = buildInvoiceXml(input);
      const filename = invoiceXmlFilename(invoice);
      await audit(db, req, "invoice.xml", "invoice", invoice.id, { filename });
      res.setHeader("content-type", "application/xml; charset=utf-8");
      res.setHeader("content-disposition", `attachment; filename="${filename}"`);
      res.send(xml);
    }),
  );

  router.get(
    "/invoices/:id/pdf",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { invoice, lines, profile } = await loadInvoice(auth.orgId, String(req.params.id));
      const { renderInvoicePdf } = await import("../lib/pdf.js");
      const buffer = await renderInvoicePdf({
        seller: { name: profile.legal_name, voen: profile.voen, address: profile.address },
        buyer: { name: invoice.counterparty_name, voen: invoice.counterparty_voen, address: "" },
        invoice: {
          kind: invoice.kind,
          series: invoice.series,
          number: invoice.number,
          issued_at: invoice.issued_at,
          operation_date: invoice.operation_date,
          note: invoice.note,
          net_total: Number(invoice.net_total),
          vat_total: Number(invoice.vat_total),
          gross_total: Number(invoice.gross_total),
        },
        lines: lines.map((line) => ({
          ordinal: line.ordinal,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: Number(line.qty),
          unit_price: Number(line.unit_price),
          net: Number(line.net),
          vat_rate: Number(line.vat_rate),
          vat_amount: Number(line.vat_amount),
          gross: Number(line.gross),
        })),
      });
      res.setHeader("content-type", "application/pdf");
      res.setHeader("content-disposition", `attachment; filename="qaime-${invoice.series}-${invoice.number}.pdf"`);
      res.send(buffer);
    }),
  );

  return router;
}

export async function seedContractTemplates(db: Db): Promise<void> {
  const variables = JSON.stringify(await getReference(db, "contract_variables"));
  const templates = db.collection("contract_templates");
  await Promise.all(
    DEFAULT_TEMPLATES.map(async (template) => {
      if (await templates.findOne({ code: template.code })) return;
      await templates.insertIfMissing({
        id: randomUUID(),
        code: template.code,
        name: template.name,
        body_md: template.body,
        variables,
        status: "approved",
        version: 1,
        legal_ref: template.legalRef,
        updated_at: nowIso(),
      });
    }),
  );
}
