/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { getReference } from "../db/reference.js";
import { handler, parse, notFound, badRequest, conflict, pageParams } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso, formatAzDate, isValidIso } from "../lib/dates.js";
import { percent, toQepik, formatQepik } from "../lib/money.js";
import { getProfile, nextInvoiceNumber } from "../lib/store.js";
import { renderInvoicePdf, PdfBuilder } from "../lib/pdf.js";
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

export function fillTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (_match, key: string) => values[key] ?? `{{${key}}}`);
}

export function documentsRoutes(db: Db): Router {
  const router = Router();

  // ---------------- Contract templates ----------------
  router.get(
    "/contracts/templates",
    handler(async (req, res) => {
      requireOrg(req);
      const rows = await db.collection<any>("contract_templates").find({});
      rows.sort((a: any, b: any) => (a.name < b.name ? -1 : 1));
      const variables = await getReference(db, "contract_variables");
      res.json({ templates: rows.map((r: any) => ({ id: r.id, code: r.code, name: r.name, status: r.status, version: r.version, legal_ref: r.legal_ref, updated_at: r.updated_at })), variables });
    }),
  );

  router.get(
    "/contracts/templates/:code",
    handler(async (req, res) => {
      requireOrg(req);
      const all = await db.collection<any>("contract_templates").find({ code: req.params.code });
      all.sort((a: any, b: any) => (b.version ?? 0) - (a.version ?? 0));
      const row = all[0] ?? null;
      if (!row) throw notFound("Şablon tapılmadı");
      res.json({ template: row, variables: await getReference(db, "contract_variables") });
    }),
  );

  router.post(
    "/contracts/templates",
    handler(async (req, res) => {
      requireRole(req, "admin");
      const body = parse(
        z.object({
          code: z.string().min(2).max(60),
          name: z.string().min(2).max(200),
          body: z.string().min(20),
          legalRef: z.string().max(200).default(""),
        }),
        req.body,
      );
      const existing = await db.collection<any>("contract_templates").find({ code: body.code });
      const maxVersion = existing.reduce((m: number, r: any) => Math.max(m, r.version ?? 0), 0);
      const version = maxVersion + 1;
      const id = randomUUID();
      await db.collection("contract_templates").insertOne({
        id, code: body.code, name: body.name, body_md: body.body, variables: JSON.stringify(await getReference(db, "contract_variables")),
        status: "pending", version, legal_ref: body.legalRef, updated_at: nowIso(),
      });
      res.status(201).json({ id, version, status: "pending" });
    }),
  );

  router.post(
    "/contracts/templates/:id/approve",
    handler(async (req, res) => {
      const auth = requireRole(req, "admin");
      await db.collection("contract_templates").updateOne({ id: req.params.id }, { $set: { status: "approved", approved_by: auth.userId, approved_at: nowIso() } });
      res.json({ ok: true });
    }),
  );

  router.get(
    "/contracts",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const all = await db.collection<any>("contracts").find({ org_id: auth.orgId });
      all.sort((a: any, b: any) => (a.created_at < b.created_at ? 1 : -1));
      const total = all.length;
      const rows = all.slice(offset, offset + limit).map((r: any) => ({ id: r.id, number: r.number, title: r.title, counterparty_name: r.counterparty_name, amount: r.amount, status: r.status, created_at: r.created_at }));
      res.json({ contracts: rows, total });
    }),
  );

  router.post(
    "/contracts",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          templateCode: z.string().min(2),
          counterpartyId: z.string().optional(),
          amount: z.number().min(0).default(0),
          subject: z.string().max(400).default(""),
          paymentTerms: z.string().max(200).default("bank köçürməsi ilə 10 bank günü ərzində"),
          term: z.string().max(200).default("30 təqvim günü"),
          extra: z.record(z.string()).default({}),
        }),
        req.body,
      );
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const tmplAll = await db.collection<any>("contract_templates").find({ code: body.templateCode });
      tmplAll.sort((a: any, b: any) => (b.version ?? 0) - (a.version ?? 0));
      const template = tmplAll[0] ? { id: tmplAll[0].id, code: tmplAll[0].code, name: tmplAll[0].name, body_md: tmplAll[0].body_md, status: tmplAll[0].status } : null;
      if (!template) throw notFound("Şablon tapılmadı");
      if (template.status !== "approved") {
        throw badRequest("Bu şablon ekspert tərəfindən təsdiqlənməyib");
      }
      const cpDoc = body.counterpartyId ? await db.collection<any>("counterparties").findOne({ id: body.counterpartyId, org_id: auth.orgId }) : null;
      const counterparty = cpDoc ? { name: cpDoc.name, voen: cpDoc.voen } : null;

      const count = await db.collection("contracts").countDocuments({ org_id: auth.orgId });
      const number = `BVM-${todayIso().slice(0, 4)}-${String(count + 1).padStart(4, "0")}`;
      const amountQepik = toQepik(body.amount);

      const values: Record<string, string> = {
        muqavile_nomresi: number,
        tarix: formatAzDate(todayIso()),
        yer: "Bakı",
        satici: profile.legal_name,
        satici_voen: profile.voen,
        satici_unvan: profile.address || "—",
        alici: counterparty?.name ?? "Qarşı tərəf",
        alici_voen: counterparty?.voen ?? "—",
        alici_unvan: "—",
        predmet: body.subject || "tərəflərin razılaşdırdığı mal və xidmətlər",
        mebleg: formatQepik(amountQepik),
        edv_qeyd: profile.tax_mode === "vat" ? " (ƏDV daxil)" : " (ƏDV-dən azad)",
        odenis_seraiti: body.paymentTerms,
        muddet: body.term,
        gecikme_faiz: "0.1",
        ...body.extra,
      };
      const rendered = fillTemplate(template.body_md, values);
      const id = randomUUID();
      await db.collection("contracts").insertOne({
        id,
        org_id: auth.orgId,
        template_id: template.id,
        number,
        title: template.name,
        counterparty_id: body.counterpartyId ?? null,
        counterparty_name: counterparty?.name ?? "",
        amount: amountQepik,
        variables: JSON.stringify(values),
        body_md: rendered,
        status: "draft",
        created_by: auth.userId,
        created_at: nowIso(),
      });
      await audit(db, req, "contract.create", "contract", id, { template: template.code });
      res.status(201).json({ id, number, body: rendered });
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
      const row = await db.collection<any>("contracts").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!row) throw notFound("Müqavilə tapılmadı");
      await db.collection("contracts").updateOne({ id: req.params.id }, { $set: { status: body.status } });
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
      const paragraphs: Paragraph[] = [new Paragraph({ text: row.title, heading: HeadingLevel.HEADING_1 })];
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
      const allInv = await db.collection<any>("invoices").find({ org_id: auth.orgId });
      allInv.sort((a: any, b: any) => (a.created_at < b.created_at ? 1 : -1));
      const total = allInv.length;
      const rows = allInv.slice(offset, offset + limit).map((r: any) => ({
        id: r.id, kind: r.kind, series: r.series, number: r.number, issued_at: r.issued_at,
        counterparty_name: r.counterparty_name, counterparty_voen: r.counterparty_voen,
        net_total: r.net_total, vat_total: r.vat_total, gross_total: r.gross_total, status: r.status,
      }));
      const totals = { gross: allInv.reduce((a: number, r: any) => a + (r.gross_total ?? 0), 0), vat: allInv.reduce((a: number, r: any) => a + (r.vat_total ?? 0), 0) };
      res.json({
        invoices: rows,
        total: total,
        totals: { gross: Number(totals?.gross ?? 0), vat: Number(totals?.vat ?? 0) },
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
          buyerVoen: z.string().max(20).default(""),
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
                vatRate: z.number().min(0).max(100).default(18),
              }),
            )
            .min(1),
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
        const net = toQepik(line.qty * line.unitPrice);
        const vat = percent(net, line.vatRate);
        return {
          ordinal: index + 1,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: line.qty,
          unitPrice: toQepik(line.unitPrice),
          net,
          vatRate: line.vatRate,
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

      for (const line of prepared) {
        await db.collection("invoice_lines").insertOne({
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
        });
      }
      await audit(db, req, "invoice.create", "invoice", invoiceId, { number, gross: netTotal + vatTotal });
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
      await db.collection("invoices").updateOne({ id: invoice.id }, { $set: { status: body.status } });
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/invoices/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const invoice = await db.collection<any>("invoices").findOne({ id: req.params.id, org_id: auth.orgId });
      if (!invoice) throw notFound("Qaimə tapılmadı");
      if (invoice.status === "issued" || invoice.status === "confirmed") {
        throw badRequest("Verilmiş qaimə silinmir; ləğv əməliyyatından istifadə edin");
      }
      await db.collection("invoices").deleteMany({ id: req.params.id });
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
      await db.collection("invoices").updateOne({ id: invoice.id }, { $set: { xml } });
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
  for (const template of DEFAULT_TEMPLATES) {
    const existing = await db.collection<any>("contract_templates").findOne({ code: template.code });
    if (existing) continue;
    await db.collection("contract_templates").insertOne({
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
  }
}
